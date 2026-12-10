-- Migration 0080: o pedido reservado espera a aprovação do job por até 24 horas; o executando continua
-- expirando com 30 minutos sem batimento, e o pendente com 24 horas sem admissão.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into app.tenant (id, razao_social) values
  ('0e000000-0000-4000-8000-0000000080a1', 'Construtora Madrugada'),
  ('0e000000-0000-4000-8000-0000000080a2', 'Construtora Esquecida'),
  ('0e000000-0000-4000-8000-0000000080a3', 'Construtora Parada');

-- Reservado há 8 horas (entrou de madrugada, aprovação de manhã), reservado há 25 horas e executando sem
-- batimento há 31 minutos.
insert into app.carga_pedido (tenant_id, origem, situacao, reservado_em, atualizado_em) values
  ('0e000000-0000-4000-8000-0000000080a1', 'agenda', 'reservado', now() - interval '8 hours', now() - interval '8 hours'),
  ('0e000000-0000-4000-8000-0000000080a2', 'agenda', 'reservado', now() - interval '25 hours', now() - interval '25 hours');
insert into app.carga_pedido (tenant_id, origem, situacao, reservado_em, iniciado_em, atualizado_em) values
  ('0e000000-0000-4000-8000-0000000080a3', 'agenda', 'executando', now() - interval '2 hours', now() - interval '2 hours',
   now() - interval '31 minutes');

select is(app.expirar_pedidos(30, 24), 2, 'expiram o reservado de 25 horas e o executando parado');
select is((select situacao from app.carga_pedido where tenant_id = '0e000000-0000-4000-8000-0000000080a1'), 'reservado',
  'reservado há 8 horas continua esperando a aprovação');
select is((select (situacao, erro_resumo) from app.carga_pedido where tenant_id = '0e000000-0000-4000-8000-0000000080a2'),
  ('expirado'::text, 'não aprovado em 24 horas'::text), 'reservado esquecido expira com o motivo');
select is((select (situacao, erro_resumo) from app.carga_pedido where tenant_id = '0e000000-0000-4000-8000-0000000080a3'),
  ('expirado'::text, 'sem batimento há mais de 30 minutos'::text), 'executando sem batimento segue expirando em 30 minutos');

-- Aprovado de manhã, o carregador inicia o pedido que esperou.
select lives_ok(format($$select app.iniciar_pedido(%s, 13)$$,
  (select id from app.carga_pedido where tenant_id = '0e000000-0000-4000-8000-0000000080a1')),
  'o carregador inicia o pedido aprovado horas depois da reserva');
select is((select situacao from app.carga_pedido where tenant_id = '0e000000-0000-4000-8000-0000000080a1'), 'executando',
  'o pedido passa a executando');
select is(app.expirar_pedidos(30, 24), 0, 'logo depois de iniciar não expira');

select ok(
  not has_function_privilege('authenticated', 'app.expirar_pedidos(integer, integer)', 'execute')
    and not has_function_privilege('anon', 'app.expirar_pedidos(integer, integer)', 'execute')
    and (select proconfig @> array['search_path=""'] from pg_proc
         where oid = 'app.expirar_pedidos(integer, integer)'::regprocedure),
  'só o dono do banco expira, com search_path vazio');

select * from finish();
rollback;
