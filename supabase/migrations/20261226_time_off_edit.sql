-- Férias e folgas: editar um pedido. Rode depois de 20261224_time_off_ploomes.sql. Aditiva e pode rodar de novo.
--
-- 1) Pedido em análise: muda no lugar e continua em análise.
-- 2) Aprovado, editado pelo líder direto ou por um administrador: vale na hora.
-- 3) Aprovado, editado pela própria pessoa: vira um pedido de alteração (time_off_requests.replaces). O que foi aprovado
--    continua valendo até a alteração ser aprovada; se for recusada, nada muda.
-- O extrato segue sem edição: a troca estorna o valor antigo e lança o novo, na mesma operação.

alter table time_off_requests add column if not exists replaces uuid references time_off_requests(id) on delete set null;
create index if not exists time_off_requests_replaces_idx on time_off_requests(replaces) where replaces is not null;

/** Troca o pedido aprovado pelo novo: estorna um, lança o outro e leva junto as decisões sobre tarefas. */
create or replace function public.time_off_swap(p_old uuid, p_new uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into time_off_ledger (user_id, request_id, amount, effective_date, is_reversal, created_by)
  select user_id, request_id, -amount, effective_date, true, auth.uid() from time_off_ledger where request_id = p_old and not is_reversal;
  update time_off_requests set status = 'cancelled', cancelled_by = auth.uid(), cancelled_at = now(), cancel_note = 'Alterado' where id = p_old;
  -- só pode haver uma alteração valendo
  update time_off_requests set status = 'cancelled', cancelled_by = auth.uid(), cancelled_at = now(), cancel_note = 'Substituído por outra alteração'
    where replaces = p_old and id <> p_new and status = 'pending';
  insert into time_off_task_decisions (request_id, entry_id, entry_name, decision, detail, decided_by, decided_at)
  select p_new, entry_id, entry_name, decision, detail, decided_by, decided_at from time_off_task_decisions where request_id = p_old
  on conflict do nothing;
  perform public.time_off_post(p_new);
end $$;

/** Edita um pedido. Devolve o id do pedido que passa a representar a mudança. */
create or replace function public.time_off_edit(p_request uuid, p_kind text, p_start date, p_end date, p_periods text[],
  p_amount numeric default null, p_client uuid default null, p_project uuid default null, p_description text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  r time_off_requests%rowtype; v_base time_off_requests%rowtype;
  v_me uuid := auth.uid();
  v_own boolean; v_approver boolean;
  v_id uuid; v_amount numeric; v_breakdown jsonb; v_periods text[];
  v_desc text := nullif(btrim(p_description), '');
  v_who text; v_leader uuid; v_text text; v_link text;
begin
  select * into r from time_off_requests where id = p_request;
  v_own := coalesce(r.user_id = v_me, false);
  v_approver := r.id is not null and public.time_off_can_approve(r.user_id);
  if r.id is null or not (v_own or v_approver) then raise exception 'Você não pode editar este pedido.'; end if;
  perform pg_advisory_xact_lock(hashtext('time_off:' || r.user_id));
  select * into r from time_off_requests where id = p_request for update;
  if r.source <> 'open' or r.kind = 'clt_vacation' then raise exception 'Férias CLT e DayOff mudam no Ploomes. Altere por lá e depois atualize o Open.'; end if;
  if r.status not in ('pending', 'approved') then raise exception 'Este pedido já foi encerrado.'; end if;
  if p_kind is null or not (p_kind = r.kind or (r.kind in ('day_off', 'credit_vacation') and p_kind in ('day_off', 'credit_vacation'))) then
    raise exception 'O tipo não pode mudar. Cancele e faça outro pedido.';
  end if;
  if r.kind = 'adjustment' and not v_approver then raise exception 'Só o líder ou um administrador pode mudar ajustes.'; end if;
  if r.kind in ('extra', 'adjustment') and v_desc is null then raise exception 'Descreva o motivo.'; end if;

  select coalesce(array_agg(x order by array_position(array['morning', 'afternoon', 'night'], x)), '{}') into v_periods
    from (select distinct unnest(p_periods) x) s;
  if p_kind = 'credit_vacation' then v_periods := array['morning', 'afternoon']; end if;
  if p_kind = 'day_off' and 'night' = any(v_periods) then raise exception 'Folga é de manhã, de tarde ou o dia inteiro.'; end if;

  -- o que está valendo hoje: o próprio pedido ou o que ele pede para alterar
  if r.status = 'approved' then v_base := r;
  elsif r.replaces is not null then select * into v_base from time_off_requests where id = r.replaces and status = 'approved'; end if;

  if p_kind = 'adjustment' then
    v_periods := '{}'; v_breakdown := '[]'::jsonb; v_amount := round(p_amount, 2);
    if coalesce(v_amount, 0) = 0 then raise exception 'Informe quantos dias somar ou descontar.'; end if;
    if abs(v_amount) > 365 then raise exception 'Valor fora do limite.'; end if;
    if p_start is null or p_end is null then raise exception 'Informe a data.'; end if;
  else
    select c.amount, c.breakdown into v_amount, v_breakdown from public.time_off_compute(p_kind, p_start, p_end, v_periods) c;
    if exists (
      select 1 from time_off_requests o
      where o.user_id = r.user_id and o.status in ('pending', 'approved') and o.kind <> 'adjustment'
        and o.id <> r.id and o.id is distinct from r.replaces and o.replaces is distinct from r.id
        and (o.kind = 'extra') = (p_kind = 'extra')
        and o.start_date <= p_end and o.end_date >= p_start and o.periods && v_periods
    ) then
      raise exception 'Já existe um pedido para esta pessoa nessas datas e períodos.';
    end if;
    if p_kind <> 'extra' then perform public.time_off_check_limit(r.user_id, v_amount - coalesce(v_base.amount, 0), p_start); end if;
  end if;
  if (r.start_date, r.end_date, r.periods, r.amount, r.client_id, r.project_id, r.description)
     is not distinct from (p_start, p_end, v_periods, v_amount, p_client, p_project, v_desc) then
    raise exception 'Nada mudou no pedido.';
  end if;

  select coalesce(nullif(btrim(name), ''), email, 'Alguém') into v_who from profiles where id = v_me;
  v_text := public.time_off_kind_label(p_kind) || ' (' || public.time_off_range_label(r.start_date, r.end_date)
    || case when (r.start_date, r.end_date) is distinct from (p_start, p_end) then ', agora ' || public.time_off_range_label(p_start, p_end) else '' end || ')';

  if r.status = 'pending' then
    update time_off_requests set kind = p_kind, start_date = p_start, end_date = p_end, periods = v_periods, amount = v_amount,
      breakdown = v_breakdown, client_id = p_client, project_id = p_project, description = v_desc where id = r.id;
    v_id := r.id;
  else
    insert into time_off_requests (user_id, kind, start_date, end_date, periods, amount, breakdown, client_id, project_id, description,
                                   status, created_by, decided_by, decided_at, replaces)
    values (r.user_id, p_kind, p_start, p_end, v_periods, v_amount, v_breakdown, p_client, p_project, v_desc,
            case when v_approver then 'approved' else 'pending' end, v_me, case when v_approver then v_me end, case when v_approver then now() end, r.id)
    returning id into v_id;
    if v_approver then
      perform public.time_off_swap(r.id, v_id);
    else
      update time_off_requests set status = 'cancelled', cancelled_by = v_me, cancelled_at = now(), cancel_note = 'Substituído por outra alteração'
        where replaces = r.id and id <> v_id and status = 'pending';
    end if;
  end if;

  if not v_own then
    perform public.time_off_notify(r.user_id, v_who || ' alterou: ' || v_text || '.', '/time-off?request=' || v_id);
  elsif not v_approver then
    v_text := v_who || case when r.status = 'approved' then ' pediu para alterar: ' else ' mudou o pedido: ' end || v_text || '.';
    v_link := '/time-off?tab=team&request=' || v_id;
    select leader_id into v_leader from profiles where id = v_me;
    if exists (select 1 from profiles where id = v_leader and active) then
      perform public.time_off_notify(v_leader, v_text, v_link);
    else
      perform public.time_off_notify(p.id, v_text, v_link) from profiles p where p.role = 'admin' and p.active;
    end if;
  end if;
  return v_id;
end $$;

/** Aprova ou recusa. Aprovar uma alteração troca o pedido antigo pelo novo. */
create or replace function public.time_off_decide(p_request uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r time_off_requests%rowtype; v_base time_off_requests%rowtype; v_note text := nullif(btrim(p_note), ''); v_who text; v_text text;
begin
  select * into r from time_off_requests where id = p_request;
  if r.id is null or not public.time_off_can_approve(r.user_id) then raise exception 'Só o líder direto ou um administrador pode decidir este pedido.'; end if;
  perform pg_advisory_xact_lock(hashtext('time_off:' || r.user_id));
  select * into r from time_off_requests where id = p_request for update;
  if r.status <> 'pending' then raise exception 'Este pedido já foi decidido.'; end if;
  if p_approve is null then raise exception 'Informe a decisão.'; end if;
  if not p_approve and v_note is null then raise exception 'Informe o motivo da recusa.'; end if;
  if r.replaces is not null then
    select * into v_base from time_off_requests where id = r.replaces for update;
    if p_approve and v_base.status <> 'approved' then raise exception 'O pedido original já foi encerrado.'; end if;
  end if;
  if p_approve then perform public.time_off_check_limit(r.user_id, r.amount - coalesce(v_base.amount, 0), r.start_date); end if;

  update time_off_requests set status = case when p_approve then 'approved' else 'rejected' end,
    decided_by = auth.uid(), decided_at = now(), decision_note = v_note where id = r.id;
  if p_approve then
    if v_base.id is not null then perform public.time_off_swap(v_base.id, r.id); else perform public.time_off_post(r.id); end if;
  end if;

  select coalesce(nullif(btrim(name), ''), email, 'Alguém') into v_who from profiles where id = auth.uid();
  v_text := case when v_base.id is not null then 'alteração de ' else '' end
    || public.time_off_kind_label(r.kind) || ' (' || public.time_off_range_label(r.start_date, r.end_date) || ')';
  perform public.time_off_notify(r.user_id,
    v_who || case when p_approve then ' aprovou: ' else ' recusou: ' end || v_text || '.'
      || case when not p_approve then ' Motivo: ' || v_note || case when v_base.id is not null then ' Continua valendo o pedido anterior.' else '' end
              when r.kind <> 'extra' then ' Confira as tarefas desse período.' else '' end,
    '/time-off?request=' || r.id);
end $$;

/** Cancelar um pedido aprovado encerra também a alteração que estava em análise. */
create or replace function public.time_off_close_edits()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update time_off_requests set status = 'cancelled', cancelled_by = auth.uid(), cancelled_at = now(), cancel_note = 'O pedido original foi cancelado'
    where replaces = new.id and status = 'pending';
  return null;
end $$;
drop trigger if exists time_off_close_edits_trg on time_off_requests;
create trigger time_off_close_edits_trg after update of status on time_off_requests
  for each row when (old.status = 'approved' and new.status = 'cancelled') execute function public.time_off_close_edits();

/** Saldos: numa alteração em análise, conta só a diferença para o que já está aprovado. */
create or replace function public.time_off_balances()
returns table (user_id uuid, available numeric, planned numeric, pending numeric)
language sql stable security definer set search_path = public as $$
  select u.id,
    coalesce((select sum(l.amount) from time_off_ledger l where l.user_id = u.id and l.effective_date <= public.time_off_today()), 0),
    coalesce((select sum(l.amount) from time_off_ledger l where l.user_id = u.id and l.effective_date > public.time_off_today()), 0),
    coalesce((select sum(r.amount - coalesce(o.amount, 0)) from time_off_requests r
              left join time_off_requests o on o.id = r.replaces and o.status = 'approved'
              where r.user_id = u.id and r.status = 'pending'), 0)
  from public.time_off_visible_users() u(id)
$$;

revoke all on function public.time_off_swap(uuid, uuid), public.time_off_close_edits(),
  public.time_off_edit(uuid, text, date, date, text[], numeric, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.time_off_edit(uuid, text, date, date, text[], numeric, uuid, uuid, text) to authenticated;

notify pgrst, 'reload schema';
