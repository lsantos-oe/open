-- ═══════════════════════════════════════════════════════════════════════════
-- Status report: status por frente (fase), modelos de report e comentário do período.
--
-- 1) phases: o retrato de cada frente para o report (saúde, situação, resumo, próximo passo, com quem está).
--    Tudo opcional; projeto sem preenchimento continua igual. As listas (saúde, situação, lado) moram no app,
--    sem CHECK, para crescer sem migração.
-- 2) report_models: modelos de report por projeto, com nome, compartilhados com o time (antes a configuração
--    ficava só no localStorage de quem gerou). config é o JSON de ReportConfig sem o comentário do período.
-- 3) status_report_links.comment: o comentário do período escrito ao gerar o link (o HTML publicado já o leva).
-- ═══════════════════════════════════════════════════════════════════════════

alter table phases add column if not exists health            text;     -- green | yellow | red
alter table phases add column if not exists situation         text;     -- in_production | in_development | in_validation | waiting_client | waiting_third_party | out_of_scope
alter table phases add column if not exists status_summary    text;     -- 1 linha
alter table phases add column if not exists next_step         text;
alter table phases add column if not exists with_whom         text[];   -- ordem importa: {ploomes,client} = "Ploomes, depois Cliente"
alter table phases add column if not exists status_updated_at timestamptz;
alter table phases add column if not exists status_updated_by uuid references profiles(id) on delete set null;

create table if not exists report_models (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references projects(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  config      jsonb not null,
  created_by  uuid references profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists report_models_project_name_idx on report_models(project_id, lower(btrim(name)));
alter table report_models enable row level security;
do $$ begin
  create policy "Autenticados gerenciam modelos de report" on report_models for all to authenticated using (true) with check (true);
exception when duplicate_object then null; end $$;

alter table status_report_links add column if not exists comment text;
