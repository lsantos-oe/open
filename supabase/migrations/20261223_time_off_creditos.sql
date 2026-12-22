-- Férias e folgas: ajustes nos créditos. Rode depois de 20261222_time_off.sql. Pode rodar de novo.
--
-- 1) Trabalho extra num intervalo de datas: os dias úteis no meio só somam a noite, em vez de barrar o pedido inteiro.
-- 2) Trabalho extra que o administrador lança para si mesmo já nasce aprovado. Folga e férias dele continuam como pedido.

create or replace function public.time_off_compute(p_kind text, p_start date, p_end date, p_periods text[],
  out amount numeric, out breakdown jsonb)
language plpgsql stable security definer set search_path = public as $$
declare
  v_rules time_off_rules%rowtype;
  v_day date; v_kind text; v_mult numeric; v_value numeric;
  v_n int := cardinality(p_periods);
  v_day_periods text[];
begin
  amount := 0; breakdown := '[]'::jsonb;
  if p_start is null or p_end is null then raise exception 'Informe as datas.'; end if;
  if p_end < p_start then raise exception 'A data final vem antes da inicial.'; end if;
  if p_end - p_start > 180 then raise exception 'O período é longo demais (máximo de 180 dias).'; end if;
  if p_kind = 'clt_vacation' then return; end if;
  if coalesce(v_n, 0) = 0 then raise exception 'Escolha ao menos um período.'; end if;

  select * into v_rules from time_off_rules;
  for v_day in select d::date from generate_series(p_start::timestamp, p_end::timestamp, interval '1 day') d loop
    v_kind := public.time_off_day_kind(v_day);
    if p_kind = 'extra' then
      -- em dia útil, manhã e tarde são o expediente: num intervalo que passa por ele, só a noite soma
      v_day_periods := case when v_kind = 'weekday' then array(select x from unnest(p_periods) x where x = 'night') else p_periods end;
      if cardinality(v_day_periods) = 0 then continue; end if;
      v_mult := case v_kind when 'holiday' then v_rules.holiday_mult when 'sunday' then v_rules.sunday_mult
                            when 'saturday' then v_rules.saturday_mult else v_rules.weekday_mult end;
      v_value := cardinality(v_day_periods) * 0.5 * v_mult;
    else
      if v_kind <> 'weekday' then continue; end if;   -- folga e férias com créditos só descontam dias úteis
      v_day_periods := p_periods;
      v_mult := 1;
      v_value := -v_n * 0.5;
    end if;
    amount := amount + v_value;
    breakdown := breakdown || jsonb_build_object('date', to_char(v_day, 'YYYY-MM-DD'), 'day', v_kind,
      'periods', to_jsonb(v_day_periods), 'mult', v_mult, 'value', v_value);
  end loop;
  if p_kind = 'extra' and breakdown = '[]'::jsonb then raise exception 'Em dia útil, só a noite conta como trabalho extra.'; end if;
  if p_kind <> 'extra' and amount = 0 then raise exception 'Não há nenhum dia útil nessas datas.'; end if;
end $$;

/** Cria o pedido. Lançado por quem aprova já nasce aprovado; só a folga e as férias do próprio administrador ficam como pedido. */
create or replace function public.time_off_submit(p_user uuid, p_kind text, p_start date, p_end date, p_periods text[],
  p_amount numeric default null, p_client uuid default null, p_project uuid default null, p_description text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_id uuid; v_amount numeric; v_breakdown jsonb;
  v_periods text[];
  v_desc text := nullif(btrim(p_description), '');
  v_approver boolean := public.time_off_can_approve(p_user);
  v_auto boolean;
  v_who text; v_leader uuid; v_text text;
begin
  if v_me is null then raise exception 'Entre no Open para continuar.'; end if;
  if p_user <> v_me and not v_approver then raise exception 'Só o líder direto ou um administrador pode lançar para esta pessoa.'; end if;
  if not exists (select 1 from profiles where id = p_user) then raise exception 'Pessoa não encontrada.'; end if;
  if p_kind is null or p_kind not in ('extra', 'day_off', 'credit_vacation', 'clt_vacation', 'adjustment') then raise exception 'Tipo inválido.'; end if;
  if p_kind = 'adjustment' and not v_approver then raise exception 'Só o líder ou um administrador pode lançar ajustes.'; end if;
  if p_kind in ('extra', 'adjustment') and v_desc is null then raise exception 'Descreva o motivo.'; end if;

  -- um pedido por vez por pessoa: saldo e sobreposição são conferidos sem corrida
  perform pg_advisory_xact_lock(hashtext('time_off:' || p_user));

  -- períodos sem repetição e em ordem
  select coalesce(array_agg(x order by array_position(array['morning', 'afternoon', 'night'], x)), '{}') into v_periods
    from (select distinct unnest(p_periods) x) s;
  if p_kind in ('credit_vacation', 'clt_vacation') then v_periods := array['morning', 'afternoon']; end if;
  if p_kind = 'day_off' and 'night' = any(v_periods) then raise exception 'Folga é de manhã, de tarde ou o dia inteiro.'; end if;

  if p_kind = 'adjustment' then
    v_periods := '{}'; v_breakdown := '[]'::jsonb; v_amount := round(p_amount, 2);
    if coalesce(v_amount, 0) = 0 then raise exception 'Informe quantos dias somar ou descontar.'; end if;
    if abs(v_amount) > 365 then raise exception 'Valor fora do limite.'; end if;
    if p_start is null or p_end is null then raise exception 'Informe a data.'; end if;
  else
    select c.amount, c.breakdown into v_amount, v_breakdown from public.time_off_compute(p_kind, p_start, p_end, v_periods) c;
    if exists (
      select 1 from time_off_requests r
      where r.user_id = p_user and r.status in ('pending', 'approved') and r.kind <> 'adjustment'
        and (r.kind = 'extra') = (p_kind = 'extra')
        and r.start_date <= p_end and r.end_date >= p_start and r.periods && v_periods
    ) then
      raise exception 'Já existe um pedido para esta pessoa nessas datas e períodos.';
    end if;
    perform public.time_off_check_limit(p_user, v_amount, p_start);
  end if;

  v_auto := p_kind = 'adjustment' or (v_approver and (p_user <> v_me or p_kind = 'extra'));
  insert into time_off_requests (user_id, kind, start_date, end_date, periods, amount, breakdown, client_id, project_id, description,
                                 status, created_by, decided_by, decided_at)
  values (p_user, p_kind, p_start, p_end, v_periods, v_amount, v_breakdown, p_client, p_project, v_desc,
          case when v_auto then 'approved' else 'pending' end, v_me, case when v_auto then v_me end, case when v_auto then now() end)
  returning id into v_id;

  select coalesce(nullif(btrim(name), ''), email, 'Alguém'), leader_id into v_who, v_leader from profiles where id = v_me;
  v_text := public.time_off_kind_label(p_kind) || ' (' || public.time_off_range_label(p_start, p_end) || ')';
  if v_auto then
    perform public.time_off_post(v_id);
    perform public.time_off_notify(p_user, v_who || ' lançou para você: ' || v_text || '.', '/time-off?request=' || v_id);
  elsif exists (select 1 from profiles where id = v_leader and active) then
    perform public.time_off_notify(v_leader, v_who || ' pediu aprovação: ' || v_text || '.', '/time-off?tab=team&request=' || v_id);
  else
    perform public.time_off_notify(p.id, v_who || ' pediu aprovação: ' || v_text || '.', '/time-off?tab=team&request=' || v_id)
      from profiles p where p.role = 'admin' and p.active;
  end if;
  return v_id;
end $$;
