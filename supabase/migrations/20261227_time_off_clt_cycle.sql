-- Férias CLT: dias vendidos e período de 14 dias, lidos do Ploomes. Rode depois de 20261224_time_off_ploomes.sql. Aditiva e pode rodar de novo.
--
-- Ciclo atual = os 12 meses que terminam no vencimento das férias (expires_on). Vale a data de início das férias.
-- Ficam em time_off_clt, que já é visível só para a pessoa, os líderes dela e administradores.
-- Vazio = ainda não lido: preenche no próximo "Atualizar do Ploomes".

alter table time_off_clt add column if not exists sold_days int;         -- dias vendidos no ciclo atual
alter table time_off_clt add column if not exists sold_before int;       -- dias vendidos em ciclos anteriores
alter table time_off_clt add column if not exists period14 boolean;      -- tem um período de 14 dias ou mais no ciclo atual
alter table time_off_clt add column if not exists period14_start date;   -- no futuro = marcado, ainda não tirado
alter table time_off_clt add column if not exists period14_end date;

/** Grava uma leitura completa do Ploomes.
 *  p_people: [{ user_id, balance, expires_on, sold_days, sold_before, period14, period14_start, period14_end }]  quem tem saldo.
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

  insert into time_off_clt (user_id, balance, expires_on, sold_days, sold_before, period14, period14_start, period14_end, synced_at)
  select x.user_id, x.balance, x.expires_on, x.sold_days, x.sold_before, x.period14, x.period14_start, x.period14_end, now()
  from jsonb_to_recordset(p_people) x(user_id uuid, balance numeric, expires_on date, sold_days int, sold_before int,
                                      period14 boolean, period14_start date, period14_end date)
  on conflict (user_id) do update set balance = excluded.balance, expires_on = excluded.expires_on, sold_days = excluded.sold_days,
    sold_before = excluded.sold_before, period14 = excluded.period14, period14_start = excluded.period14_start,
    period14_end = excluded.period14_end, synced_at = excluded.synced_at;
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

revoke all on function public.time_off_ploomes_apply(date, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.time_off_ploomes_apply(date, jsonb, jsonb) to service_role;

notify pgrst, 'reload schema';
