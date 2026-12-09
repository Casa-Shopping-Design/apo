-- Folha de conferência com caso conhecido: título rateado 60/40 conta nas duas obras, título quitado e título
-- sem rateio ficam fora do aberto, parcela de distrato não entra, unidade disponível sem valor é contada à
-- parte, obra sem movimento aparece zerada, o gerente de obra não lê a folha (0073) e nada vaza do outro tenant.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into app.tenant (id, razao_social) values
  ('0e000000-0000-4000-8000-0000000072a1', 'Construtora Conferência'),
  ('0e000000-0000-4000-8000-0000000072a2', 'Construtora Conferência vizinha');

insert into app.centro_custo (id, tenant_id, id_origem, nome, empresa_id) values
  ('0c000000-0000-4000-8000-0000000072a1', '0e000000-0000-4000-8000-0000000072a1', 721, 'Obra Leste', 7),
  ('0c000000-0000-4000-8000-0000000072a2', '0e000000-0000-4000-8000-0000000072a1', 722, 'Obra Oeste', 8),
  ('0c000000-0000-4000-8000-0000000072a3', '0e000000-0000-4000-8000-0000000072a1', 723, 'Obra Parada', 8),
  ('0c000000-0000-4000-8000-0000000072a4', '0e000000-0000-4000-8000-0000000072a2', 721, 'Obra Leste vizinha', 7);

insert into auth.users (id, email) values
  ('0a000000-0000-4000-8000-0000000072d1', 'diretor.conferencia@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000072c1', 'gerente.conferencia@teste.invalid');

insert into app.usuario_tenant (user_id, tenant_id, perfil) values
  ('0a000000-0000-4000-8000-0000000072d1', '0e000000-0000-4000-8000-0000000072a1', 'diretor'),
  ('0a000000-0000-4000-8000-0000000072c1', '0e000000-0000-4000-8000-0000000072a1', 'gerente_obra');

insert into app.usuario_centro_custo (user_id, tenant_id, centro_custo_id) values
  ('0a000000-0000-4000-8000-0000000072c1', '0e000000-0000-4000-8000-0000000072a1', '0c000000-0000-4000-8000-0000000072a1');

-- 1 rateado 60/40 e vencido; 2 só da Leste, a vencer; 3 quitado; 4 sem rateio (despesa da empresa); 5 do vizinho.
insert into staging.titulo_pagar (tenant_id, centro_custo_id, id_origem, credor, vencimento, valor_original, saldo) values
  ('0e000000-0000-4000-8000-0000000072a1', null, 1, 'Fornecedor Rateado', '2020-01-10', 1000, 1000),
  ('0e000000-0000-4000-8000-0000000072a1', '0c000000-0000-4000-8000-0000000072a1', 2, 'Fornecedor Leste', '2999-01-10', 300, 300),
  ('0e000000-0000-4000-8000-0000000072a1', '0c000000-0000-4000-8000-0000000072a1', 3, 'Fornecedor Quitado', '2020-02-10', 500, 0),
  ('0e000000-0000-4000-8000-0000000072a1', null, 4, 'Escritório', '2020-03-10', 800, 800),
  ('0e000000-0000-4000-8000-0000000072a2', '0c000000-0000-4000-8000-0000000072a4', 5, 'Fornecedor Vizinho', '2020-01-10', 9999, 9999);

insert into staging.rateio_titulo (tenant_id, titulo_id_origem, centro_custo_id, valor, fracao) values
  ('0e000000-0000-4000-8000-0000000072a1', 1, '0c000000-0000-4000-8000-0000000072a1', 600, 0.6),
  ('0e000000-0000-4000-8000-0000000072a1', 1, '0c000000-0000-4000-8000-0000000072a2', 400, 0.4),
  ('0e000000-0000-4000-8000-0000000072a1', 2, '0c000000-0000-4000-8000-0000000072a1', 300, 1),
  ('0e000000-0000-4000-8000-0000000072a1', 3, '0c000000-0000-4000-8000-0000000072a1', 500, 1),
  ('0e000000-0000-4000-8000-0000000072a2', 5, '0c000000-0000-4000-8000-0000000072a4', 9999, 1);

insert into staging.pagamento (tenant_id, centro_custo_id, titulo_id_origem, sequencia, data_pagamento, valor) values
  ('0e000000-0000-4000-8000-0000000072a1', '0c000000-0000-4000-8000-0000000072a1', 3, 1, '2020-02-10', 200),
  ('0e000000-0000-4000-8000-0000000072a1', '0c000000-0000-4000-8000-0000000072a1', 3, 2, '2020-03-10', 300);

-- 41 ativo, 42 distratado; a parcela do 42 não conta como a receber.
insert into staging.contrato_venda (tenant_id, centro_custo_id, id_origem, numero, data_venda, valor, situacao, unidade_id_origem) values
  ('0e000000-0000-4000-8000-0000000072a1', '0c000000-0000-4000-8000-0000000072a1', 41, 'L-1', '2025-01-01', 250000, '1', 901),
  ('0e000000-0000-4000-8000-0000000072a1', '0c000000-0000-4000-8000-0000000072a1', 42, 'L-2', '2025-01-01', 90000, '3', 902);

insert into staging.parcela_receber (tenant_id, centro_custo_id, id_origem, contrato_id_origem, vencimento, valor_original, saldo, saldo_corrigido, tipo_condicao) values
  ('0e000000-0000-4000-8000-0000000072a1', '0c000000-0000-4000-8000-0000000072a1', 1, 41, '2020-05-01', 1000, 1000, 1100, 'PM'),
  ('0e000000-0000-4000-8000-0000000072a1', '0c000000-0000-4000-8000-0000000072a1', 2, 41, '2999-05-01', 2000, 2000, null, 'FI'),
  ('0e000000-0000-4000-8000-0000000072a1', '0c000000-0000-4000-8000-0000000072a1', 3, 41, '2020-04-01', 500, 0, 0, 'PM'),
  ('0e000000-0000-4000-8000-0000000072a1', '0c000000-0000-4000-8000-0000000072a1', 1, 42, '2999-05-01', 7000, 7000, null, 'PM');

insert into staging.recebimento (tenant_id, centro_custo_id, contrato_id_origem, parcela_id_origem, sequencia, data_recebimento, valor) values
  ('0e000000-0000-4000-8000-0000000072a1', '0c000000-0000-4000-8000-0000000072a1', 41, 3, 1, '2020-04-01', 500);

-- 901 vendida, 902 disponível com valor do cadastro, 903 disponível sem valor, 904 reservada.
insert into staging.unidade (tenant_id, centro_custo_id, id_origem, nome, situacao) values
  ('0e000000-0000-4000-8000-0000000072a1', '0c000000-0000-4000-8000-0000000072a1', 901, 'L-101', 'V'),
  ('0e000000-0000-4000-8000-0000000072a1', '0c000000-0000-4000-8000-0000000072a1', 902, 'L-102', 'D'),
  ('0e000000-0000-4000-8000-0000000072a1', '0c000000-0000-4000-8000-0000000072a1', 903, 'L-103', 'D'),
  ('0e000000-0000-4000-8000-0000000072a1', '0c000000-0000-4000-8000-0000000072a1', 904, 'L-104', 'C');

insert into staging.unidade_valor (tenant_id, centro_custo_id, unidade_id_origem, valor_sugerido) values
  ('0e000000-0000-4000-8000-0000000072a1', '0c000000-0000-4000-8000-0000000072a1', 902, 310000);

select has_view('marts', 'conferencia_financeiro', 'view da folha de conferência existe');
select is(
  (select reloptions from pg_class where oid = 'marts.conferencia_financeiro'::regclass),
  array['security_invoker=true'],
  'view lê com o RLS de quem consulta'
);
select ok(
  not has_table_privilege('anon', 'marts.conferencia_financeiro', 'select'),
  'anônimo não lê a folha'
);

-- Diretor do tenant
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000072d1", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;

select results_eq(
  $$select obra, obra_id_origem, empresa_id_origem, titulos_abertos, a_pagar_aberto, a_pagar_vencido, pago
    from marts.conferencia_financeiro order by obra_id_origem$$,
  $$values ('Obra Leste'::text, 721, 7, 2::bigint, 900::numeric, 600::numeric, 500::numeric),
           ('Obra Oeste'::text, 722, 8, 1::bigint, 400::numeric, 400::numeric, 0::numeric),
           ('Obra Parada'::text, 723, 8, 0::bigint, 0::numeric, 0::numeric, 0::numeric)$$,
  'a pagar: rateio 60/40 nas duas obras, quitado e sem rateio fora, obra parada zerada, nada do vizinho'
);

select results_eq(
  $$select parcelas_abertas, a_receber_aberto, a_receber_vencido, recebido
    from marts.conferencia_financeiro where obra_id_origem = 721$$,
  $$values (2::bigint, 3100::numeric, 1100::numeric, 500::numeric)$$,
  'a receber usa o saldo corrigido, deixa o distrato e a parcela quitada fora'
);

select results_eq(
  $$select unidades, unidades_disponiveis, unidades_reservadas, unidades_vendidas, estoque_disponivel, disponiveis_sem_valor
    from marts.conferencia_financeiro where obra_id_origem = 721$$,
  $$values (4::bigint, 2::bigint, 1::bigint, 1::bigint, 310000::numeric, 1::bigint)$$,
  'unidades por situação, com a disponível sem valor contada à parte'
);

select is(
  (select sum(a_pagar_aberto) from marts.conferencia_financeiro),
  1300::numeric,
  'soma das obras fecha com o aberto rateado, sem a despesa da empresa'
);

select results_eq(
  $$select c.centro_custo_id, c.a_pagar_aberto from marts.conferencia_financeiro c order by 1$$,
  $$select cc.id, coalesce(sum(f.saida_vencida + f.saida_prevista), 0)
    from app.centro_custo cc left join marts.fluxo_caixa_mensal f on f.centro_custo_id = cc.id
    group by cc.id order by 1$$,
  'o aberto de cada obra bate com o fluxo de caixa'
);

-- Gerente da Obra Leste
reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000072c1", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;

select is((select count(*) from marts.conferencia_financeiro), 0::bigint, 'gerente não lê nenhuma linha da folha');
select is((select count(*) from marts.conferencia_financeiro_total), 0::bigint, 'gerente não lê o rodapé da folha');

-- Diretor do vizinho não existe; usuário sem vínculo não vê nada.
reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000072ff", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;

select is((select count(*) from marts.conferencia_financeiro), 0::bigint, 'usuário sem vínculo não vê obra nenhuma');

-- Dono do banco, sem usuário na sessão.
reset role;
select set_config('request.jwt.claims', '', true);
select is(
  (select count(*) from marts.conferencia_financeiro where tenant_id = '0e000000-0000-4000-8000-0000000072a2'),
  1::bigint,
  'o vizinho tem a própria linha, que nenhum usuário do primeiro tenant enxergou'
);

select * from finish();
rollback;
