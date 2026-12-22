-- Testes de permissão e cálculo de 20261222_time_off.sql. Só para um Postgres local e descartável:
--   psql -d teste -f supabase/tests/time_off_bootstrap.sql -f supabase/migrations/20261222_time_off.sql -f supabase/migrations/20261223_time_off_creditos.sql -f supabase/tests/time_off.sql
create role anon; create role authenticated; create role service_role;
grant usage on schema public to anon,authenticated;
alter default privileges in schema public grant all on tables to anon,authenticated;
alter default privileges in schema public grant all on functions to anon,authenticated;
create schema auth; grant usage on schema auth to authenticated,anon;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function auth.role() returns text language sql stable as $$ select current_user::text $$;
create table profiles(id uuid primary key, email text, name text, avatar_url text, role text not null default 'member', active boolean not null default true);
alter table profiles enable row level security;
create policy a on profiles for select using(true);
create policy b on profiles for update using(auth.uid()=id);
create policy c on profiles for update using (exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin'));
create table settings(key text primary key, value jsonb not null, updated_at timestamptz, updated_by uuid);
alter table settings enable row level security; create policy a on settings for all using (auth.role()='authenticated');
create table notifications(id uuid primary key default gen_random_uuid(), user_id uuid references profiles(id), message text, link text, read boolean default false, created_at timestamptz default now());
alter table notifications enable row level security; create policy a on notifications for select using (auth.uid()=user_id);
create table clients(id uuid primary key default gen_random_uuid(), name text); create table projects(id uuid primary key default gen_random_uuid(), name text);
