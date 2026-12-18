-- ═══════════════════════════════════════════════════════════════════════════
-- Playbook de OE, Onda 0 (piloto a partir de 04/01/2027).
--
-- 1) profiles.functions: função de trabalho da pessoa (FDE, FDE Operador, Dev, Coordenação, Diretoria), separada do
--    acesso (admin/member). Várias por pessoa.
-- 2) squads: as carteiras do time.
-- 3) clients: FDE dono, FDEs Operadores, squad, formato de atendimento, slot, situação no modelo, duração do ciclo
--    (padrão 20 dias úteis, alterada no máximo uma vez, com quem e por quê) e meta de WAU.
-- 4) incidents: tipo da solicitação (incidente, ajuste, evolução), categorias, canal, solicitante e a decisão de
--    "Evoluir"; incident_time_logs: horas lançadas por pessoa e dia.
-- 5) project_contacts: sponsors e champions do cliente no projeto, com "recebe pesquisa de CSAT".
-- 6) project_cycles + entries.cycle_id: ciclos como sprints dentro do projeto (janela de dias úteis, aceite do plano,
--    cobrança e desfecho). Tarefa de um ciclo começa e termina dentro dele (o app confere).
-- 7) app_templates: templates de projeto e de incidente no banco, compartilhados pelo time (antes: localStorage).
--
-- Tudo opcional e aditivo: nada existente muda de valor. Pode rodar de novo.
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── 1) Função de trabalho ──────────────────────────────────────────────────

alter table profiles add column if not exists functions text[] not null default '{}';

do $$ begin
  alter table profiles add constraint profiles_functions_check
    check (functions <@ array['fde', 'fde_operador', 'dev', 'coordenacao', 'diretoria']::text[]);
exception when duplicate_object then null; end $$;

-- ─── 2) Squads ──────────────────────────────────────────────────────────────

create table if not exists squads (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  created_by  uuid references profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
create unique index if not exists squads_name_uniq on squads (lower(btrim(name)));

alter table squads enable row level security;
do $$ begin
  create policy "Autenticados acessam squads" on squads for all using (auth.role() = 'authenticated');
exception when duplicate_object then null; end $$;

-- ─── 3) Conta no modelo ─────────────────────────────────────────────────────

alter table clients add column if not exists fde_owner_id        uuid references profiles(id) on delete set null;
alter table clients add column if not exists fde_operator_ids    uuid[] not null default '{}';
alter table clients add column if not exists squad_id            uuid references squads(id) on delete set null;
alter table clients add column if not exists service_format      text;   -- dupla_ciclo | fde_sustentacao | operador_sustentacao | fora_modelo
alter table clients add column if not exists slot                text;   -- 1/3 | 2/3 | 1
alter table clients add column if not exists model_situation     text not null default 'fora_modelo';  -- fora_modelo | em_diagnostico | no_modelo
alter table clients add column if not exists cycle_days          int not null default 20;
alter table clients add column if not exists cycle_days_changed  jsonb;  -- { from, to, at, byId, reason } — a única alteração permitida
alter table clients add column if not exists wau_target          numeric(5,2) not null default 65;

do $$ begin
  alter table clients add constraint clients_service_format_check
    check (service_format is null or service_format in ('dupla_ciclo', 'fde_sustentacao', 'operador_sustentacao', 'fora_modelo'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table clients add constraint clients_slot_check check (slot is null or slot in ('1/3', '2/3', '1'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table clients add constraint clients_model_situation_check
    check (model_situation in ('fora_modelo', 'em_diagnostico', 'no_modelo'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table clients add constraint clients_cycle_days_check check (cycle_days between 5 and 60);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table clients add constraint clients_wau_target_check check (wau_target between 0 and 100);
exception when duplicate_object then null; end $$;

-- R10: a duração do ciclo muda no máximo uma vez por conta (o banco confere, vale também para a API e a IA).
create or replace function public.clients_cycle_days_once()
returns trigger language plpgsql as $$
begin
  if new.cycle_days is distinct from old.cycle_days then
    if old.cycle_days_changed is not null then
      raise exception 'A duração do ciclo desta conta já foi alterada uma vez e não pode mudar de novo.';
    end if;
    if new.cycle_days_changed is null then
      raise exception 'Informe o motivo para alterar a duração do ciclo.';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists clients_cycle_days_once on clients;
create trigger clients_cycle_days_once before update of cycle_days on clients
  for each row execute function public.clients_cycle_days_once();

-- ─── 4) Solicitação de sustentação ──────────────────────────────────────────

alter table incidents add column if not exists request_type          text;            -- incidente | ajuste | evolucao
alter table incidents add column if not exists categories            text[] not null default '{}';
alter table incidents add column if not exists channel               text;            -- email | whatsapp | reuniao | slack | telefone | outro
alter table incidents add column if not exists requester_contact_id  uuid references contacts(id) on delete set null;
alter table incidents add column if not exists evolution             jsonb;           -- { decision, at, byId, note, projectId?, reviewAt? }

do $$ begin
  alter table incidents add constraint incidents_request_type_check
    check (request_type is null or request_type in ('incidente', 'ajuste', 'evolucao'));
exception when duplicate_object then null; end $$;

create table if not exists incident_time_logs (
  id           uuid primary key default gen_random_uuid(),
  incident_id  uuid not null references incidents(id) on delete cascade,
  user_id      uuid references profiles(id) on delete set null,
  date         date not null default current_date,
  hours        numeric(6,2) not null check (hours > 0 and hours <= 24),
  note         text,
  created_by   uuid references profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists incident_time_logs_incident_idx on incident_time_logs(incident_id);
create index if not exists incident_time_logs_date_idx on incident_time_logs(date);

alter table incident_time_logs enable row level security;
do $$ begin
  create policy "Autenticados acessam incident_time_logs" on incident_time_logs for all using (auth.role() = 'authenticated');
exception when duplicate_object then null; end $$;

-- ─── 5) Sponsors e champions no projeto ─────────────────────────────────────

create table if not exists project_contacts (
  project_id      uuid not null references projects(id) on delete cascade,
  contact_id      uuid not null references contacts(id) on delete cascade,
  role            text not null check (role in ('sponsor', 'champion')),
  receives_survey boolean not null default true,
  created_at      timestamptz not null default now(),
  primary key (project_id, contact_id)
);

alter table project_contacts enable row level security;
do $$ begin
  create policy "Autenticados acessam project_contacts" on project_contacts for all using (auth.role() = 'authenticated');
exception when duplicate_object then null; end $$;

-- ─── 6) Ciclos (sprints) ────────────────────────────────────────────────────

create table if not exists project_cycles (
  id                    uuid primary key default gen_random_uuid(),
  project_id            uuid not null references projects(id) on delete cascade,
  number                int not null check (number > 0),
  start_date            date not null,
  end_date              date not null,
  status                text not null default 'planned' check (status in ('planned', 'in_progress', 'closed')),
  plan_accepted_at      date,
  plan_accepted_by      uuid references contacts(id) on delete set null,
  billed                boolean,
  allocation            text,
  contract_ref          text,
  outcome               text check (outcome is null or outcome in ('success', 'failure')),
  client_decision       text check (client_decision is null or client_decision in ('renew', 'reduce', 'end')),
  closing_note          text,
  closed_at             timestamptz,
  created_by            uuid references profiles(id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  check (end_date >= start_date),
  unique (project_id, number)
);
create index if not exists project_cycles_project_idx on project_cycles(project_id);

alter table project_cycles enable row level security;
do $$ begin
  create policy "Autenticados acessam project_cycles" on project_cycles for all using (auth.role() = 'authenticated');
exception when duplicate_object then null; end $$;

-- R11: sem plano aprovado pelo cliente, o ciclo não entra em andamento.
create or replace function public.project_cycles_require_acceptance()
returns trigger language plpgsql as $$
begin
  if new.status = 'in_progress' and (new.plan_accepted_at is null) then
    raise exception 'O ciclo só entra em andamento com o aceite do plano registrado.';
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists project_cycles_require_acceptance on project_cycles;
create trigger project_cycles_require_acceptance before insert or update on project_cycles
  for each row execute function public.project_cycles_require_acceptance();

alter table entries add column if not exists cycle_id uuid references project_cycles(id) on delete set null;
create index if not exists entries_cycle_idx on entries(cycle_id);

-- ─── 7) Templates no banco ──────────────────────────────────────────────────
-- id = o id do template no app (texto). data = ProjectTemplate ou IncidentTemplate (JSON do app).

create table if not exists app_templates (
  id          text primary key,
  kind        text not null check (kind in ('project', 'incident')),
  data        jsonb not null,
  updated_by  uuid references profiles(id) on delete set null,
  updated_at  timestamptz not null default now()
);

alter table app_templates enable row level security;
do $$ begin
  create policy "Autenticados acessam app_templates" on app_templates for all using (auth.role() = 'authenticated');
exception when duplicate_object then null; end $$;
