-- Rode depois de time_off.sql (mesmo banco descartável), de 20261224_time_off_ploomes.sql e de 20261227_time_off_clt_cycle.sql.
-- Lá: a = admin, b = líder de c e e, c = líder de d; f = sem líder.
\set ON_ERROR_STOP 1
create function sync(p_items jsonb, p_people jsonb default null) returns jsonb language sql as $$
  select time_off_ploomes_apply('2030-01-01', coalesce(p_people, jsonb_build_array(jsonb_build_object('user_id', u('d'), 'balance', 20, 'expires_on', '2031-01-01'),
    jsonb_build_object('user_id', u('b'), 'balance', -10, 'expires_on', null))), p_items) $$;
create function item(id int, who text, k text, s text, e text, st text) returns jsonb language sql as $$
  select jsonb_build_object('external_id', id, 'user_id', u(who), 'kind', k, 'start_date', s, 'end_date', e, 'status', st) $$;
create temp table ledger_before as select count(*) n from time_off_ledger;
select set_config('request.jwt.claim.sub', '', false);

select eq(sync(jsonb_build_array(item(1, 'd', 'clt_vacation', '2031-02-03', '2031-02-14', 'approved'), item(2, 'd', 'day_off', '2031-03-03', '2031-03-03', 'pending'),
  item(3, 'f', 'clt_vacation', '2030-03-10', '2030-03-20', 'approved'))) - 'skipped', '{"created":2,"updated":0,"removed":0}'::jsonb, 'primeira leitura: f já tinha férias no Open');
select eq((select count(*)::int from time_off_requests where user_id = u('f') and source = 'ploomes'), 0, 'não duplica');
select eq(sync(jsonb_build_array(item(1, 'd', 'clt_vacation', '2031-02-03', '2031-02-14', 'approved'), item(2, 'd', 'day_off', '2031-03-03', '2031-03-03', 'pending'))),
  '{"created":0,"updated":0,"removed":0,"skipped":[]}'::jsonb, 'rodar de novo não muda nada');
select eq(sync(jsonb_build_array(item(1, 'd', 'clt_vacation', '2031-02-10', '2031-02-21', 'approved'))) ->> 'removed', '1', 'saiu do Ploomes');
select eq((select status from time_off_requests where external_id = 2), 'cancelled', 'cancelado');
select eq(sync(jsonb_build_array(item(1, 'd', 'clt_vacation', '2031-02-10', '2031-02-21', 'approved'), item(2, 'd', 'day_off', '2031-03-03', '2031-03-03', 'approved'))) ->> 'updated', '1', 'voltou');
select eq((select status || coalesce(cancel_note, '') from time_off_requests where external_id = 2), 'approved', 'reativado');
select eq((select count(*) from time_off_ledger), (select n from ledger_before), 'créditos intactos');
select fails($$select sync('[]')$$, 'vazia'); select fails($$select sync('[{"external_id":9}]', '[]')$$, 'vazia');

-- dias vendidos e período de 14 dias; leitura sem esses campos (função antiga) deixa vazio
select eq((select sold_days from time_off_clt where user_id = u('d')), null::int, 'sem os campos novos');
select sync(jsonb_build_array(item(1, 'd', 'clt_vacation', '2031-02-10', '2031-02-21', 'approved'), item(2, 'd', 'day_off', '2031-03-03', '2031-03-03', 'approved')),
  jsonb_build_array(jsonb_build_object('user_id', u('d'), 'balance', 20, 'expires_on', '2031-01-01', 'sold_days', 10, 'sold_before', 5, 'period14', true, 'period14_start', '2030-06-03', 'period14_end', '2030-06-16'),
    jsonb_build_object('user_id', u('b'), 'balance', -10)));
select eq((select format('%s %s %s %s %s', sold_days, sold_before, period14, period14_start, period14_end) from time_off_clt where user_id = u('d')), '10 5 t 2030-06-03 2030-06-16', 'ciclo gravado');

set role authenticated;
select login('d'); select eq((select balance from time_off_clt), 20.0, 'd vê o próprio saldo');
select fails($$select time_off_cancel((select id from time_off_requests where external_id = 1))$$, 'vem do Ploomes');
select fails($$select time_off_submit(u('d'), 'day_off', '2031-02-12', '2031-02-12', '{morning}')$$, 'Já existe');
select login('c'); select eq((select count(*)::int from time_off_clt), 1, 'c vê d');
select login('b'); select eq((select count(*)::int from time_off_clt), 2, 'b vê d e a si');
select login('e'); select eq((select count(*)::int from time_off_clt), 0, 'e não vê ninguém');
select eq((select count(*)::int from time_off_absences('2031-02-01', '2031-03-31')), 2, 'time vê as ausências');
select login('a'); select fails($$select time_off_cancel((select id from time_off_requests where external_id = 1))$$, 'vem do Ploomes');
select fails($$select time_off_ploomes_apply('2030-01-01', '[]', '[]')$$, 'permission'); select fails($$update time_off_clt set balance = 1$$, 'permission|row-level');
reset role; set role anon; select fails($$select * from time_off_clt$$, 'permission'); reset role;
\echo TESTES DO PLOOMES PASSARAM
