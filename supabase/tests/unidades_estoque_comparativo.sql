-- Unidades sem valor, obras com unidade, preço médio do estoque, data de entrega no alerta e orçamento no
-- comparativo (migration 0074), com casos feitos à mão. Cria os próprios dados para não depender do seed.
--   Obra Loteamento: cinco disponíveis a 400 mil, cinco disponíveis sem preço, uma vendida por contrato de 500 mil,
--   uma vendida sem contrato nem preço e uma fora de venda sem preço. Preço médio do estoque: 400 mil.
--   Orçamento de 1 milhão; entrega daqui a mais de um ano.
--   Escritório: centro de custo administrativo, sem unidade e sem orçamento, com 500 a pagar.
--   Obra Entregue: uma unidade em estoque e entrega dez dias atrás. Obra Amanhã: uma unidade e entrega amanhã.
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

create temporary table referencia on commit drop as
select hoje, hoje + 400 as longe, hoje - 10 as passada, hoje + 1 as amanha
from (select (now() at time zone 'America/Sao_Paulo')::date as hoje) as h;
grant select on referencia to authenticated;

insert into app.tenant (id, razao_social) values
  ('0e000000-0000-4000-8000-0000000007a0', 'Construtora Piloto Parcial');

insert into app.centro_custo (id, tenant_id, id_origem, nome) values
  ('0c000000-0000-4000-8000-0000000007a1', '0e000000-0000-4000-8000-0000000007a0', 7401, 'Obra Loteamento'),
  ('0c000000-0000-4000-8000-0000000007a2', '0e000000-0000-4000-8000-0000000007a0', 7402, 'Escritório'),
  ('0c000000-0000-4000-8000-0000000007a3', '0e000000-0000-4000-8000-0000000007a0', 7403, 'Obra Entregue'),
  ('0c000000-0000-4000-8000-0000000007a4', '0e000000-0000-4000-8000-0000000007a0', 7404, 'Obra Amanhã');

insert into auth.users (id, email) values
  ('0a000000-0000-4000-8000-0000000007d1', 'diretor.piloto@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000007c1', 'gerente.piloto@teste.invalid');

insert into app.usuario_tenant (user_id, tenant_id, perfil) values
  ('0a000000-0000-4000-8000-0000000007d1', '0e000000-0000-4000-8000-0000000007a0', 'diretor'),
  ('0a000000-0000-4000-8000-0000000007c1', '0e000000-0000-4000-8000-0000000007a0', 'gerente_obra');

insert into app.usuario_centro_custo (user_id, tenant_id, centro_custo_id) values
  ('0a000000-0000-4000-8000-0000000007c1', '0e000000-0000-4000-8000-0000000007a0', '0c000000-0000-4000-8000-0000000007a1');

insert into staging.unidade (tenant_id, centro_custo_id, id_origem, nome, situacao, data_entrega)
select '0e000000-0000-4000-8000-0000000007a0'::uuid, '0c000000-0000-4000-8000-0000000007a1'::uuid, n, 'L-' || n,
  case when n <= 10 then 'D' when n <= 12 then 'V' else 'R' end, longe
from referencia, generate_series(1, 13) as n;

insert into staging.unidade (tenant_id, centro_custo_id, id_origem, nome, situacao, data_entrega)
select '0e000000-0000-4000-8000-0000000007a0'::uuid, centro_custo_id::uuid, id_origem, nome, 'D', data_entrega
from referencia, lateral (values
  ('0c000000-0000-4000-8000-0000000007a3', 101, 'E-1', passada),
  ('0c000000-0000-4000-8000-0000000007a4', 201, 'A-1', amanha)
) as u (centro_custo_id, id_origem, nome, data_entrega);

insert into staging.unidade_valor (tenant_id, centro_custo_id, unidade_id_origem, valor_sugerido)
select '0e000000-0000-4000-8000-0000000007a0'::uuid, centro_custo_id::uuid, unidade, valor
from (values
  ('0c000000-0000-4000-8000-0000000007a1', 1, 400000), ('0c000000-0000-4000-8000-0000000007a1', 2, 400000),
  ('0c000000-0000-4000-8000-0000000007a1', 3, 400000), ('0c000000-0000-4000-8000-0000000007a1', 4, 400000),
  ('0c000000-0000-4000-8000-0000000007a1', 5, 400000),
  ('0c000000-0000-4000-8000-0000000007a3', 101, 100), ('0c000000-0000-4000-8000-0000000007a4', 201, 100)
) as v (centro_custo_id, unidade, valor);

insert into staging.contrato_venda (tenant_id, centro_custo_id, id_origem, data_venda, valor, situacao, unidade_id_origem)
select '0e000000-0000-4000-8000-0000000007a0', '0c000000-0000-4000-8000-0000000007a1', 7411, hoje - 30, 500000, '1', 11
from referencia;

insert into staging.titulo_pagar (tenant_id, centro_custo_id, id_origem, vencimento, valor_original, saldo)
select '0e000000-0000-4000-8000-0000000007a0', '0c000000-0000-4000-8000-0000000007a2', 7421, hoje + 20, 500, 500
from referencia;

insert into staging.rateio_titulo (tenant_id, titulo_id_origem, centro_custo_id, valor, fracao) values
  ('0e000000-0000-4000-8000-0000000007a0', 7421, '0c000000-0000-4000-8000-0000000007a2', 500, 1);

insert into staging.item_orcamento (tenant_id, centro_custo_id, codigo, descricao, valor_total) values
  ('0e000000-0000-4000-8000-0000000007a0', '0c000000-0000-4000-8000-0000000007a1', '01', 'Infraestrutura', 1000000);

-- Estrutura

select is(
  (select count(*)::integer from pg_class
   where oid in ('marts.unidades_sem_preco_obra'::regclass, 'marts.unidades_por_obra'::regclass,
                 'marts.estoque_obra'::regclass, 'marts.alertas_obra'::regclass, 'marts.comparativo_obras'::regclass)
     and reloptions @> array['security_invoker=true']),
  5,
  'as views novas e as trocadas rodam como quem consulta'
);
select ok(
  has_table_privilege('authenticated', 'marts.unidades_sem_preco_obra', 'select')
  and has_table_privilege('authenticated', 'marts.unidades_por_obra', 'select')
  and not has_table_privilege('anon', 'marts.unidades_sem_preco_obra', 'select')
  and not has_table_privilege('anon', 'marts.unidades_por_obra', 'select'),
  'usuário logado lê as duas views novas e anônimo não'
);

-- Diretor com segundo fator

select set_config('request.jwt.claims',
  '{"sub": "0a000000-0000-4000-8000-0000000007d1", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;

select results_eq(
  'select centro_custo_id, sem_preco, vendidas_sem_valor from marts.unidades_sem_preco_obra',
  $$values ('0c000000-0000-4000-8000-0000000007a1'::uuid, 5, 1)$$,
  'cinco à venda sem preço e uma vendida sem valor; fora de venda não conta e obra sem pendência não aparece'
);
select results_eq(
  'select obra, unidades from marts.unidades_por_obra order by obra',
  $$values ('Obra Amanhã'::text, 1), ('Obra Entregue', 1), ('Obra Loteamento', 13)$$,
  'só as obras com unidade, com todas as unidades contadas; o escritório fica fora'
);
select is(
  (select preco_medio_estoque from marts.estoque_obra where centro_custo_id = '0c000000-0000-4000-8000-0000000007a1'),
  400000.00::numeric,
  'preço médio do estoque divide só pelas unidades com preço: 2 milhões sobre 5'
);
select is(
  (select preco_medio_estoque from marts.estoque_obra where centro_custo_id = '0c000000-0000-4000-8000-0000000007a1'),
  (select preco_medio_estoque from marts.estoque_tipologia where centro_custo_id = '0c000000-0000-4000-8000-0000000007a1'),
  'preço médio da obra bate com o da tipologia única'
);
select results_eq(
  $$select unidades_estoque, valor_estoque from marts.estoque_obra
    where centro_custo_id = '0c000000-0000-4000-8000-0000000007a1'$$,
  $$values (10::bigint, 2000000::numeric)$$,
  'a unidade sem preço continua na quantidade do estoque e fora do valor'
);
select is(
  (select meses_ate_entrega from marts.estoque_obra where centro_custo_id = '0c000000-0000-4000-8000-0000000007a4'),
  (select ((extract(year from amanha) * 12 + extract(month from amanha))
          - (extract(year from hoje) * 12 + extract(month from hoje)))::integer from referencia),
  'meses até a entrega contam do mês de hoje em São Paulo'
);
select results_eq(
  $$select a.referencia, a.data_entrega = r.passada from marts.alertas_obra a, referencia r
    where a.centro_custo_id = '0c000000-0000-4000-8000-0000000007a3' and a.tipo = 'estoque_apos_entrega'$$,
  $$values (0::numeric, true)$$,
  'obra entregue com estoque dispara o alerta com a data da entrega'
);
select results_eq(
  $$select a.data_entrega = r.amanha, a.data_entrega > r.hoje from marts.alertas_obra a, referencia r
    where a.centro_custo_id = '0c000000-0000-4000-8000-0000000007a4' and a.tipo = 'estoque_apos_entrega'$$,
  $$values (true, true)$$,
  'entrega amanhã leva a data futura no alerta, para a tela não dizer que a obra foi entregue'
);
select is(
  (select count(*)::integer from marts.alertas_obra where tipo <> 'estoque_apos_entrega' and data_entrega is not null),
  0,
  'os outros alertas não levam data de entrega'
);
select results_eq(
  'select obra, custo_orcado from marts.comparativo_obras order by obra',
  $$values ('Escritório'::text, 0::numeric), ('Obra Amanhã', 0), ('Obra Entregue', 0), ('Obra Loteamento', 1000000)$$,
  'o comparativo traz o custo orçado, zero na obra sem orçamento'
);
select results_eq(
  $$select c.custo_orcado, c.resultado_projetado from marts.comparativo_obras c
    where c.centro_custo_id = '0c000000-0000-4000-8000-0000000007a2'$$,
  $$select p.custo_orcado, p.resultado_projetado from marts.posicao_financeira_obra p
    where p.centro_custo_id = '0c000000-0000-4000-8000-0000000007a2'$$,
  'custo orçado e resultado do comparativo batem com a posição financeira'
);

-- Gerente da Obra Loteamento

reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000007c1", "role": "authenticated"}', true);
set local role authenticated;

select results_eq(
  'select centro_custo_id from marts.unidades_por_obra',
  $$values ('0c000000-0000-4000-8000-0000000007a1'::uuid)$$,
  'gerente vê na lista só a obra vinculada'
);
select is(
  (select count(*)::integer from marts.unidades_sem_preco_obra
   where centro_custo_id <> '0c000000-0000-4000-8000-0000000007a1'),
  0,
  'gerente não vê pendência de outra obra'
);

-- Diretor só com senha

reset role;
select set_config('request.jwt.claims',
  '{"sub": "0a000000-0000-4000-8000-0000000007d1", "role": "authenticated", "aal": "aal1"}', true);
set local role authenticated;

select is(
  (select count(*)::integer from marts.unidades_por_obra) + (select count(*)::integer from marts.unidades_sem_preco_obra),
  0,
  'diretor sem segundo fator não vê obra nenhuma'
);

select * from finish();
rollback;
