-- ═══════════════════════════════════════════════════════════════════════════
-- Férias, folgas e créditos.
--
-- 1) profiles.leader_id: o líder da pessoa (só administrador altera; sem ciclos).
-- 2) time_off_rules: multiplicadores e limite negativo (linha única; só administrador altera).
-- 3) time_off_requests: tudo entra como pedido: trabalho extra, folga, férias (com créditos ou CLT) e ajuste.
-- 4) time_off_ledger: o extrato. Só as funções abaixo gravam nele; correção é estorno, nunca edição.
-- 5) time_off_task_decisions: o que foi decidido sobre cada tarefa que cai numa ausência aprovada.
--
-- A unidade é o período (manhã, tarde ou noite) = 0,5 dia. Saldos e valores são sempre em dias.
-- Quem vê o quê: a própria pessoa, os líderes dela (diretos e indiretos) e os administradores. Para o resto do time,
-- time_off_absences() devolve só "ausente" e as datas. Quem aprova: o líder direto ou um administrador.
--
-- Feriados e dias úteis vêm de settings (key = 'config'). Como passam a valer crédito, só administrador os altera.
--
-- Aditiva e pode rodar de novo.
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── 1) Líder ───────────────────────────────────────────────────────────────

alter table profiles add column if not exists leader_id uuid references profiles(id) on delete set null;
create index if not exists profiles_leader_idx on profiles(leader_id);

create or replace function public.time_off_is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin' and active)
$$;

create or replace function public.profiles_leader_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.leader_id is not distinct from old.leader_id then return new; end if;
  -- auth.uid() nulo = SQL Editor / service role
  if auth.uid() is not null and not public.time_off_is_admin() then
    raise exception 'Apenas administradores podem definir o líder.';
  end if;
  if new.leader_id is null then return new; end if;
  perform pg_advisory_xact_lock(hashtext('profiles_leader'));
  if new.leader_id = new.id then raise exception 'Uma pessoa não pode ser líder de si mesma.'; end if;
  if exists (
    with recursive up(id) as (
      select new.leader_id
      union
      select p.leader_id from profiles p join up on p.id = up.id where p.leader_id is not null
    ) select 1 from up where id = new.id
  ) then
    raise exception 'Essa escolha cria um ciclo: a pessoa já lidera (direta ou indiretamente) esse líder.';
  end if;
  return new;
end $$;

drop trigger if exists profiles_leader_guard_trg on profiles;
create trigger profiles_leader_guard_trg before update on profiles
  for each row execute function public.profiles_leader_guard();

/** Pessoas cujo painel o usuário atual vê: ele, os liderados diretos e indiretos e, para admin, todos. */
create or replace function public.time_off_visible_users()
returns setof uuid language sql stable security definer set search_path = public as $$
  with recursive down(id) as (
    select auth.uid() where auth.uid() is not null
    union
    select p.id from profiles p join down on p.leader_id = down.id
  )
  select id from down
  union
  select id from profiles where public.time_off_is_admin()
$$;

/** Pode aprovar, recusar, estornar e lançar para a pessoa: o líder direto ou um administrador. */
create or replace function public.time_off_can_approve(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.time_off_is_admin() or exists (
    select 1 from profiles p join profiles l on l.id = p.leader_id
    where p.id = p_user and l.id = auth.uid() and l.active
  )
$$;

-- ─── 2) Regras ──────────────────────────────────────────────────────────────

create table if not exists time_off_rules (
  id             boolean primary key default true check (id),
  holiday_mult   numeric(4,2) not null default 2   check (holiday_mult between 0 and 10),
  sunday_mult    numeric(4,2) not null default 2   check (sunday_mult between 0 and 10),
  saturday_mult  numeric(4,2) not null default 2   check (saturday_mult between 0 and 10),
  weekday_mult   numeric(4,2) not null default 1.5 check (weekday_mult between 0 and 10),
  birthday_days  numeric(4,2) not null default 1   check (birthday_days between 0 and 10),
  negative_limit numeric(5,2) not null default 4   check (negative_limit between 0 and 60),
  updated_by     uuid references profiles(id) on delete set null,
  updated_at     timestamptz not null default now()
);
insert into time_off_rules (id) values (true) on conflict do nothing;

alter table time_off_rules enable row level security;
do $$ begin
  create policy "Autenticados veem as regras" on time_off_rules for select to authenticated using (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "Admins editam as regras" on time_off_rules for update to authenticated
    using (public.time_off_is_admin()) with check (public.time_off_is_admin());
exception when duplicate_object then null; end $$;

-- Feriados e dias úteis: quem não é admin continua salvando o resto das configurações, mas estes ficam como estavam.
create or replace function public.settings_holidays_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if auth.uid() is null or public.time_off_is_admin() or old.key <> 'config' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' or new.key <> old.key then
    raise exception 'Apenas administradores podem excluir as configurações.';
  end if;
  foreach k in array array['holidays', 'holidayNames', 'workdays'] loop
    if old.value ? k then new.value := jsonb_set(new.value, array[k], old.value -> k);
    else new.value := new.value - k; end if;
  end loop;
  return new;
end $$;

drop trigger if exists settings_holidays_guard_trg on settings;
create trigger settings_holidays_guard_trg before update or delete on settings
  for each row execute function public.settings_holidays_guard();

-- ─── 3) Pedidos ─────────────────────────────────────────────────────────────

create table if not exists time_off_requests (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references profiles(id) on delete cascade,
  kind           text not null check (kind in ('extra', 'day_off', 'credit_vacation', 'clt_vacation', 'adjustment')),
  start_date     date not null,
  end_date       date not null,
  periods        text[] not null default '{}' check (periods <@ array['morning', 'afternoon', 'night']::text[]),
  amount         numeric(7,2) not null default 0,       -- em dias: positivo soma, negativo desconta
  breakdown      jsonb not null default '[]'::jsonb,    -- [{ date, day, periods, mult, value }]: a regra usada, dia a dia
  client_id      uuid references clients(id) on delete set null,
  project_id     uuid references projects(id) on delete set null,
  description    text check (description is null or char_length(description) <= 2000),
  status         text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  created_by     uuid references profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  decided_by     uuid references profiles(id) on delete set null,
  decided_at     timestamptz,
  decision_note  text,
  cancelled_by   uuid references profiles(id) on delete set null,
  cancelled_at   timestamptz,
  cancel_note    text,
  check (end_date >= start_date)
);
create index if not exists time_off_requests_user_idx on time_off_requests(user_id, start_date desc);
create index if not exists time_off_requests_pending_idx on time_off_requests(status) where status = 'pending';

alter table time_off_requests enable row level security;
do $$ begin
  create policy "Pedidos: a pessoa, os líderes e admins" on time_off_requests for select to authenticated
    using (user_id in (select public.time_off_visible_users()));
exception when duplicate_object then null; end $$;

-- ─── 4) Extrato ─────────────────────────────────────────────────────────────

create table if not exists time_off_ledger (
  id              bigint generated always as identity primary key,
  user_id         uuid not null references profiles(id) on delete cascade,
  request_id      uuid not null references time_off_requests(id) on delete cascade,
  amount          numeric(7,2) not null,
  effective_date  date not null,                       -- quando passa a contar no saldo disponível
  is_reversal     boolean not null default false,
  created_by      uuid references profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  unique (request_id, is_reversal)                     -- um lançamento e, no máximo, um estorno por pedido
);
create index if not exists time_off_ledger_user_idx on time_off_ledger(user_id, effective_date);

alter table time_off_ledger enable row level security;
do $$ begin
  create policy "Extrato: a pessoa, os líderes e admins" on time_off_ledger for select to authenticated
    using (user_id in (select public.time_off_visible_users()));
exception when duplicate_object then null; end $$;

-- Só as funções (security definer) gravam pedidos e extrato.
revoke insert, update, delete, truncate on time_off_requests, time_off_ledger from anon, authenticated;
revoke insert, delete, truncate on time_off_rules from anon, authenticated;

-- ─── 5) Decisão sobre as tarefas ────────────────────────────────────────────

create table if not exists time_off_task_decisions (
  request_id   uuid not null references time_off_requests(id) on delete cascade,
  entry_id     uuid not null,                          -- sem FK: pode ser subtarefa (jsonb)
  entry_name   text not null,
  decision     text not null check (decision in ('postpone', 'reassign', 'keep')),
  detail       text,                                   -- "de 10/01 para 12/01", "para Fulano"
  decided_by   uuid default auth.uid() references profiles(id) on delete set null,
  decided_at   timestamptz not null default now(),
  primary key (request_id, entry_id)
);

alter table time_off_task_decisions enable row level security;
do $$ begin
  create policy "Decisões: quem vê o pedido" on time_off_task_decisions for select to authenticated
    using (exists (select 1 from time_off_requests r where r.id = request_id));
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "Decisões: a pessoa ou quem aprova cria" on time_off_task_decisions for insert to authenticated
    with check (decided_by = auth.uid() and exists (
      select 1 from time_off_requests r where r.id = request_id and r.status = 'approved'
        and (r.user_id = auth.uid() or public.time_off_can_approve(r.user_id))));
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "Decisões: a pessoa ou quem aprova muda" on time_off_task_decisions for update to authenticated
    using (exists (
      select 1 from time_off_requests r where r.id = request_id and r.status = 'approved'
        and (r.user_id = auth.uid() or public.time_off_can_approve(r.user_id))))
    with check (decided_by = auth.uid() and exists (
      select 1 from time_off_requests r where r.id = request_id and r.status = 'approved'
        and (r.user_id = auth.uid() or public.time_off_can_approve(r.user_id))));
exception when duplicate_object then null; end $$;

-- ─── Cálculos ───────────────────────────────────────────────────────────────

create or replace function public.time_off_today()
returns date language sql stable as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;

/** 'holiday' | 'sunday' | 'saturday' | 'weekday', pelos feriados e dias úteis das Configurações. */
create or replace function public.time_off_day_kind(p_date date)
returns text language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from settings s where s.key = 'config' and s.value -> 'holidays' ? to_char(p_date, 'YYYY-MM-DD')) then 'holiday'
    when extract(isodow from p_date) = 7 then 'sunday'
    when extract(isodow from p_date) = 6
      and coalesce((select s.value ->> 'workdays' from settings s where s.key = 'config'), 'mon-fri') <> 'mon-sat' then 'saturday'
    else 'weekday'
  end
$$;

/** Quanto o pedido vale, dia a dia, pela regra de agora. Valida datas e períodos. */
create or replace function public.time_off_compute(p_kind text, p_start date, p_end date, p_periods text[],
  out amount numeric, out breakdown jsonb)
language plpgsql stable security definer set search_path = public as $$
declare
  v_rules time_off_rules%rowtype;
  v_day date; v_kind text; v_mult numeric; v_value numeric;
  v_n int := cardinality(p_periods);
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
      if v_kind = 'weekday' and p_periods <> array['night'] then
        raise exception 'Em dia útil (%), só a noite conta como trabalho extra.', to_char(v_day, 'DD/MM/YYYY');
      end if;
      v_mult := case v_kind when 'holiday' then v_rules.holiday_mult when 'sunday' then v_rules.sunday_mult
                            when 'saturday' then v_rules.saturday_mult else v_rules.weekday_mult end;
      v_value := v_n * 0.5 * v_mult;
    else
      if v_kind <> 'weekday' then continue; end if;   -- folga e férias com créditos só descontam dias úteis
      v_mult := 1;
      v_value := -v_n * 0.5;
    end if;
    amount := amount + v_value;
    breakdown := breakdown || jsonb_build_object('date', to_char(v_day, 'YYYY-MM-DD'), 'day', v_kind,
      'periods', to_jsonb(p_periods), 'mult', v_mult, 'value', v_value);
  end loop;
  if p_kind <> 'extra' and amount = 0 then raise exception 'Não há nenhum dia útil nessas datas.'; end if;
end $$;

/** Saldo que a pessoa terá na data (o disponível hoje + o que já está aprovado para entrar até lá). */
create or replace function public.time_off_balance_at(p_user uuid, p_date date)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount), 0) from time_off_ledger
  where user_id = p_user and effective_date <= greatest(p_date, public.time_off_today())
$$;

create or replace function public.time_off_kind_label(p_kind text)
returns text language sql immutable as $$
  select case p_kind when 'extra' then 'trabalho extra' when 'day_off' then 'folga' when 'credit_vacation' then 'férias com créditos'
    when 'clt_vacation' then 'férias CLT' else 'ajuste de créditos' end
$$;

create or replace function public.time_off_range_label(p_start date, p_end date)
returns text language sql immutable as $$
  select case when p_start = p_end then to_char(p_start, 'DD/MM/YYYY')
              else to_char(p_start, 'DD/MM/YYYY') || ' a ' || to_char(p_end, 'DD/MM/YYYY') end
$$;

create or replace function public.time_off_notify(p_user uuid, p_message text, p_link text)
returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, message, link)
  select p_user, p_message, p_link where p_user is not null and p_user is distinct from auth.uid()
$$;

/** Aprova de fato: grava no extrato. Trabalho extra só entra no saldo quando a data chega; o resto, na hora. */
create or replace function public.time_off_post(p_request uuid)
returns void language sql security definer set search_path = public as $$
  insert into time_off_ledger (user_id, request_id, amount, effective_date, created_by)
  select user_id, id, amount,
         case when kind = 'extra' then greatest(end_date, public.time_off_today()) else public.time_off_today() end, auth.uid()
  from time_off_requests where id = p_request and amount <> 0
$$;

/** Barra o desconto que passa do limite negativo na data em que a ausência começa. */
create or replace function public.time_off_check_limit(p_user uuid, p_amount numeric, p_start date)
returns void language plpgsql stable security definer set search_path = public as $$
declare v_after numeric := public.time_off_balance_at(p_user, p_start) + p_amount;
        v_limit numeric := (select negative_limit from time_off_rules);
begin
  if p_amount < 0 and v_after < -v_limit then
    raise exception 'Saldo insuficiente: ficaria em % dias e o limite negativo é de % dias.',
      replace(trim_scale(v_after)::text, '.', ','), replace(trim_scale(v_limit)::text, '.', ',');
  end if;
end $$;

-- ─── Ações ──────────────────────────────────────────────────────────────────

/** Prévia: quanto vale e como fica o saldo. */
create or replace function public.time_off_preview(p_user uuid, p_kind text, p_start date, p_end date, p_periods text[])
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_amount numeric; v_breakdown jsonb; v_balance numeric;
begin
  if p_user not in (select public.time_off_visible_users()) then raise exception 'Você não tem acesso a esta pessoa.'; end if;
  if p_kind not in ('extra', 'day_off', 'credit_vacation', 'clt_vacation') then raise exception 'Tipo inválido.'; end if;
  select c.amount, c.breakdown into v_amount, v_breakdown
    from public.time_off_compute(p_kind, p_start, p_end, case when p_kind = 'credit_vacation' then array['morning', 'afternoon'] else p_periods end) c;
  v_balance := public.time_off_balance_at(p_user, case when v_amount < 0 then p_start else p_end end);
  return jsonb_build_object('amount', v_amount, 'breakdown', v_breakdown, 'balance', v_balance, 'after', v_balance + v_amount,
    'negativeLimit', (select negative_limit from time_off_rules));
end $$;

/** Cria o pedido. Lançado por quem aprova para outra pessoa, já nasce aprovado (ajuste sempre nasce aprovado). */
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

  v_auto := p_kind = 'adjustment' or (p_user <> v_me and v_approver);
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

/** Aprova ou recusa. Líder não decide o próprio pedido; administrador pode (o extrato mostra quem decidiu). */
create or replace function public.time_off_decide(p_request uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r time_off_requests%rowtype; v_note text := nullif(btrim(p_note), ''); v_who text; v_text text;
begin
  select * into r from time_off_requests where id = p_request;
  if r.id is null or not public.time_off_can_approve(r.user_id) then raise exception 'Só o líder direto ou um administrador pode decidir este pedido.'; end if;
  perform pg_advisory_xact_lock(hashtext('time_off:' || r.user_id));
  select * into r from time_off_requests where id = p_request for update;
  if r.status <> 'pending' then raise exception 'Este pedido já foi decidido.'; end if;
  if p_approve is null then raise exception 'Informe a decisão.'; end if;
  if not p_approve and v_note is null then raise exception 'Informe o motivo da recusa.'; end if;
  if p_approve then perform public.time_off_check_limit(r.user_id, r.amount, r.start_date); end if;

  update time_off_requests set status = case when p_approve then 'approved' else 'rejected' end,
    decided_by = auth.uid(), decided_at = now(), decision_note = v_note where id = r.id;
  if p_approve then perform public.time_off_post(r.id); end if;

  select coalesce(nullif(btrim(name), ''), email, 'Alguém') into v_who from profiles where id = auth.uid();
  v_text := public.time_off_kind_label(r.kind) || ' (' || public.time_off_range_label(r.start_date, r.end_date) || ')';
  perform public.time_off_notify(r.user_id,
    v_who || case when p_approve then ' aprovou: ' else ' recusou: ' end || v_text || '.'
      || case when not p_approve then ' Motivo: ' || v_note
              when r.kind <> 'extra' then ' Confira as tarefas desse período.' else '' end,
    '/time-off?request=' || r.id);
end $$;

/** Cancela um pedido pendente ou estorna um aprovado (o valor volta pelo extrato, com a mesma data de efeito).
 *  A própria pessoa: pendentes e ausências que ainda não começaram. Quem aprova: qualquer um dos liderados. */
create or replace function public.time_off_cancel(p_request uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r time_off_requests%rowtype; v_own boolean; v_approver boolean; v_who text; v_text text;
begin
  select * into r from time_off_requests where id = p_request;
  v_own := r.user_id = auth.uid();
  v_approver := r.id is not null and public.time_off_can_approve(r.user_id);
  if r.id is null or not (coalesce(v_own, false) or v_approver) then raise exception 'Você não pode cancelar este pedido.'; end if;
  perform pg_advisory_xact_lock(hashtext('time_off:' || r.user_id));
  select * into r from time_off_requests where id = p_request for update;
  if r.status not in ('pending', 'approved') then raise exception 'Este pedido já foi encerrado.'; end if;
  if r.status = 'approved' and not v_approver
     and not (r.kind in ('day_off', 'credit_vacation', 'clt_vacation') and r.start_date > public.time_off_today()) then
    raise exception 'Depois de aprovado, só o líder direto ou um administrador pode estornar.';
  end if;

  if r.status = 'approved' then
    insert into time_off_ledger (user_id, request_id, amount, effective_date, is_reversal, created_by)
    select user_id, request_id, -amount, effective_date, true, auth.uid() from time_off_ledger where request_id = r.id and not is_reversal;
  end if;
  update time_off_requests set status = 'cancelled', cancelled_by = auth.uid(), cancelled_at = now(),
    cancel_note = nullif(btrim(p_note), '') where id = r.id;

  select coalesce(nullif(btrim(name), ''), email, 'Alguém') into v_who from profiles where id = auth.uid();
  v_text := public.time_off_kind_label(r.kind) || ' (' || public.time_off_range_label(r.start_date, r.end_date) || ')';
  if not v_own then
    perform public.time_off_notify(r.user_id, v_who || ' cancelou: ' || v_text || '.', '/time-off?request=' || r.id);
  elsif r.status = 'approved' then
    perform public.time_off_notify(r.decided_by, v_who || ' cancelou: ' || v_text || '.', '/time-off?tab=team&request=' || r.id);
  end if;
end $$;

/** Saldos de quem o usuário atual pode ver: disponível hoje, previsto (entra em data futura) e pedidos em análise. */
create or replace function public.time_off_balances()
returns table (user_id uuid, available numeric, planned numeric, pending numeric)
language sql stable security definer set search_path = public as $$
  select u.id,
    coalesce((select sum(l.amount) from time_off_ledger l where l.user_id = u.id and l.effective_date <= public.time_off_today()), 0),
    coalesce((select sum(l.amount) from time_off_ledger l where l.user_id = u.id and l.effective_date > public.time_off_today()), 0),
    coalesce((select sum(r.amount) from time_off_requests r where r.user_id = u.id and r.status = 'pending'), 0)
  from public.time_off_visible_users() u(id)
$$;

/** Ausências aprovadas, para o time todo: só quem e quando. Sem tipo, motivo nem saldo. */
create or replace function public.time_off_absences(p_from date, p_to date)
returns table (user_id uuid, start_date date, end_date date, periods text[])
language sql stable security definer set search_path = public as $$
  select r.user_id, r.start_date, r.end_date, r.periods from time_off_requests r
  where auth.uid() is not null and r.status = 'approved' and r.kind in ('day_off', 'credit_vacation', 'clt_vacation')
    and r.start_date <= p_to and r.end_date >= p_from
  order by r.start_date
$$;

-- ─── Quem pode chamar ───────────────────────────────────────────────────────

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname like 'time\_off\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname in ('time_off_is_admin', 'time_off_visible_users', 'time_off_can_approve', 'time_off_preview', 'time_off_submit',
                     'time_off_decide', 'time_off_cancel', 'time_off_balances', 'time_off_absences') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
