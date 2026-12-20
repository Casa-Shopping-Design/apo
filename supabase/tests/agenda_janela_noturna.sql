-- Janela noturna da carga agendada (migration 0085): a agenda só cria pedido das 22h à meia-noite de São Paulo, a
-- reserva só admite pedido de agenda dentro da janela, o pedido do botão entra a qualquer hora e o pedido de agenda
-- que expirou sem ser reservado não conta como a agenda da quinzena. A agenda roda em instantes fixos de novembro
-- de 2026; a reserva usa o relógio real, com horários que deixam a janela aberta ou fechada em qualquer hora.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

-- A janela pelo instante, com o fuso de São Paulo (UTC-3, sem horário de verão).
select is(app.janela_agenda_aberta('22:00', '2026-11-10 21:59:59-03'), false, 'às 21:59:59 a janela está fechada');
select is(app.janela_agenda_aberta('22:00', '2026-11-10 22:00:00-03'), true, 'às 22:00:00 a janela abre');
select is(app.janela_agenda_aberta('22:00', '2026-11-10 23:59:59-03'), true, 'às 23:59:59 a janela segue aberta');
select is(app.janela_agenda_aberta('22:00', '2026-11-11 00:00:00-03'), false, 'na meia-noite a janela fecha');
select is(app.janela_agenda_aberta('22:00', '2026-11-11 01:30:00+00'), true,
  '01:30 UTC do dia 11 é 22:30 do dia 10 em São Paulo, dentro da janela');
select ok(not coalesce(app.janela_agenda_aberta(null, '2026-11-10 22:30-03'), false), 'sem horário a janela não abre');
-- 24:00 fica depois de qualquer hora local, que vai até 23:59:59.999999; 00:00 fica antes ou igual a qualquer uma.
select ok(not app.janela_agenda_aberta('24:00', now()) and app.janela_agenda_aberta('00:00', now()),
  'com 24:00 a janela está fechada e com 00:00 aberta na hora em que o teste roda');

insert into app.tenant (id, razao_social, conta_origem, status) values
  ('0e000000-0000-4000-8000-0000000085a1', 'Agendado sem pedido de agenda', 'conta-j1', 'ativo'),
  ('0e000000-0000-4000-8000-0000000085a2', 'Agendado com pendência', 'conta-j2', 'ativo'),
  ('0e000000-0000-4000-8000-0000000085a3', 'Agenda expirada sem reserva', 'conta-j3', 'ativo'),
  ('0e000000-0000-4000-8000-0000000085a4', 'Agenda expirada depois da reserva', 'conta-j4', 'ativo'),
  ('0e000000-0000-4000-8000-0000000085a5', 'Configuração sem horário', 'conta-j5', 'ativo');
insert into app.origem_configuracao (tenant_id, modo_carga, horario_carga) values
  ('0e000000-0000-4000-8000-0000000085a1', 'agendado', '22:00'),
  ('0e000000-0000-4000-8000-0000000085a2', 'agendado', '22:00'),
  ('0e000000-0000-4000-8000-0000000085a3', 'agendado', '22:00'),
  ('0e000000-0000-4000-8000-0000000085a4', 'agendado', '22:00');
insert into app.origem_configuracao (tenant_id) values ('0e000000-0000-4000-8000-0000000085a5');
select is((select horario_carga from app.origem_configuracao where tenant_id = '0e000000-0000-4000-8000-0000000085a5'),
  '22:00'::time, 'configuração nova nasce com a janela das 22h');

select ok(
  not has_function_privilege('public', 'app.janela_agenda_aberta(time, timestamptz)', 'execute')
  and not has_function_privilege('anon', 'app.janela_agenda_aberta(time, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'app.janela_agenda_aberta(time, timestamptz)', 'execute'),
  'a janela é interna do controlador');
select ok(
  not has_function_privilege('public', 'app.criar_pedidos_agendados(timestamptz)', 'execute')
  and not has_function_privilege('anon', 'app.criar_pedidos_agendados(timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'app.criar_pedidos_agendados(timestamptz)', 'execute')
  and (select p.prosecdef and p.proconfig @> array['search_path=""']
       from pg_proc p where p.oid = 'app.criar_pedidos_agendados(timestamptz)'::regprocedure),
  'a agenda com o instante é security definer com search_path vazio e só o dono do banco chama');

-- 85a2 já teve a agenda do dia 1 e tem pendência: só a retomada diária o pega. 85a3 teve a agenda do dia 1
-- criada às 23:50, nunca admitida e expirada. 85a4 teve a agenda do dia 1 reservada e expirada na aprovação.
insert into app.carga_pedido (tenant_id, origem, situacao, criado_em, reservado_em, terminado_em) values
  ('0e000000-0000-4000-8000-0000000085a2', 'agenda', 'concluido', '2026-11-01 22:00-03', '2026-11-01 22:00-03', '2026-11-01 22:40-03'),
  ('0e000000-0000-4000-8000-0000000085a3', 'agenda', 'expirado', '2026-11-01 23:50-03', null, '2026-11-02 23:50-03'),
  ('0e000000-0000-4000-8000-0000000085a4', 'agenda', 'expirado', '2026-11-01 22:10-03', '2026-11-01 22:10-03', '2026-11-02 22:10-03');
insert into app.carga_pendencia (tenant_id, endpoint, lidos, total) values
  ('0e000000-0000-4000-8000-0000000085a2', 'bills', 458, 4612);

select is(app.criar_pedidos_agendados('2026-11-10 21:59:59-03'), 0, 'antes das 22h a agenda não cria pedido');
select is(app.criar_pedidos_agendados('2026-11-11 00:30-03'), 0, 'depois da meia-noite a agenda não cria pedido');
select is(app.criar_pedidos_agendados('2026-11-11 04:00-03'), 0, 'às 4h, no começo do expediente, a agenda não cria pedido');
select is(app.criar_pedidos_agendados('2026-11-10 22:00-03'), 3, 'às 22h a agenda cria os pedidos devidos');
select is(
  (select array_agg(tenant_id::text order by tenant_id) from app.carga_pedido
   where situacao = 'pendente' and origem = 'agenda' and tenant_id::text like '0e000000-0000-4000-8000-0000000085__'),
  array['0e000000-0000-4000-8000-0000000085a1', '0e000000-0000-4000-8000-0000000085a2',
        '0e000000-0000-4000-8000-0000000085a3'],
  'entram o vencido, a retomada e a agenda expirada sem reserva; a expirada depois da reserva conta como feita');
select is(app.criar_pedidos_agendados('2026-11-10 23:30-03'), 0, 'na mesma noite a passagem seguinte não cria outro');

-- Reserva pelo relógio real: 85a1 com a janela fechada, 85a2 com ela aberta, 85a4 com pedido do botão e a janela
-- fechada. O pedido de 85a3 sai da fila para não entrar na conta.
update app.origem_configuracao set horario_carga = '24:00'
  where tenant_id in ('0e000000-0000-4000-8000-0000000085a1', '0e000000-0000-4000-8000-0000000085a4');
update app.origem_configuracao set horario_carga = '00:00' where tenant_id = '0e000000-0000-4000-8000-0000000085a2';
update app.carga_pedido set situacao = 'cancelado', terminado_em = now()
  where tenant_id = '0e000000-0000-4000-8000-0000000085a3' and situacao = 'pendente';
insert into app.carga_pedido (tenant_id, origem) values ('0e000000-0000-4000-8000-0000000085a4', 'botao');
select is(
  (select array_agg(r.tenant_id::text order by r.tenant_id) from app.reservar_pedidos(10) r
   where r.tenant_id::text like '0e000000-0000-4000-8000-0000000085__'),
  array['0e000000-0000-4000-8000-0000000085a2', '0e000000-0000-4000-8000-0000000085a4'],
  'a reserva admite a agenda dentro da janela e o botão fora dela');
select is((select situacao from app.carga_pedido
  where tenant_id = '0e000000-0000-4000-8000-0000000085a1' and origem = 'agenda' order by id desc limit 1),
  'pendente', 'o pedido de agenda fora da janela continua pendente');

select * from finish();
rollback;
