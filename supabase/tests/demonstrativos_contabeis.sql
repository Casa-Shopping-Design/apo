-- Balanço, DRE, DFC e custo incorrido por empresa (migrations 0036 a 0038 e 0065) com um plano no formato da
-- planilha da Moradas e valores inventados que fecham em partida dobrada. A Alfa SPE (empresa 11) tem dois meses:
--   jan/2025: aporte de 1000; terreno a prazo 300; materiais a prazo 200; mão de obra 120 paga; 620 de custo
--     transferidos ao estoque; venda de 800 com 500 recebidos; impostos sobre faturamento 30 pagos; CMV 400;
--     provisão de assistência técnica 10; despesa adm 50 paga; corretagem de 60 paga a apropriar, 20 apropriados;
--     mútuo de 40 recebido numa conta de ativo (fica credora); rendimento de 15; IRPJ 25 pago. Lucro 280, zerado
--     contra a transitória 6 e levado à conta de lucro do exercício (reduzido 549, como na Moradas); grupo 5
--     zerado contra a conta de transferência.
--   fev/2025: ajuste de exercícios anteriores de 7 (impostos a recuperar contra conta de PL que herda a linha
--     da sintética 2.3.2); 5 pagos numa conta sem mapa; venda de 100 a prazo; despesa adm 30 paga. Lucro 70.
--   mar/2025 chega só com uma passagem e não entra.
-- O raw das duas passagens do balancete é gerado a partir desse razão, como o carregador gravaria.
begin;
create extension if not exists pgtap with schema extensions;
select plan(59);

insert into app.tenant (id, razao_social) values
  ('0e000000-0000-4000-8000-0000000000f1', 'Construtora Demonstrativos'),
  ('0e000000-0000-4000-8000-0000000000f2', 'Construtora Demonstrativos vizinha');

insert into app.centro_custo (id, tenant_id, id_origem, nome) values
  ('0c000000-0000-4000-8000-0000000000f1', '0e000000-0000-4000-8000-0000000000f1', 951, 'Obra Alfa'),
  ('0c000000-0000-4000-8000-0000000000f2', '0e000000-0000-4000-8000-0000000000f2', 951, 'Obra vizinha');

insert into auth.users (id, email) values
  ('0a000000-0000-4000-8000-00000000d0f1', 'diretor.dc@teste.invalid'),
  ('0a000000-0000-4000-8000-00000000d0f2', 'diretor.dc.vizinho@teste.invalid');

insert into app.usuario_tenant (user_id, tenant_id, perfil) values
  ('0a000000-0000-4000-8000-00000000d0f1', '0e000000-0000-4000-8000-0000000000f1', 'diretor'),
  ('0a000000-0000-4000-8000-00000000d0f2', '0e000000-0000-4000-8000-0000000000f2', 'diretor');

insert into raw.registro (tenant_id, endpoint, payload, hash_registro) values
  ('0e000000-0000-4000-8000-0000000000f1', 'companies',
   '{"id": 11, "name": "Alfa Empreendimentos SPE Ltda", "tradeName": "Alfa", "cnpj": "00.000.000/0001-00"}', 'empresa-11'),
  ('0e000000-0000-4000-8000-0000000000f1', 'cost-centers',
   '{"id": 951, "name": "Obra Alfa", "idCompany": 11}', 'obra-951'),
  ('0e000000-0000-4000-8000-0000000000f2', 'companies',
   '{"id": 11, "name": "Vizinha SPE Ltda", "tradeName": "Vizinha"}', 'empresa-11');

create temporary table plano (conta text, reduzida integer, nome text, tipo text, grupo text) on commit drop;
insert into plano values
  ('1', 1, 'Ativo', 'SYNTHETIC', 'ASSETS'),
  ('1.1.1', 11, 'Disponível', 'SYNTHETIC', 'ASSETS'),
  ('1.1.1.01.0001', 101, 'Banco Conta Movimento', 'ANALYTICAL', 'ASSETS'),
  ('1.1.1.02.0001', 102, 'Aplicação de Liquidez Imediata', 'ANALYTICAL', 'ASSETS'),
  ('1.1.2.01.0001', 103, 'Clientes Incorporação', 'ANALYTICAL', 'ASSETS'),
  ('1.1.3.01.0001', 104, 'Adiantamentos a Terceiros', 'ANALYTICAL', 'ASSETS'),
  ('1.1.4.01.0001', 105, 'Imóveis em Construção', 'ANALYTICAL', 'ASSETS'),
  ('1.2.1.01.0001', 121, 'Impostos a Recuperar', 'ANALYTICAL', 'ASSETS'),
  ('1.2.1.02.0001', 122, 'Mútuo com Sócios', 'ANALYTICAL', 'ASSETS'),
  ('1.2.2.01.0001', 123, 'Corretagem a Apropriar', 'ANALYTICAL', 'ASSETS'),
  ('2.1.1.01.0001', 201, 'Fornecedores Nacionais', 'ANALYTICAL', 'LIABILITIES'),
  ('2.2.1.01.0001', 202, 'Terreno a Pagar', 'ANALYTICAL', 'LIABILITIES'),
  ('2.2.1.02.0001', 203, 'Provisão de Assistência Técnica', 'ANALYTICAL', 'LIABILITIES'),
  ('2.3.1.01.0001', 231, 'Capital Social', 'ANALYTICAL', 'LIABILITIES'),
  ('2.3.2', 232, 'Lucros ou Prejuízos Acumulados', 'SYNTHETIC', 'LIABILITIES'),
  ('2.3.2.01.0001', 2321, 'Lucros Acumulados', 'ANALYTICAL', 'LIABILITIES'),
  ('2.3.2.02.0001', 549, 'Lucro do Exercício', 'ANALYTICAL', 'LIABILITIES'),
  ('2.3.2.03.0001', 2323, 'Ajustes de Exercícios Anteriores', 'ANALYTICAL', 'LIABILITIES'),
  ('3.1.1.01.0001', 301, 'Receita de Vendas de Imóveis', 'ANALYTICAL', 'INCOME'),
  ('3.1.2.01.0001', 302, 'Impostos sobre Faturamento', 'ANALYTICAL', 'INCOME'),
  ('3.2.2.01.0001', 303, 'Rendimentos de Aplicações', 'ANALYTICAL', 'INCOME'),
  ('4.1.1.01.0001', 401, 'Custo dos Imóveis Vendidos', 'ANALYTICAL', 'EXPENSES'),
  ('4.1.1.02.0001', 402, 'Provisão de Assistência Técnica', 'ANALYTICAL', 'EXPENSES'),
  ('4.2.1.01.0001', 421, 'Despesas Administrativas', 'ANALYTICAL', 'EXPENSES'),
  ('4.2.2.01.0001', 422, 'Corretagem Apropriada', 'ANALYTICAL', 'EXPENSES'),
  ('4.3.1.01.0001', 431, 'IRPJ e CSLL', 'ANALYTICAL', 'EXPENSES'),
  ('5.1.1.01.0001', 511, 'Terreno', 'ANALYTICAL', 'EXPENSES'),
  ('5.1.2', 512, 'Custo de Construção', 'SYNTHETIC', 'EXPENSES'),
  ('5.1.2.01.0001', 5121, 'Materiais', 'ANALYTICAL', 'EXPENSES'),
  ('5.1.2.02.0001', 5122, 'Mão de Obra', 'ANALYTICAL', 'EXPENSES'),
  ('5.9.1.01.0001', 591, 'Transferência para Estoque', 'ANALYTICAL', 'EXPENSES'),
  ('6.1.1.01.0001', 611, 'Apuração do Resultado', 'ANALYTICAL', 'TRANSITION');
grant select on plano to authenticated;

-- fechamento marca as partidas de zeramento, que só aparecem na passagem com zeramento.
create temporary table partida (competencia date, conta text, debito numeric, credito numeric, fechamento boolean) on commit drop;
insert into partida values
  ('2025-01-01', '1.1.1.01.0001', 1000, 0, false), ('2025-01-01', '2.3.1.01.0001', 0, 1000, false),
  ('2025-01-01', '5.1.1.01.0001', 300, 0, false), ('2025-01-01', '2.2.1.01.0001', 0, 300, false),
  ('2025-01-01', '5.1.2.01.0001', 200, 0, false), ('2025-01-01', '2.1.1.01.0001', 0, 200, false),
  ('2025-01-01', '5.1.2.02.0001', 120, 0, false), ('2025-01-01', '1.1.1.01.0001', 0, 120, false),
  ('2025-01-01', '1.1.4.01.0001', 620, 0, false), ('2025-01-01', '5.9.1.01.0001', 0, 620, false),
  ('2025-01-01', '1.1.2.01.0001', 800, 0, false), ('2025-01-01', '3.1.1.01.0001', 0, 800, false),
  ('2025-01-01', '1.1.1.01.0001', 500, 0, false), ('2025-01-01', '1.1.2.01.0001', 0, 500, false),
  ('2025-01-01', '3.1.2.01.0001', 30, 0, false), ('2025-01-01', '1.1.1.01.0001', 0, 30, false),
  ('2025-01-01', '4.1.1.01.0001', 400, 0, false), ('2025-01-01', '1.1.4.01.0001', 0, 400, false),
  ('2025-01-01', '4.1.1.02.0001', 10, 0, false), ('2025-01-01', '2.2.1.02.0001', 0, 10, false),
  ('2025-01-01', '4.2.1.01.0001', 50, 0, false), ('2025-01-01', '1.1.1.01.0001', 0, 50, false),
  ('2025-01-01', '1.2.2.01.0001', 60, 0, false), ('2025-01-01', '1.1.1.01.0001', 0, 60, false),
  ('2025-01-01', '4.2.2.01.0001', 20, 0, false), ('2025-01-01', '1.2.2.01.0001', 0, 20, false),
  ('2025-01-01', '1.1.1.01.0001', 40, 0, false), ('2025-01-01', '1.2.1.02.0001', 0, 40, false),
  ('2025-01-01', '1.1.1.01.0001', 15, 0, false), ('2025-01-01', '3.2.2.01.0001', 0, 15, false),
  ('2025-01-01', '4.3.1.01.0001', 25, 0, false), ('2025-01-01', '1.1.1.01.0001', 0, 25, false),
  ('2025-01-01', '3.1.1.01.0001', 800, 0, true), ('2025-01-01', '3.2.2.01.0001', 15, 0, true),
  ('2025-01-01', '6.1.1.01.0001', 0, 815, true),
  ('2025-01-01', '6.1.1.01.0001', 30, 0, true), ('2025-01-01', '3.1.2.01.0001', 0, 30, true),
  ('2025-01-01', '6.1.1.01.0001', 505, 0, true), ('2025-01-01', '4.1.1.01.0001', 0, 400, true),
  ('2025-01-01', '4.1.1.02.0001', 0, 10, true), ('2025-01-01', '4.2.1.01.0001', 0, 50, true),
  ('2025-01-01', '4.2.2.01.0001', 0, 20, true), ('2025-01-01', '4.3.1.01.0001', 0, 25, true),
  ('2025-01-01', '6.1.1.01.0001', 280, 0, true), ('2025-01-01', '2.3.2.02.0001', 0, 280, true),
  ('2025-01-01', '5.9.1.01.0001', 620, 0, true), ('2025-01-01', '5.1.1.01.0001', 0, 300, true),
  ('2025-01-01', '5.1.2.01.0001', 0, 200, true), ('2025-01-01', '5.1.2.02.0001', 0, 120, true),
  ('2025-02-01', '1.2.1.01.0001', 7, 0, false), ('2025-02-01', '2.3.2.03.0001', 0, 7, false),
  ('2025-02-01', '1.1.3.01.0001', 5, 0, false), ('2025-02-01', '1.1.1.01.0001', 0, 5, false),
  ('2025-02-01', '1.1.2.01.0001', 100, 0, false), ('2025-02-01', '3.1.1.01.0001', 0, 100, false),
  ('2025-02-01', '4.2.1.01.0001', 30, 0, false), ('2025-02-01', '1.1.1.01.0001', 0, 30, false),
  ('2025-02-01', '3.1.1.01.0001', 100, 0, true), ('2025-02-01', '6.1.1.01.0001', 0, 100, true),
  ('2025-02-01', '6.1.1.01.0001', 30, 0, true), ('2025-02-01', '4.2.1.01.0001', 0, 30, true),
  ('2025-02-01', '6.1.1.01.0001', 70, 0, true), ('2025-02-01', '2.3.2.02.0001', 0, 70, true);

select is(
  (select count(*) from (select competencia, fechamento from partida
                         group by competencia, fechamento having sum(debito) <> sum(credito)) as torto),
  0::bigint,
  'o razão inventado fecha em partida dobrada nos dois meses, com e sem o fechamento'
);

-- Duas passagens por mês para toda conta do plano. A sintética recebe a soma das analíticas abaixo dela,
-- para provar que o staging a deixa de fora do saldo.
insert into raw.registro (tenant_id, endpoint, payload, hash_registro)
with mes (competencia) as (values ('2025-01-01'::date), ('2025-02-01'::date)),
passagem (sem_zeramento) as (values (false), (true)),
calculo as (
  select m.competencia, p.conta, p.reduzida, p.nome, p.tipo, p.grupo, pa.sem_zeramento,
    coalesce(sum(l.debito) filter (where l.competencia = m.competencia), 0) as debito,
    coalesce(sum(l.credito) filter (where l.competencia = m.competencia), 0) as credito,
    coalesce(sum(l.debito - l.credito) filter (where l.competencia < m.competencia), 0) as anterior
  from mes m
  cross join plano p
  cross join passagem pa
  left join partida l
    on (l.conta = p.conta or (p.tipo = 'SYNTHETIC' and l.conta like p.conta || '.%'))
   and l.competencia <= m.competencia
   and (not pa.sem_zeramento or not l.fechamento)
  group by m.competencia, p.conta, p.reduzida, p.nome, p.tipo, p.grupo, pa.sem_zeramento
)
select '0e000000-0000-4000-8000-0000000000f1', 'trial-balance',
  jsonb_build_object(
    'companyId', 11, 'reducedCode', c.reduzida, 'accountGroup', c.grupo, 'account', c.conta,
    'accountName', c.nome, 'accountType', c.tipo, 'debit', c.debito, 'credit', c.credito,
    'operatingBalance', jsonb_build_object('value', abs(c.debito - c.credito),
                                           'type', case when c.debito - c.credito < 0 then 'C' else 'D' end),
    'balances', jsonb_build_object(
      'previous', jsonb_build_object('value', abs(c.anterior), 'type', case when c.anterior < 0 then 'C' else 'D' end),
      'current', jsonb_build_object('value', abs(c.anterior + c.debito - c.credito),
                                    'type', case when c.anterior + c.debito - c.credito < 0 then 'C' else 'D' end)),
    'initialPeriod', to_char(c.competencia, 'YYYY-MM-DD'),
    'desconsiderClosingBalance', c.sem_zeramento),
  md5(c.conta || c.competencia::text || c.sem_zeramento::text)
from calculo c;

-- Março chega só com a passagem com zeramento.
insert into raw.registro (tenant_id, endpoint, payload, hash_registro)
select '0e000000-0000-4000-8000-0000000000f1', 'trial-balance',
  jsonb_build_object('companyId', 11, 'reducedCode', 101, 'accountGroup', 'ASSETS', 'account', '1.1.1.01.0001',
    'accountName', 'Banco Conta Movimento', 'accountType', 'ANALYTICAL', 'debit', 0, 'credit', 0,
    'operatingBalance', jsonb_build_object('value', 0, 'type', 'D'),
    'balances', jsonb_build_object('previous', jsonb_build_object('value', 1235, 'type', 'D'),
                                   'current', jsonb_build_object('value', 1235, 'type', 'D')),
    'initialPeriod', '2025-03-01', 'desconsiderClosingBalance', false),
  'marco-uma-passagem';

select staging.recarregar_contabil('0e000000-0000-4000-8000-0000000000f1');
select staging.recarregar_contabil('0e000000-0000-4000-8000-0000000000f2');

select set_config('teste.alfa', (select id::text from app.empresa
  where tenant_id = '0e000000-0000-4000-8000-0000000000f1' and id_origem = 11), true);

-- Staging

select is(
  (select count(*) from staging.saldo_contabil_empresa_mensal where empresa_id = current_setting('teste.alfa')::uuid),
  (select count(*) * 2 from plano where tipo = 'ANALYTICAL'),
  'só contas analíticas, uma linha por conta e mês completo; março com uma passagem não entra'
);
select is(
  (select sum(saldo_final) from staging.saldo_contabil_empresa_mensal
   where empresa_id = current_setting('teste.alfa')::uuid and competencia = '2025-02-01'),
  0::numeric,
  'a soma dos saldos finais do mês é zero: a partida dobrada chegou inteira'
);
select results_eq(
  $$select saldo_final, saldo_final_sem_zeramento from staging.saldo_contabil_empresa_mensal
    where empresa_id = current_setting('teste.alfa')::uuid and conta = '2.3.2.02.0001' and competencia = '2025-02-01'$$,
  $$values (-350::numeric(16,2), 0::numeric(16,2))$$,
  'a conta do lucro do exercício só recebe o resultado na passagem com zeramento'
);

-- Mapa no formato do TOTALIZADOR: a sintética 1.1.1 cobre banco e aplicação; a 2.3.2 cobre lucros e ajustes,
-- mas a conta do lucro do exercício tem mapa próprio e vence. A 5.1.2 cobre custos gerais, mas materiais e mão
-- de obra têm mapa próprio, então custos gerais fica sem conta. 1.1.3.01.0001 fica sem mapa de propósito.
insert into app.mapa_conta_linha (tenant_id, conta, linha, origem)
select '0e000000-0000-4000-8000-0000000000f1', conta, linha, 'demo'
from (values
  ('1.1.1', 'caixa_equivalentes'), ('1.1.2.01.0001', 'contas_receber_clientes'), ('1.1.4.01.0001', 'estoques'),
  ('1.2.1.01.0001', 'impostos_recuperar'), ('1.2.1.02.0001', 'emprestimos_mutuos_receber'),
  ('1.2.2.01.0001', 'corretagem_apropriar'), ('2.1.1.01.0001', 'fornecedores'),
  ('2.2.1.01.0001', 'saldo_pagar_terreno'), ('2.2.1.02.0001', 'provisao_assistencia_tecnica'),
  ('2.3.1.01.0001', 'aporte_capital'), ('2.3.2', 'lucros_acumulados'), ('2.3.2.02.0001', 'lucro_exercicio_corrente'),
  ('3.1.1.01.0001', 'vendas'), ('3.1.2.01.0001', 'impostos_faturamento'), ('3.2.2.01.0001', 'receita_financeira'),
  ('4.1.1.01.0001', 'custo_unidades_vendidas'), ('4.1.1.02.0001', 'custo_assistencia_tecnica'),
  ('4.2.1.01.0001', 'despesas_administrativas'), ('4.2.2.01.0001', 'corretagem'), ('4.3.1.01.0001', 'irpj_csll'),
  ('5.1.1.01.0001', 'custo_terreno'), ('5.1.2', 'custos_gerais_obra'), ('5.1.2.01.0001', 'custo_materiais'),
  ('5.1.2.02.0001', 'custo_mao_obra'), ('5.9.1.01.0001', 'transitorio'), ('6.1.1.01.0001', 'transitorio_apuracao')
) as m (conta, linha);

select throws_ok(
  $$insert into app.mapa_conta_linha (tenant_id, conta, linha, origem)
    values ('0e000000-0000-4000-8000-0000000000f1', '1.1.1.01.0001', 'dfc_caixa_apurado', 'demo')$$,
  '22023', null,
  'nem a dona do banco grava linha de total no mapa'
);
select lives_ok(
  $$insert into app.mapa_conta_linha (tenant_id, conta, linha, origem)
    values ('0e000000-0000-4000-8000-0000000000f1', '5.1.2.09', 'salarios_apropriar_custo', 'demo')$$,
  'conta do grupo 5 entra na linha de salários a apropriar do grupo 5'
);
select throws_ok(
  $$insert into app.mapa_conta_linha (tenant_id, conta, linha, origem)
    values ('0e000000-0000-4000-8000-0000000000f1', '1.2.2.09', 'salarios_apropriar_custo', 'demo')$$,
  '22023', null,
  'conta do grupo 1 não entra na linha de salários do grupo 5; tem a própria, de mesmo rótulo'
);

-- Catálogo

select is(
  (select count(distinct linha) from marts.linha_relatorio where tipo = 'conta'),
  74::bigint,
  'as 67 linhas do TOTALIZADOR, três divididas por grupo, três só do balanço e a depreciação do custo'
);
select is(
  (select count(*) from (
     select lower(rotulo), grupo_conta from (select distinct linha, rotulo, grupo_conta from marts.linha_relatorio
                                             where tipo = 'conta') d
     group by 1, 2 having count(*) > 1) repetidos),
  0::bigint,
  'rótulo e grupo identificam uma linha de conta só, como a importação precisa'
);
select set_eq(
  $$select linha from marts.linha_relatorio where demonstrativo = 'dfc' and tipo = 'conta'$$,
  $$select linha from marts.linha_relatorio where demonstrativo = 'balanco' and tipo = 'conta'$$,
  'a DFC leva todas as linhas de conta do balanço e só elas'
);
select is(
  (select count(*) from marts.composicao_relatorio where demonstrativo = 'balanco' and total = 'total_ativo'),
  22::bigint,
  'o ativo soma as 20 linhas do grupo 1 e as duas de salários do grupo 5'
);
select is(
  (select array_agg(componente order by componente) from marts.composicao_relatorio
   where demonstrativo = 'dfc' and total = 'dfc_caixa'),
  array['aplicacoes_financeiras', 'caixa_equivalentes'],
  'o caixa da DFC soma caixa e aplicações'
);
select is(
  (select count(*) from marts.linha_relatorio l
   where l.pai is not null and not exists (
     select 1 from marts.linha_relatorio p where p.demonstrativo = l.demonstrativo and p.linha = l.pai)),
  0::bigint,
  'todo pai do catálogo existe no mesmo demonstrativo'
);
select is(
  (select count(*) from marts.linha_relatorio where demonstrativo = 'fontes_usos'),
  0::bigint,
  'o Fontes e Usos saiu do catálogo'
);
select ok(
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'marts' and p.proname = 'fontes_usos')
  and to_regclass('marts.fontes_usos_mensal') is null and to_regclass('marts.controle_fontes_usos') is null,
  'função e views do Fontes e Usos não existem mais'
);

-- Diretor com segundo fator

select set_config('request.jwt.claims',
  '{"sub": "0a000000-0000-4000-8000-00000000d0f1", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;

select results_eq(
  $$select linha, valor, contas from marts.balanco(current_setting('teste.alfa')::uuid, '2025-01-01', '2025-02-01', true)
    where linha in ('caixa_equivalentes', 'ativo_circulante', 'realizavel_longo_prazo', 'emprestimos_mutuos_receber',
                    'total_ativo', 'passivo_circulante', 'passivo_nao_circulante', 'lucros_acumulados',
                    'lucro_exercicio_corrente', 'patrimonio_liquido', 'total_passivo_pl', 'grupo_goodwill')
    order by ordem$$,
  $$values ('ativo_circulante', 1855::numeric, 4), ('caixa_equivalentes', 1235::numeric, 2),
           ('realizavel_longo_prazo', 7::numeric, 3), ('emprestimos_mutuos_receber', -40::numeric, 1),
           ('grupo_goodwill', 0::numeric, 0), ('total_ativo', 1862::numeric, 7),
           ('passivo_circulante', 500::numeric, 2), ('passivo_nao_circulante', 10::numeric, 1),
           ('patrimonio_liquido', 1357::numeric, 4), ('lucros_acumulados', 7::numeric, 2),
           ('lucro_exercicio_corrente', 350::numeric, 1), ('total_passivo_pl', 1867::numeric, 7)$$,
  'balanço de fevereiro: herança das sintéticas, mútuo credor no ativo, goodwill sem conta e ativo 5 abaixo pela conta sem mapa'
);
select results_eq(
  $$select linha, valor from marts.balanco(current_setting('teste.alfa')::uuid, '2025-01-01', '2025-01-01', true)
    where linha in ('total_ativo', 'total_passivo_pl') order by ordem$$,
  $$values ('total_ativo', 1790::numeric), ('total_passivo_pl', 1790::numeric)$$,
  'em janeiro, com tudo mapeado, o balanço fecha'
);
select is(
  (select count(*) from marts.balanco(current_setting('teste.alfa')::uuid, '2025-01-01', '2025-02-01', true)),
  (select count(*) from marts.linha_relatorio where demonstrativo = 'balanco'),
  'o balanço devolve todas as linhas do catálogo, inclusive as do CPC sem conta'
);

select results_eq(
  $$select linha, valor from marts.dfc(current_setting('teste.alfa')::uuid, '2025-01-01', '2025-02-01', true)
    where tipo = 'total' order by ordem$$,
  $$values ('dfc_lucros_acumulados', 357::numeric), ('dfc_recursos_socios', 1040::numeric),
           ('dfc_recursos_terceiros', 500::numeric), ('dfc_recursos_aplicados', -627::numeric),
           ('dfc_despesas_antecipadas', -30::numeric), ('dfc_caixa_apurado', 1240::numeric),
           ('dfc_caixa', 1235::numeric)$$,
  'DFC de fevereiro: cinco blocos, usos negativos, caixa apurado 5 acima do caixa pela conta sem mapa'
);
select results_eq(
  $$select linha, valor from marts.dfc(current_setting('teste.alfa')::uuid, '2025-01-01', '2025-01-01', true)
    where linha in ('dfc_caixa_apurado', 'dfc_caixa') order by ordem$$,
  $$values ('dfc_caixa_apurado', 1270::numeric), ('dfc_caixa', 1270::numeric)$$,
  'em janeiro, com tudo mapeado, a DFC bate com o caixa'
);
select results_eq(
  $$select linha, valor from marts.dfc(current_setting('teste.alfa')::uuid, '2025-01-01', '2025-02-01', true)
    where linha in ('emprestimos_mutuos_receber', 'provisao_assistencia_tecnica', 'corretagem_apropriar') order by ordem$$,
  $$values ('emprestimos_mutuos_receber', 40::numeric), ('corretagem_apropriar', -40::numeric),
           ('provisao_assistencia_tecnica', 10::numeric)$$,
  'mútuo credor do ativo é fonte de sócio; provisão do passivo reduz os usos do bloco 5'
);
select results_eq(
  $$select linha, valor from marts.dfc(current_setting('teste.alfa')::uuid, '2025-02-01', '2025-02-01', false)
    where linha in ('dfc_caixa_apurado', 'dfc_caixa') order by ordem$$,
  $$values ('dfc_caixa_apurado', -30::numeric), ('dfc_caixa', -35::numeric)$$,
  'no período de fevereiro a DFC é a variação do mês'
);
select is(
  (select valor from marts.dfc(current_setting('teste.alfa')::uuid, '2025-01-01', '2025-02-01', false)
   where linha = 'dfc_caixa_apurado'),
  1240::numeric,
  'período de janeiro a fevereiro soma o mesmo que o acumulado de fevereiro'
);
select is(
  (select valor from marts.dfc(current_setting('teste.alfa')::uuid, '2025-01-01', '2025-12-01', true)
   where linha = 'dfc_caixa_apurado'),
  1240::numeric,
  'acumulado até um mês ainda não carregado usa o último mês carregado'
);

select results_eq(
  $$select linha, valor, pct_receita_liquida
    from marts.dre_societaria(current_setting('teste.alfa')::uuid, '2025-01-01', '2025-02-01', true)
    where tipo = 'total' or linha in ('receita_liquida', 'grupo_custo_vendas', 'grupo_receitas_financeiras',
                                      'grupo_tributos_lucro')
    order by ordem$$,
  $$values ('receita_liquida', 870::numeric, 1.0000::numeric), ('grupo_custo_vendas', -410::numeric, -0.4713::numeric),
           ('lucro_bruto', 460::numeric, 0.5287::numeric), ('lucro_operacional', 360::numeric, 0.4138::numeric),
           ('lucro_antes_financiamento', 360::numeric, 0.4138::numeric),
           ('grupo_receitas_financeiras', 15::numeric, 0.0172::numeric),
           ('lucro_antes_tributos', 375::numeric, 0.4310::numeric), ('grupo_tributos_lucro', -25::numeric, -0.0287::numeric),
           ('lucro_liquido', 350::numeric, 0.4023::numeric)$$,
  'DRE acumulada nos subtotais do CPC 51, sem zeramento, com percentual sobre a receita líquida'
);
select is(
  (select valor from marts.dre_societaria(current_setting('teste.alfa')::uuid, '2025-01-01', '2025-01-01', true)
   where linha = 'lucro_liquido'),
  280::numeric,
  'lucro acumulado de janeiro é 280 e não zero: o zeramento ficou fora da DRE'
);
select is(
  (select valor from marts.dre_societaria(current_setting('teste.alfa')::uuid, '2025-02-01', '2025-02-01', false)
   where linha = 'lucro_liquido'),
  70::numeric,
  'lucro do período de fevereiro é 70'
);
select is(
  (select valor from marts.dre_societaria(current_setting('teste.alfa')::uuid, '2025-01-01', '2025-02-01', true)
   where linha = 'lucro_liquido'),
  (select valor from marts.balanco(current_setting('teste.alfa')::uuid, '2025-01-01', '2025-02-01', true)
   where linha = 'lucro_exercicio_corrente'),
  'o lucro da DRE é o lucro do exercício no PL do balanço'
);

select results_eq(
  $$select linha, tipo, valor, contas, pct_custo_incorrido
    from marts.custo_incorrido(current_setting('teste.alfa')::uuid, '2025-01-01', '2025-02-01', true)
    where linha in ('transferencia_custo_vendas_estoque', 'custo_unidades_vendidas', 'estoques',
                    'custo_incorrido', 'custo_terreno', 'grupo_custo_construcao', 'custo_materiais',
                    'custos_gerais_obra', 'pct_levado_ao_resultado')
    order by ordem$$,
  $$values ('transferencia_custo_vendas_estoque', 'total', 620::numeric, 2, 1.0000::numeric),
           ('custo_unidades_vendidas', 'conta', 400::numeric, 1, 0.6452::numeric),
           ('estoques', 'conta', 220::numeric, 1, 0.3548::numeric),
           ('custo_incorrido', 'total', 620::numeric, 3, 1.0000::numeric),
           ('custo_terreno', 'conta', 300::numeric, 1, 0.4839::numeric),
           ('grupo_custo_construcao', 'grupo', 320::numeric, 2, 0.5161::numeric),
           ('custo_materiais', 'conta', 200::numeric, 1, 0.3226::numeric),
           ('custos_gerais_obra', 'conta', 0::numeric, 0, 0.0000::numeric),
           ('pct_levado_ao_resultado', 'indicador', 0.6452::numeric, 0, null::numeric)$$,
  'custo incorrido é estoque mais CMV; a analítica mapeada vence a sintética 5.1.2, que fica sem conta'
);
select is(
  (select count(*) from marts.custo_incorrido(current_setting('teste.alfa')::uuid, '2025-01-01', '2025-02-01', true)
   where linha = 'taxa_encargos'),
  0::bigint,
  'a taxa de encargos saiu: o modelo não separa salário de encargo'
);

-- Views mensais e conferência

select is(
  (select count(*) from marts.balanco_mensal where empresa_id = current_setting('teste.alfa')::uuid),
  (select count(*) * 2 from marts.linha_relatorio where demonstrativo = 'balanco'),
  'a view mensal do balanço tem todas as linhas nos dois meses'
);
select results_eq(
  $$select competencia, valor_mes, valor_acumulado from marts.dfc_mensal
    where empresa_id = current_setting('teste.alfa')::uuid and linha = 'dfc_caixa_apurado' order by competencia$$,
  $$values ('2025-01-01'::date, 1270::numeric, 1270::numeric), ('2025-02-01'::date, -30::numeric, 1240::numeric)$$,
  'caixa apurado mês a mês e acumulado'
);
select results_eq(
  $$select linha, contas from marts.balanco_mensal
    where empresa_id = current_setting('teste.alfa')::uuid and competencia = '2025-02-01'
      and linha in ('caixa_equivalentes', 'grupo_goodwill') order by ordem$$,
  $$values ('caixa_equivalentes', 2), ('grupo_goodwill', 0)$$,
  'a view mensal traz quantas contas caem em cada linha'
);
select is(
  (select valor_acumulado from marts.dre_societaria_mensal
   where empresa_id = current_setting('teste.alfa')::uuid and linha = 'lucro_liquido' and competencia = '2025-02-01'),
  350::numeric,
  'DRE mensal acumulada bate com a função'
);
select is(
  (select count(*) from marts.custo_incorrido_mensal
   where empresa_id = current_setting('teste.alfa')::uuid and tipo = 'indicador'),
  0::bigint,
  'a view mensal do custo não traz a linha de indicador'
);
select results_eq(
  $$select competencia, caixa_apurado_acumulado, caixa_equivalentes_acumulado, diferenca_identidade,
           total_ativo, total_passivo_pl, diferenca_balanco, lucros_acumulados, lucro_liquido_dre,
           ajuste_exercicios_anteriores, contas_sem_mapa, movimento_sem_mapa
    from marts.controle_dfc where empresa_id = current_setting('teste.alfa')::uuid order by competencia$$,
  $$values ('2025-01-01'::date, 1270::numeric, 1270::numeric, 0::numeric, 1790::numeric, 1790::numeric, 0::numeric,
            280::numeric, 280::numeric, 0::numeric, 0, 0::numeric),
           ('2025-02-01'::date, 1240::numeric, 1235::numeric, 5::numeric, 1862::numeric, 1867::numeric, -5::numeric,
            357::numeric, 350::numeric, 7::numeric, 1, 5::numeric)$$,
  'o controle mostra a conta sem mapa na DFC e no balanço e o ajuste de PL como ajuste de exercícios anteriores'
);
select results_eq(
  $$select conta, nome, saldo_final, movimento from marts.conta_sem_mapa
    where empresa_id = current_setting('teste.alfa')::uuid$$,
  $$values ('1.1.3.01.0001', 'Adiantamentos a Terceiros', 5::numeric, 5::numeric)$$,
  'a conta sem mapa aparece com nome, saldo e movimento'
);
select results_eq(
  $$select nome, obras, primeira_competencia, ultima_competencia, caixa_equivalentes, patrimonio_liquido,
           lucro_liquido, diferenca_identidade, contas_sem_mapa
    from marts.empresa_resumo$$,
  $$values ('Alfa Empreendimentos SPE Ltda', 1, '2025-01-01'::date, '2025-02-01'::date, 1235::numeric, 1357::numeric,
            350::numeric, 5::numeric, 1)$$,
  'o resumo da empresa traz a posição do último mês'
);
select results_eq(
  $$select conta, linha, linha_efetiva, demonstrativos from marts.mapa_contas
    where conta in ('2.3.2', '2.3.2.02.0001', '2.3.2.03.0001', '5.1.2.01.0001', '1.1.4.01.0001', '1.1.3.01.0001')
    order by conta$$,
  $$values ('1.1.3.01.0001', null, null, null),
           ('1.1.4.01.0001', 'estoques', 'estoques', 'balanco, custo_incorrido, dfc'),
           ('2.3.2', 'lucros_acumulados', 'lucros_acumulados', 'balanco, dfc'),
           ('2.3.2.02.0001', 'lucro_exercicio_corrente', 'lucro_exercicio_corrente', 'balanco, dfc'),
           ('2.3.2.03.0001', null, 'lucros_acumulados', 'balanco, dfc'),
           ('5.1.2.01.0001', 'custo_materiais', 'custo_materiais', 'custo_incorrido')$$,
  'a tela de mapeamento mostra a linha própria, a herdada e os demonstrativos'
);

-- Vizinho

reset role;
select set_config('request.jwt.claims',
  '{"sub": "0a000000-0000-4000-8000-00000000d0f2", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;

select is(
  (select count(*) from marts.balanco(current_setting('teste.alfa')::uuid, '2025-01-01', '2025-02-01', true)),
  0::bigint,
  'diretor de outro tenant não recebe linha nenhuma do balanço da Alfa'
);
select is(
  (select count(*) from marts.dfc(current_setting('teste.alfa')::uuid, '2025-01-01', '2025-02-01', true)),
  0::bigint,
  'nem da DFC'
);
select is(
  (select count(*) from marts.dre_societaria(current_setting('teste.alfa')::uuid, '2025-01-01', '2025-02-01', true)),
  0::bigint,
  'nem da DRE'
);
select is(
  (select count(*) from marts.custo_incorrido(current_setting('teste.alfa')::uuid, '2025-01-01', '2025-02-01', true)),
  0::bigint,
  'nem do custo incorrido'
);
select is((select count(*) from marts.empresa_resumo), 1::bigint, 'o vizinho vê só a própria empresa no resumo');
select is((select count(*) from marts.balanco_mensal), 0::bigint, 'o vizinho não vê o balanço mensal da Alfa');
select is((select count(*) from marts.dfc_mensal), 0::bigint, 'o vizinho não vê a DFC mensal da Alfa');
select is((select count(*) from marts.demonstrativo_mensal), 0::bigint, 'o vizinho não vê a base mensal da Alfa');
select is((select count(*) from marts.controle_dfc), 0::bigint, 'o vizinho não vê o controle da Alfa');
select is((select count(*) from marts.mapa_contas), 0::bigint, 'o vizinho não vê o plano da Alfa');

-- Estrutura

reset role;
select ok(
  (select bool_and(c.relrowsecurity and c.relforcerowsecurity) from pg_class c
   where c.oid in ('app.empresa'::regclass, 'staging.plano_conta'::regclass,
                   'staging.saldo_contabil_empresa_mensal'::regclass, 'app.mapa_conta_linha'::regclass)),
  'RLS ligado e forçado nas tabelas dos demonstrativos'
);
select is(
  (select count(*) from pg_policies
   where (schemaname, tablename) in (('app', 'empresa'), ('staging', 'plano_conta'),
                                     ('staging', 'saldo_contabil_empresa_mensal'), ('app', 'mapa_conta_linha'))
     and permissive = 'PERMISSIVE'),
  4::bigint,
  'uma política permissiva por tabela'
);
select ok(
  not has_table_privilege('authenticated', 'app.mapa_conta_linha', 'insert, update, delete')
  and not has_table_privilege('anon', 'staging.saldo_contabil_empresa_mensal', 'select'),
  'usuário logado não escreve no mapa pela API e anônimo não lê o saldo'
);
select is(
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'marts'
     and c.relname in ('linha_relatorio', 'composicao_relatorio', 'mapa_conta_efetivo', 'mapa_contas',
                       'saldo_linha_mensal', 'demonstrativo_mensal', 'balanco_mensal', 'dfc_mensal',
                       'dre_societaria_mensal', 'custo_incorrido_mensal', 'controle_dfc', 'conta_sem_mapa',
                       'empresa_resumo')
     and c.reloptions @> array['security_invoker=true']),
  13::bigint,
  'as treze views rodam como quem consulta'
);
select ok(
  has_table_privilege('authenticated', 'marts.balanco_mensal', 'select')
  and has_table_privilege('authenticated', 'marts.dfc_mensal', 'select')
  and has_table_privilege('authenticated', 'marts.controle_dfc', 'select')
  and has_table_privilege('authenticated', 'marts.empresa_resumo', 'select')
  and not has_table_privilege('anon', 'marts.demonstrativo_mensal', 'select')
  and not has_table_privilege('anon', 'marts.balanco_mensal', 'select')
  and not has_table_privilege('anon', 'marts.dfc_mensal', 'select')
  and not has_table_privilege('anon', 'marts.controle_dfc', 'select')
  and not has_table_privilege('anon', 'marts.empresa_resumo', 'select'),
  'usuário logado lê as views e anônimo não'
);
select ok(
  has_function_privilege('authenticated', 'marts.balanco(uuid, date, date, boolean)', 'execute')
  and has_function_privilege('authenticated', 'marts.dfc(uuid, date, date, boolean)', 'execute')
  and has_function_privilege('authenticated', 'marts.dre_societaria(uuid, date, date, boolean)', 'execute')
  and has_function_privilege('authenticated', 'marts.custo_incorrido(uuid, date, date, boolean)', 'execute')
  and not has_function_privilege('anon', 'marts.demonstrativo_contabil(text, uuid, date, date, boolean)', 'execute')
  and not has_function_privilege('anon', 'marts.balanco(uuid, date, date, boolean)', 'execute')
  and not has_function_privilege('public', 'marts.dfc(uuid, date, date, boolean)', 'execute'),
  'só o usuário logado chama as funções dos demonstrativos'
);
select ok(
  not (select bool_or(prosecdef) from pg_proc
       where oid in ('marts.demonstrativo_contabil(text, uuid, date, date, boolean)'::regprocedure,
                     'marts.balanco(uuid, date, date, boolean)'::regprocedure,
                     'marts.dfc(uuid, date, date, boolean)'::regprocedure,
                     'marts.dre_societaria(uuid, date, date, boolean)'::regprocedure,
                     'marts.custo_incorrido(uuid, date, date, boolean)'::regprocedure)),
  'as funções rodam com o papel de quem chama'
);
select is_empty(
  $$select table_name || '.' || column_name from information_schema.columns
    where table_schema = 'marts'
      and table_name in ('empresa_resumo', 'controle_dfc', 'balanco_mensal', 'dfc_mensal', 'demonstrativo_mensal')
      and column_name ~ '(^|_)(cnpj|cpf|email|telefone|renda|score|agencia)(_|$)'$$,
  'as views novas não guardam cnpj nem dado pessoal'
);
select ok(
  (select pg_get_constraintdef(oid) like '%catalogo%' from pg_constraint
   where conname = 'mapa_conta_linha_origem_check'),
  'a tradução do catálogo grava versão com origem própria'
);
select has_index('app', 'mapa_conta_linha', 'mapa_conta_linha_vigente_idx', 'índice da vigente do mapa');

select * from finish();
rollback;
