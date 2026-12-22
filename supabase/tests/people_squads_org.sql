-- Testes de permissão de 20261225_people_squads_org.sql. Só para um Postgres local e descartável:
--   psql -v ON_ERROR_STOP=1 -d teste -f supabase/tests/time_off_bootstrap.sql -f supabase/migrations/20261222_time_off.sql \
--     -c "create table squads(id uuid primary key default gen_random_uuid(), name text not null); alter table squads enable row level security; create policy s on squads for all using (auth.role() = 'authenticated')" \
--     -f supabase/migrations/20261225_people_squads_org.sql -f supabase/tests/people_squads_org.sql
\set ON_ERROR_STOP on
create or replace function t_ok(cond boolean, what text) returns void language plpgsql as $$ begin if cond is not true then raise exception 'FALHOU: %', what; end if; end $$;
create or replace function t_fails(q text, pat text) returns void language plpgsql as $$ declare ok boolean := false; begin
  begin execute q; exception when others then if sqlerrm not like '%' || pat || '%' then raise; end if; ok := true; end;
  if not ok then raise exception 'FALHOU: deveria dar erro: %', q; end if; end $$;
grant execute on function t_ok(boolean, text), t_fails(text, text) to authenticated;
insert into profiles(id, name, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'Admin T', 'admin'), ('00000000-0000-0000-0000-0000000000f2', 'Membro T', 'member');
insert into squads(id, name) values ('00000000-0000-0000-0000-0000000000e1', 'Squad T1'), ('00000000-0000-0000-0000-0000000000e2', 'Squad T2');
set role authenticated;

-- Membro: não muda o próprio cargo, não se inclui em squad; continua editando o próprio nome
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f2';
select t_fails($$update profiles set job_title = 'CEO' where id = auth.uid()$$, 'cargo');
select t_fails($$insert into squad_members(squad_id, user_id) values ('00000000-0000-0000-0000-0000000000e1', auth.uid())$$, 'row-level security');
update profiles set name = 'Membro T2' where id = auth.uid();
select t_ok((select name = 'Membro T2' from profiles where id = auth.uid()), 'membro edita o nome');

-- Admin: muda cargo e squads
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
update profiles set job_title = 'Analista' where id = '00000000-0000-0000-0000-0000000000f2';
select t_ok((select job_title = 'Analista' from profiles where id = '00000000-0000-0000-0000-0000000000f2'), 'admin muda o cargo');
select t_fails($$update profiles set job_title = '  ' where id = auth.uid()$$, 'profiles_job_title_check');
insert into squad_members(squad_id, user_id) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000f2'), ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000f2');

-- Membro: vê as pessoas, não remove, não exclui squad com gente
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f2';
select t_ok((select count(*) = 2 from squad_members), 'membro vê as pessoas dos squads');
delete from squad_members;
select t_ok((select count(*) = 2 from squad_members), 'membro não remove');
select t_fails($$delete from squads where id = '00000000-0000-0000-0000-0000000000e1'$$, 'Só administradores');

-- Admin exclui o squad e as ligações vão junto
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
delete from squads where id = '00000000-0000-0000-0000-0000000000e1';
select t_ok((select count(*) = 1 from squad_members), 'excluir squad remove só as ligações dele');
delete from squad_members where squad_id = '00000000-0000-0000-0000-0000000000e2';
reset role;
delete from squads where id = '00000000-0000-0000-0000-0000000000e2';
select 'people_squads_org: ok' as resultado;
