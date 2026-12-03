-- Base de teste ao lado de um cliente real no mesmo banco (0069): a finalidade não muda, o tenant de teste não
-- recebe configuração de carga pela API, a fila nunca reserva pedido dele, a saúde da carga não o enxerga, e
-- nenhum usuário de um lado lê linha do outro. Cria os próprios dados para não depender do seed.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

insert into app.tenant (id, razao_social, conta_origem) values
  ('0f000000-0000-4000-8000-00000000000c', 'Cliente Real', 'finalidade-cliente');
insert into app.tenant (id, razao_social, conta_origem, finalidade) values
  ('0f000000-0000-4000-8000-00000000000e', 'Base de Teste', 'finalidade-teste', 'teste');

insert into app.centro_custo (id, tenant_id, id_origem, nome) values
  ('0f000000-0000-4000-8000-0000000000c1', '0f000000-0000-4000-8000-00000000000c', 101, 'Obra do cliente'),
  ('0f000000-0000-4000-8000-0000000000e1', '0f000000-0000-4000-8000-00000000000e', 101, 'Obra de teste');

insert into auth.users (id, email) values
  ('0f000000-0000-4000-8000-000000000dc1', 'diretor.cliente.finalidade@teste.invalid'),
  ('0f000000-0000-4000-8000-000000000de1', 'diretor.teste.finalidade@teste.invalid'),
  ('0f000000-0000-4000-8000-000000000ae1', 'socio.teste.finalidade@teste.invalid');

insert into app.usuario_tenant (user_id, tenant_id, perfil) values
  ('0f000000-0000-4000-8000-000000000dc1', '0f000000-0000-4000-8000-00000000000c', 'diretor'),
  ('0f000000-0000-4000-8000-000000000de1', '0f000000-0000-4000-8000-00000000000e', 'diretor'),
  ('0f000000-0000-4000-8000-000000000ae1', '0f000000-0000-4000-8000-00000000000e', 'leitura');
insert into app.usuario_centro_custo (user_id, tenant_id, centro_custo_id) values
  ('0f000000-0000-4000-8000-000000000ae1', '0f000000-0000-4000-8000-00000000000e', '0f000000-0000-4000-8000-0000000000e1');

insert into staging.parcela_receber (tenant_id, centro_custo_id, id_origem, contrato_id_origem, vencimento, valor_original) values
  ('0f000000-0000-4000-8000-00000000000c', '0f000000-0000-4000-8000-0000000000c1', 1, 1, '2026-01-10', 1000),
  ('0f000000-0000-4000-8000-00000000000e', '0f000000-0000-4000-8000-0000000000e1', 1, 1, '2026-01-10', 2000);

insert into app.carga_execucao (tenant_id, endpoint, situacao, iniciado_em, terminado_em) values
  ('0f000000-0000-4000-8000-00000000000c', 'staging', 'ok', now() - interval '1 hour', now() - interval '1 hour'),
  ('0f000000-0000-4000-8000-00000000000e', 'staging', 'ok', now() - interval '1 hour', now() - interval '1 hour');

-- Regras da finalidade
select is((select finalidade from app.tenant where id = '0f000000-0000-4000-8000-00000000000c'), 'cliente',
  'tenant cadastrado sem finalidade nasce como cliente');
select throws_ok(
  $$insert into app.tenant (razao_social, finalidade) values ('Outra', 'homologacao')$$,
  '23514', null, 'finalidade fora da lista é recusada');
select throws_ok(
  $$update app.tenant set finalidade = 'teste' where id = '0f000000-0000-4000-8000-00000000000c'$$,
  '23514', null, 'cliente não vira teste');
select throws_ok(
  $$update app.tenant set finalidade = 'cliente' where id = '0f000000-0000-4000-8000-00000000000e'$$,
  '23514', null, 'teste não vira cliente');
select lives_ok(
  $$update app.tenant set razao_social = 'Base de Teste APO' where id = '0f000000-0000-4000-8000-00000000000e'$$,
  'o resto do tenant de teste continua editável');

-- Carga pela API
select throws_ok(
  $$insert into app.origem_configuracao (tenant_id) values ('0f000000-0000-4000-8000-00000000000e')$$,
  '23514', null, 'tenant de teste não recebe configuração de carga pela API');
select lives_ok(
  $$insert into app.origem_configuracao (tenant_id, modo_carga) values ('0f000000-0000-4000-8000-00000000000c', 'manual')$$,
  'cliente recebe a configuração normalmente');
select throws_ok(
  $$update app.origem_configuracao set tenant_id = '0f000000-0000-4000-8000-00000000000e'
    where tenant_id = '0f000000-0000-4000-8000-00000000000c'$$,
  '23514', null, 'configuração de cliente não passa para o tenant de teste');

-- Pedido gravado à mão como dono do banco: a fila reserva o do cliente e deixa o do teste de fora.
insert into app.carga_pedido (tenant_id, origem) values
  ('0f000000-0000-4000-8000-00000000000c', 'botao'),
  ('0f000000-0000-4000-8000-00000000000e', 'botao');
select results_eq(
  $$select tenant_id from app.reservar_pedidos(10)
    where tenant_id in ('0f000000-0000-4000-8000-00000000000c', '0f000000-0000-4000-8000-00000000000e')$$,
  $$values ('0f000000-0000-4000-8000-00000000000c'::uuid)$$,
  'o controlador nunca reserva pedido do tenant de teste');
delete from app.carga_pedido where tenant_id in ('0f000000-0000-4000-8000-00000000000c', '0f000000-0000-4000-8000-00000000000e');

-- Saúde da carga: o tenant de teste com carga velha ou com falha não muda o que o monitor recebe.
create temp table saude_antes as select * from public.ultima_carga();
insert into app.carga_execucao (tenant_id, endpoint, situacao, iniciado_em, terminado_em) values
  ('0f000000-0000-4000-8000-00000000000e', 'staging', 'falha', now(), now());
update app.carga_execucao set terminado_em = now() - interval '90 days'
where tenant_id = '0f000000-0000-4000-8000-00000000000e' and situacao = 'ok';
select results_eq('select * from public.ultima_carga()', 'select * from saude_antes',
  'carga velha ou com falha da base de teste fica fora da saúde');

-- Diretor da base de teste
select set_config('request.jwt.claims', '{"sub": "0f000000-0000-4000-8000-000000000de1", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;

select results_eq('select id from app.tenant', $$values ('0f000000-0000-4000-8000-00000000000e'::uuid)$$,
  'diretor de teste vê só o tenant de teste');
select results_eq('select id from app.centro_custo', $$values ('0f000000-0000-4000-8000-0000000000e1'::uuid)$$,
  'diretor de teste vê só a obra de teste');
select results_eq('select valor_original from staging.parcela_receber', $$values (2000::numeric)$$,
  'diretor de teste não lê parcela do cliente');
select is((select count(*) from marts.posicao_financeira_obra where centro_custo_id = '0f000000-0000-4000-8000-0000000000c1'),
  0::bigint, 'marts não mostram a obra do cliente ao diretor de teste');
select is((select count(*) from app.carga_execucao where tenant_id = '0f000000-0000-4000-8000-00000000000c'),
  0::bigint, 'diretor de teste não vê a carga do cliente');
select throws_ok(
  $$select app.pedir_carga('0f000000-0000-4000-8000-00000000000e')$$,
  'PT403', null, 'botão de carga recusa o tenant de teste');
select throws_ok(
  $$select app.escolher_tenant('0f000000-0000-4000-8000-00000000000c')$$,
  'PT403', null, 'diretor de teste não escolhe o cliente como ativo');

-- Sócio (leitura) da base de teste
reset role;
select set_config('request.jwt.claims', '{"sub": "0f000000-0000-4000-8000-000000000ae1", "role": "authenticated"}', true);
set local role authenticated;
select results_eq('select valor_original from staging.parcela_receber', $$values (2000::numeric)$$,
  'sócio de teste lê só a obra vinculada');

-- Diretor do cliente
reset role;
select set_config('request.jwt.claims', '{"sub": "0f000000-0000-4000-8000-000000000dc1", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select results_eq('select valor_original from staging.parcela_receber', $$values (1000::numeric)$$,
  'diretor do cliente não lê parcela da base de teste');
select is((select count(*) from app.tenant where finalidade = 'teste'), 0::bigint,
  'diretor do cliente não enxerga que a base de teste existe');

select * from finish();
rollback;
