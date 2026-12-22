-- Rode depois de time_off_bootstrap.sql e das migrações 20261222 a 20261226.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create function u(x text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000000000' || x)::uuid $$;
insert into profiles (id, name, role) select u(x), x, case x when 'a' then 'admin' else 'member' end from unnest(array['a','b','c','d']) x;
update profiles set leader_id = u('b') where id = u('c');
insert into settings values ('config', '{"holidays":[],"holidayNames":{},"workdays":"mon-fri"}');
create function login(x text) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub', u(x)::text, false); end $$;
create function eq(got anyelement, want anyelement, what text) returns void language plpgsql as $$
  begin if got is distinct from want then raise exception 'FALHOU %: veio %, esperado %', what, got, want; end if; end $$;
create function fails(q text, pat text) returns void language plpgsql as $$
  begin
    begin execute q; exception when others then
      if sqlerrm !~* pat then raise exception 'FALHOU [%]: erro inesperado: %', q, sqlerrm; end if; return; end;
    raise exception 'FALHOU: deveria dar erro: %', q;
  end $$;
create table ids (k text primary key, v uuid); grant all on ids to authenticated;
create function id(x text) returns uuid language sql stable as $$ select v from ids where k = x $$;
create function saldo(x text) returns numeric language sql stable as $$ select available from time_off_balances() where user_id = u(x) $$;
create function analise(x text) returns numeric language sql stable as $$ select pending from time_off_balances() where user_id = u(x) $$;
create function situacao(x text) returns text language sql stable as $$ select status from time_off_requests where id = id(x) $$;
grant execute on all functions in schema public to authenticated;
revoke execute on function time_off_swap(uuid, uuid), time_off_post(uuid) from authenticated, public;

set role authenticated;
select login('a');
select time_off_submit(u('c'), 'adjustment', '2029-01-01', '2029-01-01', '{}', 20, null, null, 'Saldo');
select time_off_submit(u('a'), 'adjustment', '2029-01-01', '2029-01-01', '{}', 20, null, null, 'Saldo');

-- em análise: muda no lugar
select login('c'); insert into ids values ('p', time_off_submit(u('c'), 'day_off', '2030-03-04', '2030-03-04', '{morning,afternoon}'));
select eq(time_off_edit(id('p'), 'day_off', '2030-03-04', '2030-03-05', '{morning,afternoon}'), id('p'), 'mesmo id');
select eq(analise('c'), -2.00, 'em análise -2'); select eq(situacao('p'), 'pending', 'segue em análise');
select fails($$select time_off_edit(id('p'), 'day_off', '2030-03-04', '2030-03-05', '{morning,afternoon}')$$, 'Nada mudou');
select fails($$select time_off_edit(id('p'), 'extra', '2030-03-04', '2030-03-05', '{night}', null, null, null, 'x')$$, 'tipo não pode');
select login('d'); select fails($$select time_off_edit(id('p'), 'day_off', '2030-03-06', '2030-03-06', '{morning}')$$, 'não pode editar');
select login('b'); select time_off_decide(id('p'), true); select eq(saldo('c'), 18.00, 'aprovado');

-- a própria pessoa muda o aprovado: o antigo vale até a aprovação
select login('c'); insert into ids values ('e1', time_off_edit(id('p'), 'credit_vacation', '2030-03-04', '2030-03-08', null));
select eq(situacao('p'), 'approved', 'antigo vale'); select eq(situacao('e1'), 'pending', 'alteração em análise');
select eq(saldo('c'), 18.00, 'saldo não muda'); select eq(analise('c'), -3.00, 'só a diferença');
select fails($$select time_off_decide(id('e1'), true)$$, 'líder direto');
-- recusada: nada muda
select login('b'); select time_off_decide(id('e1'), false, 'não dá'); select eq(situacao('p'), 'approved', 'recusa mantém'); select eq(saldo('c'), 18.00, 'recusa: saldo');
-- segunda alteração substitui a primeira; aprovada troca os valores
select login('c'); insert into ids values ('e2', time_off_edit(id('p'), 'credit_vacation', '2030-03-04', '2030-03-08', null));
insert into ids values ('e3', time_off_edit(id('p'), 'day_off', '2030-03-04', '2030-03-04', '{morning}'));
select eq(situacao('e2'), 'cancelled', 'só uma alteração em análise');
select login('b'); select time_off_decide(id('e3'), true);
select eq(situacao('p'), 'cancelled', 'antigo encerrado'); select eq(saldo('c'), 19.50, 'troca de valores');
select eq((select sum(amount) from time_off_ledger where user_id = u('c')), 19.50, 'extrato fecha');
select eq((select count(*)::int from time_off_absences('2030-03-01', '2030-03-31')), 1, 'uma ausência só');

-- líder muda direto; alteração pendente da pessoa cai
select login('c'); insert into ids values ('e4', time_off_edit(id('e3'), 'day_off', '2030-03-05', '2030-03-05', '{morning}'));
select login('b'); insert into ids values ('l1', time_off_edit(id('e3'), 'day_off', '2030-03-06', '2030-03-07', '{morning,afternoon}'));
select eq(situacao('l1'), 'approved', 'líder: vale na hora'); select eq(situacao('e4'), 'cancelled', 'pendente cai'); select eq(saldo('c'), 18.00, 'líder: saldo');
-- cancelar o original encerra a alteração
select login('c'); insert into ids values ('e5', time_off_edit(id('l1'), 'day_off', '2030-03-07', '2030-03-07', '{morning}'));
select time_off_cancel(id('l1')); select eq(situacao('e5'), 'cancelled', 'cancelou o original'); select eq(saldo('c'), 20.00, 'tudo de volta');

-- admin muda a própria folga: continua aprovada; feriado novo é recalculado com as mesmas datas
select login('a'); insert into ids values ('a1', time_off_submit(u('a'), 'credit_vacation', '2030-04-01', '2030-04-12', null));
select time_off_decide(id('a1'), true); select eq(saldo('a'), 10.00, 'admin: 10 dias');
update settings set value = jsonb_set(value, '{holidays}', '["2030-04-02"]');
insert into ids values ('a2', time_off_edit(id('a1'), 'credit_vacation', '2030-04-01', '2030-04-12', null));
select eq(situacao('a2'), 'approved', 'admin: vale na hora'); select eq(saldo('a'), 11.00, 'feriado novo sai do desconto');
-- limite negativo conta com o que volta: 20 + 4 de limite = 24 dias úteis, embora só haja 11 livres
insert into ids values ('a3', time_off_edit(id('a2'), 'credit_vacation', '2030-04-01', '2030-05-03', null));
select eq(saldo('a'), -4.00, 'usa o que volta');
select fails($$select time_off_edit(id('a3'), 'credit_vacation', '2030-04-01', '2030-05-10', null)$$, 'Saldo insuficiente');
-- sobreposição com outro pedido
select time_off_submit(u('c'), 'day_off', '2030-06-03', '2030-06-03', '{morning}');
insert into ids values ('s', time_off_submit(u('c'), 'day_off', '2030-06-04', '2030-06-04', '{morning}'));
select fails($$select time_off_edit(id('s'), 'day_off', '2030-06-03', '2030-06-03', '{morning}')$$, 'Já existe um pedido');
-- extra e ajuste
insert into ids values ('x', time_off_submit(u('c'), 'extra', '2030-06-08', '2030-06-08', '{morning}', null, null, null, 'virada'));
insert into ids values ('x2', time_off_edit(id('x'), 'extra', '2030-06-08', '2030-06-08', '{morning,afternoon}', null, null, null, 'virada')); select eq((select amount from time_off_requests where id = id('x2')), 2.00, 'extra editado');
insert into ids values ('j', time_off_submit(u('c'), 'adjustment', '2029-01-01', '2029-01-01', '{}', 1, null, null, 'Prêmio'));
select login('c'); select fails($$select time_off_edit(id('j'), 'adjustment', '2029-01-01', '2029-01-01', '{}', 9, null, null, 'Prêmio')$$, 'Só o líder');
select login('b'); insert into ids values ('j2', time_off_edit(id('j'), 'adjustment', '2029-01-01', '2029-01-01', '{}', 2, null, null, 'Prêmio')); select eq((select amount from time_off_requests where id = id('j2')), 2.00, 'ajuste editado');
select fails($$select time_off_swap(id('j'), id('x'))$$, 'permission denied');
reset role;
-- Ploomes não se edita aqui
insert into time_off_requests (user_id, kind, start_date, end_date, periods, status, source, external_id) values (u('c'), 'clt_vacation', '2030-09-02', '2030-09-06', '{morning,afternoon}', 'approved', 'ploomes', 7);
insert into ids select 'pl', id from time_off_requests where external_id = 7;
set role authenticated; select login('a'); select fails($$select time_off_edit(id('pl'), 'day_off', '2030-09-02', '2030-09-03', '{morning}')$$, 'Ploomes');
\echo TODOS OS TESTES DE EDIÇÃO PASSARAM
