-- Rode depois de time_off_bootstrap.sql e da migração (ver o cabeçalho do bootstrap).
-- Pessoas: a = admin, b = líder de c e e, c = líder de d; f = sem líder.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
insert into profiles (id, name, role) select ('00000000-0000-4000-8000-00000000000' || x)::uuid, x, case x when 'a' then 'admin' else 'member' end
  from unnest(array['a','b','c','d','e','f']) x;
insert into settings values ('config', '{"holidays":["2030-01-01","2030-04-19"],"holidayNames":{},"workdays":"mon-fri"}');

create function u(x text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000000000' || x)::uuid $$;
create function login(x text) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', u(x)::text, false); end $$;
create function eq(got anyelement, want anyelement, what text) returns void language plpgsql as $$
  begin if got is distinct from want then raise exception 'FALHOU %: veio %, esperado %', what, got, want; end if; end $$;
create function fails(q text, pat text) returns void language plpgsql as $$
  begin
    begin execute q; exception when others then
      if sqlerrm !~* pat then raise exception 'FALHOU [%]: erro inesperado: %', q, sqlerrm; end if; return; end;
    raise exception 'FALHOU: deveria dar erro: %', q;
  end $$;
grant execute on all functions in schema public to authenticated;
-- as internas continuam fechadas, como na migração
revoke execute on function time_off_post(uuid), time_off_notify(uuid, text, text), time_off_compute(text, date, date, text[]) from authenticated, public;

set role authenticated;
-- líderes: só admin define; sem ciclo
select login('b'); select fails($$update profiles set leader_id = u('a') where id = u('b')$$, 'Apenas administradores');
select login('a');
update profiles set leader_id = u('b') where id in (u('c'), u('e'));
update profiles set leader_id = u('c') where id = u('d');
select fails($$update profiles set leader_id = u('d') where id = u('b')$$, 'ciclo');
select fails($$update profiles set leader_id = u('b') where id = u('b')$$, 'si mesma');

-- visibilidade: direto + indireto
select login('b'); select eq((select count(*)::int from time_off_balances()), 4, 'b vê b, c, d, e');
select login('c'); select eq((select count(*)::int from time_off_balances()), 2, 'c vê c, d');
select login('d'); select eq((select count(*)::int from time_off_balances()), 1, 'd vê só d');
select login('a'); select eq((select count(*)::int from time_off_balances()), 6, 'admin vê todos');

-- cálculo: noite em dia útil 0,75; manhã de feriado 1; sábado inteiro 2; sexta santa + fim de semana
select login('d');
select eq((time_off_preview(u('d'), 'extra', '2030-01-02', '2030-01-02', '{night}') ->> 'amount')::numeric, 0.75, 'noite');
select eq((time_off_preview(u('d'), 'extra', '2030-01-01', '2030-01-01', '{morning}') ->> 'amount')::numeric, 1.0, 'manhã de feriado');
select eq((time_off_preview(u('d'), 'extra', '2030-01-05', '2030-01-05', '{morning,afternoon}') ->> 'amount')::numeric, 2.0, 'sábado');
select eq((time_off_preview(u('d'), 'credit_vacation', '2030-04-15', '2030-04-21', '{}') ->> 'amount')::numeric, -4.0, 'semana com feriado');
select eq((time_off_preview(u('d'), 'clt_vacation', '2030-04-15', '2030-05-04', '{}') ->> 'amount')::numeric, 0::numeric, 'CLT não mexe');
select fails($$select time_off_preview(u('d'), 'extra', '2030-01-02', '2030-01-02', '{morning}')$$, 'só a noite');
select fails($$select time_off_preview(u('d'), 'day_off', '2030-01-05', '2030-01-06', '{morning}')$$, 'nenhum dia útil');
select fails($$select time_off_preview(u('b'), 'day_off', '2030-01-02', '2030-01-02', '{morning}')$$, 'acesso');

-- d pede; líder indireto (b) vê, mas não aprova; o direto (c) aprova
create temp table t (k text primary key, id uuid); grant all on t to authenticated;
insert into t values ('extra', time_off_submit(u('d'), 'extra', '2030-01-01', '2030-01-01', '{morning}', null, null, null, 'virada'));
select fails($$select time_off_submit(u('d'), 'extra', '2030-01-01', '2030-01-01', '{morning,night}', null, null, null, 'x')$$, 'Já existe');
select fails($$select time_off_submit(u('d'), 'extra', '2030-01-06', '2030-01-06', '{morning}')$$, 'motivo');
select fails($$select time_off_submit(u('d'), 'adjustment', '2030-01-01', '2030-01-01', '{}', 5, null, null, 'me dou')$$, 'Só o líder');
select fails($$select time_off_submit(u('e'), 'day_off', '2030-01-02', '2030-01-02', '{morning}')$$, 'Só o líder');
select fails($$select time_off_decide((select id from t where k='extra'), true)$$, 'Só o líder');
select fails($$insert into time_off_ledger (user_id, request_id, amount, effective_date) select u('d'), id, 9, '2020-01-01' from t$$, 'permission|row-level');
select fails($$update time_off_requests set status = 'approved'$$, 'permission|row-level');
select fails($$select time_off_post((select id from t where k='extra'))$$, 'permission');
select login('b'); select eq((select count(*)::int from time_off_requests), 1, 'indireto vê');
select fails($$select time_off_decide((select id from t where k='extra'), true)$$, 'Só o líder');
select login('e'); select eq((select count(*)::int from time_off_requests), 0, 'colega não vê');
select login('c');
select eq((select count(*)::int from notifications), 1, 'líder direto avisado');
select fails($$select time_off_decide((select id from t where k='extra'), false)$$, 'motivo da recusa');
select time_off_decide((select id from t where k='extra'), true);
select fails($$select time_off_decide((select id from t where k='extra'), true)$$, 'já foi decidido');
select eq((select planned from time_off_balances() where user_id = u('d')), 1.0, 'previsto');
select eq((select available from time_off_balances() where user_id = u('d')), 0::numeric, 'só entra na data');

-- ajuste do líder, folga, cancelamento
insert into t values ('aj', time_off_submit(u('d'), 'adjustment', '2029-12-01', '2029-12-01', '{}', 1.5, null, null, 'saldo inicial'));
select login('d');
insert into t values ('folga', time_off_submit(u('d'), 'day_off', '2030-01-04', '2030-01-04', '{morning}'));
select time_off_submit(u('d'), 'day_off', '2030-01-04', '2030-01-04', '{afternoon}');          -- outro período do mesmo dia pode
select fails($$select time_off_submit(u('d'), 'credit_vacation', '2030-01-03', '2030-01-09', '{}')$$, 'Já existe');
select fails($$select time_off_submit(u('d'), 'credit_vacation', '2030-02-04', '2030-02-15', '{}')$$, 'Saldo insuficiente');
select fails($$select time_off_submit(u('d'), 'day_off', '2030-01-07', '2030-01-07', '{night}')$$, 'manhã, de tarde');
select login('c'); select time_off_decide((select id from t where k='folga'), true);
select eq((select available from time_off_balances() where user_id = u('d')), 1.0, 'usa 0,5 e sobra 1');
select eq((select pending from time_off_balances() where user_id = u('d')), -0.5, 'em análise');

-- decisões de tarefas
select login('d');
insert into time_off_task_decisions (request_id, entry_id, entry_name, decision) select id, gen_random_uuid(), 'T', 'keep' from t where k='folga';
select login('e'); select eq((select count(*)::int from time_off_task_decisions), 0, 'colega não vê decisões');
select fails($$insert into time_off_task_decisions (request_id, entry_id, entry_name, decision) select id, gen_random_uuid(), 'T', 'keep' from t where k='folga'$$, 'row-level');
-- colega vê só a ausência
select eq((select count(*)::int from time_off_absences('2030-01-01', '2030-01-31')), 1, 'ausência visível');

select login('d'); select fails($$select time_off_cancel((select id from t where k='extra'))$$, 'só o líder direto');
select time_off_cancel((select id from t where k='folga'));
select eq((select available from time_off_balances()), 1.5, 'crédito volta');
select login('c'); select time_off_cancel((select id from t where k='extra'), 'não aconteceu');
select eq((select planned from time_off_balances() where user_id = u('d')), 0::numeric, 'estorno do previsto');

-- líder não aprova o próprio; sem líder vai para admins; admin aprova o próprio
insert into t values ('dolider', time_off_submit(u('c'), 'clt_vacation', '2030-03-04', '2030-03-15', '{}'));
select fails($$select time_off_decide((select id from t where k='dolider'), true)$$, 'Só o líder');
select login('f'); select time_off_submit(u('f'), 'clt_vacation', '2030-03-04', '2030-03-15', '{}');
select login('a'); select eq((select count(*)::int from notifications), 1, 'admin avisado (f não tem líder)');
insert into t values ('admin', time_off_submit(u('a'), 'day_off', '2030-03-04', '2030-03-04', '{morning,afternoon}'));
select eq((select status from time_off_requests where id = (select id from t where k='admin')), 'pending', 'pedido próprio fica pendente');
select time_off_decide((select id from t where k='admin'), true);
select eq((select available from time_off_balances() where user_id = u('a')), -1.0, 'admin negativo');

-- regras e feriados: só admin; mudar a regra não mexe no passado
update time_off_rules set weekday_mult = 1;
select login('b'); update time_off_rules set weekday_mult = 9; select eq((select weekday_mult from time_off_rules), 1.0, 'membro não muda regra');
select eq((time_off_preview(u('b'), 'extra', '2030-01-02', '2030-01-02', '{night}') ->> 'amount')::numeric, 0.5, 'regra nova');
update settings set value = '{"holidays":["2030-01-02"],"dateFormat":"X"}' where key = 'config';
select eq((select value -> 'holidays' from settings), '["2030-01-01","2030-04-19"]'::jsonb, 'feriados preservados');
select eq((select value ->> 'dateFormat' from settings), 'X', 'resto salvo');
select fails($$delete from settings$$, 'Apenas administradores');
select login('a'); insert into settings (key, value) values ('config', '{"holidays":["2030-01-02"]}') on conflict (key) do update set value = excluded.value;
select eq((select value -> 'holidays' from settings), '["2030-01-02"]'::jsonb, 'admin muda feriados');

-- 20261223: intervalo que passa por dia útil soma só o que conta; extra do próprio admin já nasce aprovado
update time_off_rules set weekday_mult = 1.5;
select eq((time_off_preview(u('a'), 'extra', '2030-05-03', '2030-05-05', '{morning,afternoon}') ->> 'amount')::numeric, 4.0, 'sexta a domingo, dia inteiro');
select eq((time_off_preview(u('a'), 'extra', '2030-05-03', '2030-05-05', '{morning,afternoon,night}') ->> 'amount')::numeric, 6.75, 'sexta a domingo, com noites');
select time_off_submit(u('a'), 'extra', '2030-05-03', '2030-05-05', '{morning,afternoon}', null, null, null, 'virada');
select eq((select status from time_off_requests where user_id = u('a') and kind = 'extra'), 'approved', 'extra do admin aprovado');

-- anônimo não entra
reset role; set role anon; select fails($$select time_off_balances()$$, 'permission'); select fails($$select * from time_off_absences('2030-01-01','2030-01-31')$$, 'permission');
reset role;
\echo TODOS OS TESTES PASSARAM
