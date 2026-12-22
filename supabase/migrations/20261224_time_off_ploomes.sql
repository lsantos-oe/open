-- Férias CLT e DayOff vindos do Ploomes. Rode depois de 20261222_time_off.sql. Aditiva e pode rodar de novo.
--
-- 1) time_off_requests.source / external_id: de onde veio o registro e o id do card no Ploomes.
--    DayOff entra como 'day_off' com valor 0: marca a ausência e não mexe nos créditos.
-- 2) time_off_clt: saldo CLT e vencimento, com a mesma visibilidade do resto (a pessoa, os líderes dela e admins).
-- 3) time_off_ploomes_apply(): grava uma leitura inteira de uma vez. Só a função de servidor ploomes-time-off a chama.
--
-- O Open nunca grava no Ploomes. Por isso, o que veio de lá não é aprovado, recusado nem cancelado por aqui.

alter table time_off_requests add column if not exists source text not null default 'open';
alter table time_off_requests add column if not exists external_id bigint;
do $$ begin
  alter table time_off_requests add constraint time_off_requests_source_check
    check ((source = 'open' and external_id is null) or (source = 'ploomes' and external_id is not null and amount = 0));
exception when duplicate_object then null; end $$;
create unique index if not exists time_off_requests_external_idx on time_off_requests(external_id);

create or replace function public.time_off_ploomes_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  -- auth.uid() nulo = a própria sincronização (service role) ou o SQL Editor
  if auth.uid() is not null and old.source = 'ploomes'
     and (new.status, new.start_date, new.end_date) is distinct from (old.status, old.start_date, old.end_date) then
    raise exception 'Este registro vem do Ploomes. Altere por lá e depois atualize o Open.';
  end if;
  return new;
end $$;
drop trigger if exists time_off_ploomes_guard_trg on time_off_requests;
create trigger time_off_ploomes_guard_trg before update on time_off_requests
  for each row execute function public.time_off_ploomes_guard();

create table if not exists time_off_clt (
  user_id     uuid primary key references profiles(id) on delete cascade,
  balance     numeric(5,1) not null,                   -- em dias; pode ser negativo (férias antecipadas)
  expires_on  date,
  synced_at   timestamptz not null default now()
);
alter table time_off_clt enable row level security;
do $$ begin
  create policy "Saldo CLT: a pessoa, os líderes e admins" on time_off_clt for select to authenticated
    using (user_id in (select public.time_off_visible_users()));
exception when duplicate_object then null; end $$;
revoke all on time_off_clt from anon;
revoke insert, update, delete, truncate on time_off_clt from authenticated;

/** Grava uma leitura completa do Ploomes.
 *  p_people: [{ user_id, balance, expires_on }]  quem foi encontrado e tem saldo.
 *  p_items:  [{ external_id, user_id, kind, start_date, end_date, status }]  tudo o que termina de p_from em diante.
 *  O que já está lançado no Open nas mesmas datas não é duplicado; volta em "skipped". */
create or replace function public.time_off_ploomes_apply(p_from date, p_people jsonb, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  i record; r time_off_requests%rowtype;
  v_created int := 0; v_updated int := 0; v_removed int := 0; v_skipped jsonb := '[]'::jsonb;
  v_full text[] := array['morning', 'afternoon'];
begin
  if p_from is null or jsonb_array_length(p_people) = 0 or jsonb_array_length(p_items) = 0 then
    raise exception 'A leitura do Ploomes veio vazia. Nada foi alterado.';
  end if;
  perform pg_advisory_xact_lock(hashtext('time_off_ploomes'));

  insert into time_off_clt (user_id, balance, expires_on, synced_at)
  select x.user_id, x.balance, x.expires_on, now()
  from jsonb_to_recordset(p_people) x(user_id uuid, balance numeric, expires_on date)
  on conflict (user_id) do update set balance = excluded.balance, expires_on = excluded.expires_on, synced_at = excluded.synced_at;
  delete from time_off_clt c
  where not exists (select 1 from jsonb_to_recordset(p_people) x(user_id uuid) where x.user_id = c.user_id);

  for i in select * from jsonb_to_recordset(p_items)
             x(external_id bigint, user_id uuid, kind text, start_date date, end_date date, status text) order by x.user_id, x.start_date loop
    if i.kind not in ('clt_vacation', 'day_off') or i.status not in ('pending', 'approved') then raise exception 'Registro do Ploomes inválido.'; end if;
    perform pg_advisory_xact_lock(hashtext('time_off:' || i.user_id));   -- mesma trava de time_off_submit
    select * into r from time_off_requests where external_id = i.external_id;
    if r.id is null then
      if exists (select 1 from time_off_requests o where o.user_id = i.user_id and o.source = 'open' and o.status in ('pending', 'approved')
                   and o.kind in ('day_off', 'credit_vacation', 'clt_vacation')
                   and o.start_date <= i.end_date and o.end_date >= i.start_date and o.periods && v_full) then
        v_skipped := v_skipped || jsonb_build_object('user_id', i.user_id, 'start_date', i.start_date, 'end_date', i.end_date);
        continue;
      end if;
      insert into time_off_requests (user_id, kind, start_date, end_date, periods, status, source, external_id)
      values (i.user_id, i.kind, i.start_date, i.end_date, v_full, i.status, 'ploomes', i.external_id);
      v_created := v_created + 1;
    elsif (r.user_id, r.kind, r.start_date, r.end_date, r.status) is distinct from (i.user_id, i.kind, i.start_date, i.end_date, i.status) then
      update time_off_requests set user_id = i.user_id, kind = i.kind, start_date = i.start_date, end_date = i.end_date, status = i.status,
        cancelled_at = null, cancel_note = null where id = r.id;
      v_updated := v_updated + 1;
    end if;
  end loop;

  -- cancelado ou apagado no Ploomes; o que terminou antes de p_from é histórico e não foi lido
  update time_off_requests q set status = 'cancelled', cancelled_at = now(), cancel_note = 'Cancelado no Ploomes'
  where q.source = 'ploomes' and q.status in ('pending', 'approved') and q.end_date >= p_from
    and not exists (select 1 from jsonb_to_recordset(p_items) x(external_id bigint) where x.external_id = q.external_id);
  get diagnostics v_removed = row_count;

  return jsonb_build_object('created', v_created, 'updated', v_updated, 'removed', v_removed, 'skipped', v_skipped);
end $$;

revoke all on function public.time_off_ploomes_guard() from public, anon, authenticated;
revoke all on function public.time_off_ploomes_apply(date, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.time_off_ploomes_apply(date, jsonb, jsonb) to service_role;

notify pgrst, 'reload schema';
