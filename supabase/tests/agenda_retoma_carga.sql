-- Agenda que retoma a carga parcial (migration 0077): o tenant agendado com pendência ganha um pedido de agenda
-- por dia até o ciclo fechar, e o pedido que parou só na cota fecha como concluído com o resumo do que falta.
-- A agenda roda no instante fixo de 10/11/2026 22:30 em São Paulo, dentro da janela das 22h da 0085 e com o
-- vencimento da quinzena (dia 1 às 22h) antes do dia. Cada tenant já tem o pedido de agenda desse vencimento: só
-- a retomada diária cria pedido aqui. O instante fixo tira do teste a hora em que o CI roda.
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

insert into app.tenant (id, razao_social, conta_origem, status) values
  ('0e000000-0000-4000-8000-000000007701', 'Retomada pela carga_retomada', 'conta-r1', 'ativo'),
  ('0e000000-0000-4000-8000-000000007702', 'Retomada pela carga_pendencia', 'conta-r2', 'ativo'),
  ('0e000000-0000-4000-8000-000000007703', 'Agendado sem pendência', 'conta-r3', 'ativo'),
  ('0e000000-0000-4000-8000-000000007704', 'Manual com pendência', 'conta-r4', 'ativo'),
  ('0e000000-0000-4000-8000-000000007705', 'Agenda de hoje já criada', 'conta-r5', 'ativo');
insert into app.origem_configuracao (tenant_id, modo_carga, horario_carga) values
  ('0e000000-0000-4000-8000-000000007701', 'agendado', '22:00'),
  ('0e000000-0000-4000-8000-000000007702', 'agendado', '22:00'),
  ('0e000000-0000-4000-8000-000000007703', 'agendado', '22:00'),
  ('0e000000-0000-4000-8000-000000007704', 'manual', null),
  ('0e000000-0000-4000-8000-000000007705', 'agendado', '22:00');
insert into app.carga_pedido (tenant_id, origem, situacao, criado_em, terminado_em)
select t.id, 'agenda', 'concluido', app.vencimento_agenda('22:00', '2026-11-10 22:30-03'),
       app.vencimento_agenda('22:00', '2026-11-10 22:30-03')
from app.tenant t where t.id::text like '0e000000-0000-4000-8000-0000000077__';
insert into app.carga_pedido (tenant_id, origem, situacao, criado_em, terminado_em) values
  ('0e000000-0000-4000-8000-000000007705', 'agenda', 'concluido', '2026-11-10 22:10-03', '2026-11-10 22:20-03');

insert into app.carga_retomada (tenant_id, endpoint, iniciada_em, ultimo_id_origem) values
  ('0e000000-0000-4000-8000-000000007701', 'bills', current_date - 3, 1458);
insert into app.carga_pendencia (tenant_id, endpoint, lidos, total) values
  ('0e000000-0000-4000-8000-000000007702', 'receivable-bills/installments', 3, 8),
  ('0e000000-0000-4000-8000-000000007704', 'bills', 458, 4612),
  ('0e000000-0000-4000-8000-000000007705', 'bills', 458, 4612);

select is(app.vencimento_agenda('22:00', '2026-11-10 22:30-03'), '2026-11-01 22:00-03'::timestamptz,
  'o vencimento da quinzena fica antes do dia do teste, como ele supõe');
select is(app.criar_pedidos_agendados('2026-11-10 22:30-03'), 2,
  'só os agendados com retomada ou pendência e sem pedido de agenda hoje ganham pedido');
select is(
  (select array_agg(tenant_id::text order by tenant_id) from app.carga_pedido where situacao = 'pendente'
   and tenant_id::text like '0e000000-0000-4000-8000-0000000077__'),
  array['0e000000-0000-4000-8000-000000007701', '0e000000-0000-4000-8000-000000007702'],
  'sem pendência, no modo manual ou com a agenda de hoje feita, o tenant fica sem pedido novo');
select is(app.criar_pedidos_agendados('2026-11-10 22:45-03'), 0, 'com o pedido aberto a passagem seguinte não cria outro');

update app.carga_pedido set situacao = 'reservado', reservado_em = now()
  where situacao = 'pendente' and tenant_id::text like '0e000000-0000-4000-8000-0000000077__';
select lives_ok($$select app.iniciar_pedido(id, 10) from app.carga_pedido
  where situacao = 'reservado' and tenant_id::text like '0e000000-0000-4000-8000-0000000077__'$$,
  'os dois pedidos começam');
select is(
  app.concluir_pedido_parcial(
    (select id from app.carga_pedido where situacao = 'executando' and tenant_id = '0e000000-0000-4000-8000-000000007701'),
    'carga parcial pela cota diária; bills: faltam 4154 de 4612; continua no pedido de amanhã'),
  true, 'o pedido em execução que parou na cota fecha pelo parcial');
select is(
  (select situacao || '|' || (terminado_em is not null)::text || '|' || erro_resumo from app.carga_pedido
   where tenant_id = '0e000000-0000-4000-8000-000000007701' and origem = 'agenda' order by id desc limit 1),
  'concluido|true|carga parcial pela cota diária; bills: faltam 4154 de 4612; continua no pedido de amanhã',
  'fica concluído, com fim e o resumo do que falta, e não falha');
select is(
  app.concluir_pedido_parcial(
    (select id from app.carga_pedido where tenant_id = '0e000000-0000-4000-8000-000000007701' order by id desc limit 1),
    'de novo'),
  false, 'pedido já fechado não é reaberto pelo parcial');
select is(app.concluir_pedido_parcial(
    (select id from app.carga_pedido where situacao = 'executando' and tenant_id = '0e000000-0000-4000-8000-000000007702'),
    repeat('x', 300)), true, 'resumo longo é cortado em vez de violar o check');
select is((select length(erro_resumo) from app.carga_pedido where tenant_id = '0e000000-0000-4000-8000-000000007702'
  order by id desc limit 1), 200, 'o resumo fica com 200 caracteres');

select is(app.criar_pedidos_agendados('2026-11-10 23:59-03'), 0, 'no mesmo dia, mesmo fechado o pedido, não sai outro');

-- Dia seguinte. O tenant 7702 fechou o ciclo e ficou sem pendência. Antes das 22h a janela está fechada.
delete from app.carga_pendencia where tenant_id = '0e000000-0000-4000-8000-000000007702';
select is(app.criar_pedidos_agendados('2026-11-11 04:00-03'), 0, 'às 4h do dia seguinte a retomada não cria pedido');
select is(app.criar_pedidos_agendados('2026-11-11 22:05-03'), 2,
  'às 22h do dia seguinte o ciclo aberto de 7701 e a pendência de 7705 ganham pedido');
select is(
  (select array_agg(tenant_id::text order by tenant_id) from app.carga_pedido where situacao = 'pendente'
   and tenant_id::text like '0e000000-0000-4000-8000-0000000077__'),
  array['0e000000-0000-4000-8000-000000007701', '0e000000-0000-4000-8000-000000007705'],
  'quem fechou o ciclo volta a esperar a quinzena');

select ok(
  not has_function_privilege('authenticated', 'app.concluir_pedido_parcial(bigint, text)', 'execute')
  and not has_function_privilege('anon', 'app.concluir_pedido_parcial(bigint, text)', 'execute')
  and (select p.prosecdef and p.proconfig @> array['search_path=""']
       from pg_proc p where p.oid = 'app.concluir_pedido_parcial(bigint, text)'::regprocedure),
  'o parcial é security definer com search_path vazio e só o dono do banco chama');

select * from finish();
rollback;
