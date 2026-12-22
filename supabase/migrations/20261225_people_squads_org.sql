-- ═══════════════════════════════════════════════════════════════════════════
-- Pessoas: cargo e squads (o organograma usa profiles.leader_id, que já existe).
--
-- 1) profiles.job_title: o cargo da pessoa, em texto livre. Só administrador altera (a política de autoedição do
--    perfil cobre a linha inteira, por isso o gatilho). Não muda acesso (role) nem função no playbook (functions).
-- 2) squad_members: quem está em cada squad. Uma pessoa pode estar em mais de um. Todos veem; só administrador altera.
-- 3) Excluir um squad que tem pessoas passa a exigir administrador (squad vazio continua como antes).
--
-- Precisa de 20261218_playbook_oe_onda0.sql (squads) e 20261222_time_off.sql (time_off_is_admin).
-- Aditiva e pode rodar de novo.
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── 1) Cargo ───────────────────────────────────────────────────────────────

alter table profiles add column if not exists job_title text;
do $$ begin
  alter table profiles add constraint profiles_job_title_check
    check (job_title is null or char_length(btrim(job_title)) between 1 and 80);
exception when duplicate_object then null; end $$;

create or replace function public.profiles_job_title_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.job_title is distinct from old.job_title
     and auth.uid() is not null and not public.time_off_is_admin() then  -- auth.uid() nulo = SQL Editor / service role
    raise exception 'Apenas administradores podem alterar o cargo.';
  end if;
  return new;
end $$;

drop trigger if exists profiles_job_title_guard_trg on profiles;
create trigger profiles_job_title_guard_trg before update on profiles
  for each row execute function public.profiles_job_title_guard();

-- ─── 2) Pessoas nos squads ──────────────────────────────────────────────────

create table if not exists squad_members (
  squad_id    uuid not null references squads(id) on delete cascade,
  user_id     uuid not null references profiles(id) on delete cascade,
  created_by  uuid default auth.uid() references profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  primary key (squad_id, user_id)
);
create index if not exists squad_members_user_idx on squad_members(user_id);

alter table squad_members enable row level security;
do $$ begin
  create policy "Autenticados veem as pessoas dos squads" on squad_members for select to authenticated using (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "Admins incluem pessoas nos squads" on squad_members for insert to authenticated
    with check (public.time_off_is_admin());
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "Admins removem pessoas dos squads" on squad_members for delete to authenticated
    using (public.time_off_is_admin());
exception when duplicate_object then null; end $$;

-- ─── 3) Excluir squad com pessoas ───────────────────────────────────────────

create or replace function public.squads_delete_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.time_off_is_admin()
     and exists (select 1 from squad_members where squad_id = old.id) then
    raise exception 'Este squad tem pessoas. Só administradores podem excluir.';
  end if;
  return old;
end $$;

drop trigger if exists squads_delete_guard_trg on squads;
create trigger squads_delete_guard_trg before delete on squads
  for each row execute function public.squads_delete_guard();
