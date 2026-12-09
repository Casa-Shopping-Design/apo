-- Migration 0073 com casos conhecidos: a carga que parou na cota aparece como incompleta para o usuário do
-- tenant, com títulos lidos e total, sem abrir as tabelas da carga; o pago da folha sai do fluxo de caixa e bate
-- em centavos com a visão geral mesmo com rateio em terços; o rodapé conta o título rateado uma vez e traz o que
-- está fora das obras; a pendência some com o tenant. Cria os próprios dados.
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

insert into app.tenant (id, razao_social) values
  ('0e000000-0000-4000-8000-0000000073a1', 'Construtora Cota'),
  ('0e000000-0000-4000-8000-0000000073a2', 'Construtora Cota vizinha'),
  ('0e000000-0000-4000-8000-0000000073a3', 'Construtora Retomada');

insert into app.centro_custo (id, tenant_id, id_origem, nome) values
  ('0c000000-0000-4000-8000-0000000073a1', '0e000000-0000-4000-8000-0000000073a1', 731, 'Obra Norte'),
  ('0c000000-0000-4000-8000-0000000073a2', '0e000000-0000-4000-8000-0000000073a1', 732, 'Obra Sul'),
  ('0c000000-0000-4000-8000-0000000073a3', '0e000000-0000-4000-8000-0000000073a1', 733, 'Obra Centro');

insert into auth.users (id, email) values
  ('0a000000-0000-4000-8000-0000000073d1', 'diretor.cota@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000073f1', 'financeiro.cota@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000073c1', 'gerente.cota@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000073d2', 'diretor.vizinha@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000073d3', 'diretor.retomada@teste.invalid');

insert into app.usuario_tenant (user_id, tenant_id, perfil) values
  ('0a000000-0000-4000-8000-0000000073d1', '0e000000-0000-4000-8000-0000000073a1', 'diretor'),
  ('0a000000-0000-4000-8000-0000000073f1', '0e000000-0000-4000-8000-0000000073a1', 'financeiro'),
  ('0a000000-0000-4000-8000-0000000073c1', '0e000000-0000-4000-8000-0000000073a1', 'gerente_obra'),
  ('0a000000-0000-4000-8000-0000000073d2', '0e000000-0000-4000-8000-0000000073a2', 'diretor'),
  ('0a000000-0000-4000-8000-0000000073d3', '0e000000-0000-4000-8000-0000000073a3', 'diretor');

insert into app.usuario_centro_custo (user_id, tenant_id, centro_custo_id) values
  ('0a000000-0000-4000-8000-0000000073c1', '0e000000-0000-4000-8000-0000000073a1', '0c000000-0000-4000-8000-0000000073a1');

-- Os três tenants têm staging recarregado. O primeiro parou na cota nos títulos (458 de 4612) e sem começar o
-- balancete; o terceiro só tem ponto de retomada; o vizinho terminou.
insert into app.carga_execucao (tenant_id, endpoint, terminado_em, situacao) values
  ('0e000000-0000-4000-8000-0000000073a1', 'staging', '2026-12-01 05:00+00', 'ok'),
  ('0e000000-0000-4000-8000-0000000073a2', 'staging', '2026-12-01 05:00+00', 'ok'),
  ('0e000000-0000-4000-8000-0000000073a3', 'staging', '2026-12-01 05:00+00', 'ok');
insert into app.carga_pendencia (tenant_id, endpoint, lidos, total) values
  ('0e000000-0000-4000-8000-0000000073a1', 'bills', 458, 4612),
  ('0e000000-0000-4000-8000-0000000073a1', 'accounting-balance', null, null);
insert into app.carga_retomada (tenant_id, endpoint, iniciada_em, ultimo_id_origem) values
  ('0e000000-0000-4000-8000-0000000073a3', 'bills', '2026-12-01', 1044);

-- 1 rateado em terços entre as três obras, pago em dois meses; 2 só da Norte; 3 e 4 sem rateio, um quitado.
insert into staging.titulo_pagar (tenant_id, centro_custo_id, id_origem, credor, vencimento, valor_original, saldo) values
  ('0e000000-0000-4000-8000-0000000073a1', null, 1, 'Fornecedor Terços', '2999-01-10', 600, 300),
  ('0e000000-0000-4000-8000-0000000073a1', '0c000000-0000-4000-8000-0000000073a1', 2, 'Fornecedor Norte', '2999-01-10', 50, 50),
  ('0e000000-0000-4000-8000-0000000073a1', null, 3, 'Escritório', '2020-03-10', 800, 800),
  ('0e000000-0000-4000-8000-0000000073a1', null, 4, 'Contador', '2020-03-10', 90, 0);

insert into staging.rateio_titulo (tenant_id, titulo_id_origem, centro_custo_id, valor, fracao) values
  ('0e000000-0000-4000-8000-0000000073a1', 1, '0c000000-0000-4000-8000-0000000073a1', 200, 1 / 3::numeric),
  ('0e000000-0000-4000-8000-0000000073a1', 1, '0c000000-0000-4000-8000-0000000073a2', 200, 1 / 3::numeric),
  ('0e000000-0000-4000-8000-0000000073a1', 1, '0c000000-0000-4000-8000-0000000073a3', 200, 1 / 3::numeric),
  ('0e000000-0000-4000-8000-0000000073a1', 2, '0c000000-0000-4000-8000-0000000073a1', 50, 1);

insert into staging.pagamento (tenant_id, centro_custo_id, titulo_id_origem, sequencia, data_pagamento, valor) values
  ('0e000000-0000-4000-8000-0000000073a1', null, 1, 1, '2026-10-10', 100),
  ('0e000000-0000-4000-8000-0000000073a1', null, 1, 2, '2026-11-10', 100);

-- Tabela e função da pendência
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'app.carga_pendencia'::regclass),
  'carga_pendencia tem RLS ligado e forçado');
select is((select count(*) from pg_policies where schemaname = 'app' and tablename = 'carga_pendencia'), 0::bigint,
  'carga_pendencia sem política: só o dono do banco lê e grava');
select ok(
  not has_table_privilege('anon', 'app.carga_pendencia', 'select')
    and not has_table_privilege('authenticated', 'app.carga_pendencia', 'select')
    and not has_table_privilege('authenticated', 'app.carga_pendencia', 'insert'),
  'anon e authenticated sem grant em carga_pendencia');
select ok(
  not has_function_privilege('anon', 'app.carga_pendente(uuid)', 'execute')
    and not has_function_privilege('anon', 'app.titulos_sem_obra()', 'execute'),
  'anônimo não executa as funções da 0073');
select ok(
  (select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
   where oid in ('app.carga_pendente(uuid)'::regprocedure, 'app.titulos_sem_obra()'::regprocedure)),
  'as duas funções donas fixam search_path vazio');
select is(
  (select array_agg(reloptions[1] order by relname) from pg_class
   where oid in ('marts.ultima_carga'::regclass, 'marts.conferencia_financeiro_total'::regclass)),
  array['security_invoker=true', 'security_invoker=true'],
  'ultima_carga e o rodapé leem com o RLS de quem consulta');

-- Diretor do tenant que parou na cota
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000073d1", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;

select results_eq(
  'select tenant_id, incompleta, titulos_lidos, titulos_total from marts.ultima_carga',
  $$values ('0e000000-0000-4000-8000-0000000073a1'::uuid, true, 458, 4612)$$,
  'carga parada na cota aparece incompleta, com 458 de 4612 títulos'
);
select is((select count(*) from app.carga_pendente('0e000000-0000-4000-8000-0000000073a2')), 0::bigint,
  'a função não responde pelo tenant vizinho');
select throws_ok('select count(*) from app.carga_pendencia', '42501', null,
  'o usuário não lê a tabela da pendência direto');

select results_eq(
  'select obra, pago from marts.conferencia_financeiro order by obra',
  $$values ('Obra Centro'::text, 66.66::numeric), ('Obra Norte'::text, 66.66::numeric), ('Obra Sul'::text, 66.66::numeric)$$,
  'pago em terços arredonda por mês como o fluxo: 33,33 + 33,33 em cada obra'
);
select results_eq(
  $$select c.centro_custo_id, c.pago from marts.conferencia_financeiro c order by 1$$,
  $$select cc.id, coalesce(p.pago, 0)
    from app.centro_custo cc left join marts.posicao_financeira_obra p on p.centro_custo_id = cc.id order by 1$$,
  'o pago de cada obra é o mesmo da visão geral'
);
select is((select sum(titulos_abertos) from marts.conferencia_financeiro), 4::numeric,
  'a soma por obra conta o título rateado em cada obra');
select results_eq(
  'select tenant_id, titulos_abertos, titulos_sem_obra, a_pagar_sem_obra from marts.conferencia_financeiro_total',
  $$values ('0e000000-0000-4000-8000-0000000073a1'::uuid, 2::bigint, 1::bigint, 800::numeric)$$,
  'rodapé: dois títulos distintos nas obras e um aberto fora delas, o quitado fica fora'
);

-- Sem o segundo fator, a função não responde e o rodapé perde a parte de fora das obras.
reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000073d1", "role": "authenticated", "aal": "aal1"}', true);
set local role authenticated;
select is((select count(*) from app.titulos_sem_obra()), 0::bigint, 'sem segundo fator a função não devolve o total');

-- Financeiro
reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000073f1", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select results_eq(
  'select titulos_sem_obra, a_pagar_sem_obra from marts.conferencia_financeiro_total',
  $$values (1::bigint, 800::numeric)$$,
  'financeiro lê o que está fora das obras'
);

-- Gerente de obra
reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000073c1", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select is((select count(*) from marts.conferencia_financeiro), 0::bigint, 'gerente não lê a folha');
select is((select count(*) from marts.conferencia_financeiro_total), 0::bigint, 'gerente não lê o rodapé');
select is((select count(*) from app.titulos_sem_obra()), 0::bigint, 'gerente chamando a função direto não recebe nada');
select is((select incompleta from marts.ultima_carga), true, 'gerente também vê o aviso de carga incompleta');

-- Diretor do vizinho, com carga terminada
reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000073d2", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select results_eq(
  'select tenant_id, incompleta, titulos_lidos, titulos_total from marts.ultima_carga',
  $$values ('0e000000-0000-4000-8000-0000000073a2'::uuid, false, null::integer, null::integer)$$,
  'carga terminada não é incompleta'
);
select is((select count(*) from marts.conferencia_financeiro_total), 0::bigint, 'vizinho sem título não tem rodapé nem vê o do outro');

-- Tenant só com ponto de retomada
reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000073d3", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select results_eq(
  'select incompleta, titulos_lidos from marts.ultima_carga',
  $$values (true, null::integer)$$,
  'ponto de retomada sozinho também deixa a carga incompleta'
);

-- Dono do banco e exclusão do tenant
reset role;
select set_config('request.jwt.claims', '', true);
select is((select count(*) from marts.ultima_carga where incompleta), 2::bigint,
  'o dono do banco vê a pendência de todos os tenants');
update app.tenant set status = 'inativo' where id = '0e000000-0000-4000-8000-0000000073a1';
select lives_ok($$select app.excluir_tenant('0e000000-0000-4000-8000-0000000073a1')$$, 'exclusão do tenant com pendência');
select is((select count(*) from app.carga_pendencia where tenant_id = '0e000000-0000-4000-8000-0000000073a1'), 0::bigint,
  'a pendência some com o tenant');

select * from finish();
rollback;
