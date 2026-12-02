-- Catálogo de linhas no modelo da planilha da Moradas (ver docs/decisoes/0031): balanço, DRE nos subtotais do
-- CPC 51, DFC em cinco blocos que fecham no caixa, custo incorrido e as contas fora de relatório. Substitui o
-- catálogo do Spot e tira o Fontes e Usos de vez. As linhas de conta levam o rótulo da coluna "Linha Dashboard"
-- da aba TOTALIZADOR, porque a importação casa por rótulo e grupo; os grupos levam o rótulo do CPC.

-- A tradução dos mapas antigos fica registrada como versão própria, para a auditoria dizer de onde veio.
alter table app.mapa_conta_linha drop constraint mapa_conta_linha_origem_check;
alter table app.mapa_conta_linha
  add constraint mapa_conta_linha_origem_check check (origem in ('painel', 'importacao', 'demo', 'catalogo'));

drop function marts.fontes_usos(uuid, date, date, boolean);
drop function marts.dre_societaria(uuid, date, date, boolean);
drop function marts.custo_incorrido(uuid, date, date, boolean);
drop view marts.controle_fontes_usos;
drop view marts.fontes_usos_mensal;
drop view marts.empresa_resumo;

-- A mesma linha de conta aparece no balanço e na DFC, com pai diferente; o mapa guarda só o id. Linha de grupo
-- sem filha é linha do CPC que nenhuma conta usa hoje (Goodwill, IFRS 16): fica no catálogo e a tela a esconde.
-- Cada linha de conta vale para um grupo só; "Salários e Encargos" e "Transitório" juntam contas de dois grupos
-- na planilha e por isso viram duas linhas de mesmo rótulo, uma por grupo.
-- nivel é recuo de tela: 0 total, depois grupos e contas, até 3 no balanço.
create or replace view marts.linha_relatorio with (security_invoker = true) as
select demonstrativo, linha, rotulo, grupo_conta, ordem, tipo, pai, nivel
from (values
  ('balanco', 'ativo_circulante', 'ATIVO CIRCULANTE', null, 10, 'total', 'total_ativo', 0),
  ('balanco', 'grupo_caixa_equivalentes', 'Caixa e Equivalentes de Caixa', null, 11, 'grupo', 'ativo_circulante', 1),
  ('balanco', 'caixa_equivalentes', 'Caixa e Equivalentes de Caixa', '1', 12, 'conta', 'grupo_caixa_equivalentes', 2),
  ('balanco', 'grupo_aplicacoes_financeiras', 'Aplicações Financeiras', null, 13, 'grupo', 'ativo_circulante', 1),
  ('balanco', 'aplicacoes_financeiras', 'Aplicações Financeiras', '1', 14, 'conta', 'grupo_aplicacoes_financeiras', 2),
  ('balanco', 'grupo_contas_receber_clientes', 'Contas a Receber de Clientes', null, 15, 'grupo', 'ativo_circulante', 1),
  ('balanco', 'contas_receber_clientes', 'Contas a Receber de Clientes', '1', 16, 'conta', 'grupo_contas_receber_clientes', 2),
  ('balanco', 'ajustes_contas_receber', '(-) Ajustes Contas a Receber', '1', 17, 'conta', 'grupo_contas_receber_clientes', 2),
  ('balanco', 'grupo_tributos_recuperar_corrente', 'Tributos a Recuperar (Corrente)', null, 18, 'grupo', 'ativo_circulante', 1),
  ('balanco', 'grupo_outros_creditos', 'Outros Créditos', null, 19, 'grupo', 'ativo_circulante', 1),
  ('balanco', 'outras_contas_receber', 'Outras Contas a Receber', '1', 20, 'conta', 'grupo_outros_creditos', 2),
  ('balanco', 'grupo_estoques', 'Estoques', null, 21, 'grupo', 'ativo_circulante', 1),
  ('balanco', 'estoques', 'Estoques', '1', 22, 'conta', 'grupo_estoques', 2),
  ('balanco', 'ativo_nao_circulante', 'ATIVO NÃO CIRCULANTE', null, 30, 'total', 'total_ativo', 0),
  ('balanco', 'realizavel_longo_prazo', 'Realizável a Longo Prazo', null, 31, 'grupo', 'ativo_nao_circulante', 1),
  ('balanco', 'grupo_contas_receber_longo_prazo', 'Contas a Receber', null, 32, 'grupo', 'realizavel_longo_prazo', 2),
  ('balanco', 'grupo_depositos_judiciais', 'Depósitos Judiciais a LP', null, 33, 'grupo', 'realizavel_longo_prazo', 2),
  ('balanco', 'depositos_judiciais', 'Depósitos Judiciais', '1', 34, 'conta', 'grupo_depositos_judiciais', 3),
  ('balanco', 'grupo_mutuos_partes_relacionadas', 'Mútuos e Partes Relacionadas', null, 35, 'grupo', 'realizavel_longo_prazo', 2),
  ('balanco', 'emprestimos_mutuos_receber', 'Empréstimos e Mútuos a Receber', '1', 36, 'conta', 'grupo_mutuos_partes_relacionadas', 3),
  ('balanco', 'grupo_tributos_diferidos_ativos', 'Tributos Diferidos Ativos (CPC 32)', null, 37, 'grupo', 'realizavel_longo_prazo', 2),
  ('balanco', 'grupo_despesas_antecipadas', 'Despesas Antecipadas', null, 38, 'grupo', 'realizavel_longo_prazo', 2),
  ('balanco', 'despesas_diferidas', 'Despesas Diferidas', '1', 39, 'conta', 'grupo_despesas_antecipadas', 3),
  ('balanco', 'grupo_salarios_apropriar', 'Salários e Encargos a Apropriar', null, 40, 'grupo', 'realizavel_longo_prazo', 2),
  ('balanco', 'salarios_apropriar', 'Salários e Encargos a Apropriar', '1', 41, 'conta', 'grupo_salarios_apropriar', 3),
  ('balanco', 'salarios_apropriar_custo', 'Salários e Encargos a Apropriar', '5', 42, 'conta', 'grupo_salarios_apropriar', 3),
  ('balanco', 'grupo_salarios_apropriados', 'Salários e Encargos Apropriados', null, 43, 'grupo', 'realizavel_longo_prazo', 2),
  ('balanco', 'salarios_apropriados', 'Salários e Encargos Apropriados', '1', 44, 'conta', 'grupo_salarios_apropriados', 3),
  ('balanco', 'salarios_apropriados_custo', 'Salários e Encargos Apropriados', '5', 45, 'conta', 'grupo_salarios_apropriados', 3),
  ('balanco', 'grupo_impostos_recuperar', 'Impostos a Recuperar', null, 46, 'grupo', 'realizavel_longo_prazo', 2),
  ('balanco', 'impostos_recuperar', 'Impostos a Recuperar', '1', 47, 'conta', 'grupo_impostos_recuperar', 3),
  ('balanco', 'grupo_consorcios_contemplar', 'Consórcios a Contemplar', null, 48, 'grupo', 'realizavel_longo_prazo', 2),
  ('balanco', 'consorcios', 'Consórcios', '1', 49, 'conta', 'grupo_consorcios_contemplar', 3),
  ('balanco', 'grupo_pcld', '(-) Provisão para Créditos de Liquidação Duvidosa', null, 50, 'grupo', 'realizavel_longo_prazo', 2),
  ('balanco', 'pcld', '(-) Provisão para Créditos de Liquidação Duvidosa', '1', 51, 'conta', 'grupo_pcld', 3),
  ('balanco', 'grupo_ajuste_valor_presente', '(-) Ajuste a Valor Presente', null, 52, 'grupo', 'realizavel_longo_prazo', 2),
  ('balanco', 'ajuste_valor_presente', '(-) Ajuste a Valor Presente', '1', 53, 'conta', 'grupo_ajuste_valor_presente', 3),
  ('balanco', 'grupo_corretagem_apropriar', 'Despesas de Corretagem a Apropriar', null, 54, 'grupo', 'realizavel_longo_prazo', 2),
  ('balanco', 'corretagem_apropriar', 'Despesas de Corretagem a Apropriar', '1', 55, 'conta', 'grupo_corretagem_apropriar', 3),
  ('balanco', 'bloco_investimentos', 'Investimentos', null, 60, 'grupo', 'ativo_nao_circulante', 1),
  ('balanco', 'grupo_participacoes_coligadas', 'Participações em Coligadas e Controladas', null, 61, 'grupo', 'bloco_investimentos', 2),
  ('balanco', 'participacoes_outras_empresas', 'Participações em Outras Empresas', '1', 62, 'conta', 'grupo_participacoes_coligadas', 3),
  ('balanco', 'grupo_dividendos_receber', 'Dividendos a Receber', null, 63, 'grupo', 'bloco_investimentos', 2),
  ('balanco', 'dividendos_receber', 'Dividendos a Receber', '1', 64, 'conta', 'grupo_dividendos_receber', 3),
  ('balanco', 'grupo_propriedades_investimento', 'Propriedades para Investimento', null, 65, 'grupo', 'bloco_investimentos', 2),
  ('balanco', 'grupo_goodwill', 'Intangível: Ágio por Expectativa de Rentabilidade Futura (Goodwill)', null, 66, 'grupo', 'bloco_investimentos', 2),
  ('balanco', 'bloco_imobilizado', 'Imobilizado', null, 70, 'grupo', 'ativo_nao_circulante', 1),
  ('balanco', 'grupo_imobilizado_corporeo', 'Imobilizado Corpóreo (Terrenos, Edificações, Máquinas)', null, 71, 'grupo', 'bloco_imobilizado', 2),
  ('balanco', 'imobilizado', 'Imobilizado', '1', 72, 'conta', 'grupo_imobilizado_corporeo', 3),
  ('balanco', 'depreciacao_acumulada', 'Depreciação', '1', 73, 'conta', 'grupo_imobilizado_corporeo', 3),
  ('balanco', 'grupo_direito_uso', 'Ativos de Direito de Uso (CPC 06 / IFRS 16)', null, 74, 'grupo', 'bloco_imobilizado', 2),
  ('balanco', 'grupo_outros_intangiveis', 'Outros Ativos Intangíveis', null, 75, 'grupo', 'bloco_imobilizado', 2),
  ('balanco', 'total_ativo', 'TOTAL DO ATIVO', null, 80, 'total', null, 0),
  ('balanco', 'passivo_circulante', 'PASSIVO CIRCULANTE', null, 100, 'total', 'total_passivo_pl', 0),
  ('balanco', 'grupo_fornecedores', 'Fornecedores Nacionais e Estrangeiros', null, 101, 'grupo', 'passivo_circulante', 1),
  ('balanco', 'fornecedores', 'Fornecedores', '2', 102, 'conta', 'grupo_fornecedores', 2),
  ('balanco', 'grupo_emprestimos_curto_prazo', 'Empréstimos, Financiamentos e Debêntures (CP)', null, 103, 'grupo', 'passivo_circulante', 1),
  ('balanco', 'grupo_obrigacoes_terrenos', 'Obrigações por aquisição de terrenos', null, 104, 'grupo', 'passivo_circulante', 1),
  ('balanco', 'saldo_pagar_terreno', 'Saldo a Pagar de Terreno', '2', 105, 'conta', 'grupo_obrigacoes_terrenos', 2),
  ('balanco', 'grupo_arrendamento_curto_prazo', 'Passivos de Arrendamento (CP - CPC 06)', null, 106, 'grupo', 'passivo_circulante', 1),
  ('balanco', 'grupo_salarios_pagar', 'Salários, Encargos Sociais e Benefícios a Pagar', null, 107, 'grupo', 'passivo_circulante', 1),
  ('balanco', 'salarios_encargos_pagar', 'Salários e Encargos a Pagar', '2', 108, 'conta', 'grupo_salarios_pagar', 2),
  ('balanco', 'grupo_obrigacoes_fiscais', 'Obrigações Fiscais e Tributos a Recolher (CP)', null, 109, 'grupo', 'passivo_circulante', 1),
  ('balanco', 'impostos_taxas_pagar', 'Impostos e Taxas a Pagar', '2', 110, 'conta', 'grupo_obrigacoes_fiscais', 2),
  ('balanco', 'grupo_dividendos_jcp_pagar', 'Dividendos e Juros sobre Capital Próprio a Pagar', null, 111, 'grupo', 'passivo_circulante', 1),
  ('balanco', 'grupo_provisoes_curto_prazo', 'Provisões Operacionais e Trabalhistas (CP)', null, 112, 'grupo', 'passivo_circulante', 1),
  ('balanco', 'grupo_adiantamento_clientes', 'Adiantamento de Clientes', null, 113, 'grupo', 'passivo_circulante', 1),
  ('balanco', 'adiantamento_clientes', 'Adiantamento de Clientes', '2', 114, 'conta', 'grupo_adiantamento_clientes', 2),
  ('balanco', 'grupo_outras_contas_pagar', 'Outras Contas a Pagar', null, 115, 'grupo', 'passivo_circulante', 1),
  ('balanco', 'outras_contas_pagar', 'Outras Contas a Pagar', '2', 116, 'conta', 'grupo_outras_contas_pagar', 2),
  ('balanco', 'passivo_nao_circulante', 'PASSIVO NÃO CIRCULANTE', null, 120, 'total', 'total_passivo_pl', 0),
  ('balanco', 'grupo_financiamentos_longo_prazo', 'Financiamentos, Empréstimos e Debêntures (LP)', null, 121, 'grupo', 'passivo_nao_circulante', 1),
  ('balanco', 'emprestimos_bancarios', 'Empréstimos Bancários', '2', 122, 'conta', 'grupo_financiamentos_longo_prazo', 2),
  ('balanco', 'grupo_arrendamento_longo_prazo', 'Passivos de Arrendamento (LP - CPC 06)', null, 123, 'grupo', 'passivo_nao_circulante', 1),
  ('balanco', 'grupo_mutuos_partes_relacionadas_lp', 'Mútuos com Partes Relacionadas (LP)', null, 124, 'grupo', 'passivo_nao_circulante', 1),
  ('balanco', 'emprestimos_pagar_partes_relacionadas', 'Empréstimos a Pagar Partes Relacionadas', '2', 125, 'conta', 'grupo_mutuos_partes_relacionadas_lp', 2),
  ('balanco', 'grupo_tributos_diferidos_passivos', 'Tributos Diferidos Passivos (CPC 32)', null, 126, 'grupo', 'passivo_nao_circulante', 1),
  ('balanco', 'grupo_provisoes_riscos', 'Provisões para Riscos Cíveis, Trabalhistas e Fiscais', null, 127, 'grupo', 'passivo_nao_circulante', 1),
  ('balanco', 'grupo_consorcios_contemplados', 'Consórcios Contemplados a Pagar', null, 128, 'grupo', 'passivo_nao_circulante', 1),
  ('balanco', 'consorcios_contemplados_pagar', 'Consórcios Contemplados a Pagar', '2', 129, 'conta', 'grupo_consorcios_contemplados', 2),
  ('balanco', 'grupo_receita_diferida', 'Receita Diferida', null, 130, 'grupo', 'passivo_nao_circulante', 1),
  ('balanco', 'receita_diferida', 'Receita Diferida', '2', 131, 'conta', 'grupo_receita_diferida', 2),
  ('balanco', 'grupo_provisao_assistencia_tecnica', '(-) Provisão de Assistência Técnica', null, 132, 'grupo', 'passivo_nao_circulante', 1),
  ('balanco', 'provisao_assistencia_tecnica', 'Provisão de Assistência Técnica', '2', 133, 'conta', 'grupo_provisao_assistencia_tecnica', 2),
  ('balanco', 'patrimonio_liquido', 'PATRIMÔNIO LÍQUIDO', null, 140, 'total', 'total_passivo_pl', 0),
  ('balanco', 'grupo_capital_social', 'Capital Social Subscrito e Integralizado', null, 141, 'grupo', 'patrimonio_liquido', 1),
  ('balanco', 'aporte_capital', 'Aporte de Capital', '2', 142, 'conta', 'grupo_capital_social', 2),
  ('balanco', 'grupo_reservas_capital', 'Reservas de Capital', null, 143, 'grupo', 'patrimonio_liquido', 1),
  ('balanco', 'grupo_reservas_lucros', 'Reservas de Lucros', null, 144, 'grupo', 'patrimonio_liquido', 1),
  ('balanco', 'reserva_legal', 'Reserva Legal', '2', 145, 'conta', 'grupo_reservas_lucros', 2),
  ('balanco', 'grupo_acoes_tesouraria', 'Ações em Tesouraria', null, 146, 'grupo', 'patrimonio_liquido', 1),
  ('balanco', 'grupo_dividendos_pagar_ostensivos', 'Dividendos a Pagar à Sócios Ostensivos', null, 147, 'grupo', 'patrimonio_liquido', 1),
  ('balanco', 'dividendos_pagar_ostensivos', 'Dividendos a Pagar à Sócios Ostensivos', '2', 148, 'conta', 'grupo_dividendos_pagar_ostensivos', 2),
  ('balanco', 'grupo_dividendos_pagar_participantes', 'Dividendos a Pagar Sócios Participantes', null, 149, 'grupo', 'patrimonio_liquido', 1),
  ('balanco', 'dividendos_pagar_participantes', 'Dividendos a Pagar Sócios Participantes', '2', 150, 'conta', 'grupo_dividendos_pagar_participantes', 2),
  ('balanco', 'grupo_dividendos_pagos_participantes', '(-) Dividendos Pagos Sócios Participantes', null, 151, 'grupo', 'patrimonio_liquido', 1),
  ('balanco', 'dividendos_pagos_participantes', '(-) Dividendos Pagos Sócios Participantes', '2', 152, 'conta', 'grupo_dividendos_pagos_participantes', 2),
  ('balanco', 'grupo_lucros_acumulados', 'Distribuição e Ajustes em Lucros Acumulados', null, 153, 'grupo', 'patrimonio_liquido', 1),
  ('balanco', 'lucros_acumulados', 'Lucros Acumulados', '2', 154, 'conta', 'grupo_lucros_acumulados', 2),
  ('balanco', 'grupo_ajuste_exercicios_anteriores', 'Ajuste de Exercícios Anteriores', null, 155, 'grupo', 'patrimonio_liquido', 1),
  ('balanco', 'grupo_outros_resultados_abrangentes', 'Outros Resultados Abrangentes (DRA Acumulada)', null, 156, 'grupo', 'patrimonio_liquido', 1),
  ('balanco', 'grupo_lucro_exercicio', 'Lucro do Exercício Corrente', null, 157, 'grupo', 'patrimonio_liquido', 1),
  ('balanco', 'lucro_exercicio_corrente', 'Lucro do Exercício Corrente', '2', 158, 'conta', 'grupo_lucro_exercicio', 2),
  ('balanco', 'grupo_nao_controladores', 'Participação de Não Controladores', null, 159, 'grupo', 'patrimonio_liquido', 1),
  ('balanco', 'total_passivo_pl', 'TOTAL DO PASSIVO E PL', null, 160, 'total', null, 0),

  ('dre', 'receita_liquida', 'RECEITA LÍQUIDA DE VENDAS E SERVIÇOS', null, 10, 'grupo', 'lucro_bruto', 1),
  ('dre', 'vendas', 'Vendas', '3', 11, 'conta', 'receita_liquida', 2),
  ('dre', 'impostos_faturamento', '(-) Impostos s/faturamento', '3', 12, 'conta', 'receita_liquida', 2),
  ('dre', 'vendas_canceladas', 'Ganhos e Perdas em Vendas Canceladas', '3', 13, 'conta', 'receita_liquida', 2),
  ('dre', 'grupo_custo_vendas', '(-) CUSTO DOS PRODUTOS/SERVIÇOS VENDIDOS', null, 20, 'grupo', 'lucro_bruto', 1),
  ('dre', 'custo_unidades_vendidas', 'Custo das Unidades Vendidas', '4', 21, 'conta', 'grupo_custo_vendas', 2),
  ('dre', 'outros_custos', 'Outros Custos', '4', 22, 'conta', 'grupo_custo_vendas', 2),
  ('dre', 'custo_assistencia_tecnica', 'Provisão Assistência Técnica', '4', 23, 'conta', 'grupo_custo_vendas', 2),
  ('dre', 'juros_financiamento_obra', 'Juros s/Finactº da Obra', '4', 24, 'conta', 'grupo_custo_vendas', 2),
  ('dre', 'depreciacao_custo', 'Depreciação e amortização no custo', '4', 25, 'conta', 'grupo_custo_vendas', 2),
  ('dre', 'lucro_bruto', 'LUCRO BRUTO', null, 30, 'total', 'lucro_operacional', 0),
  ('dre', 'grupo_despesas_vendas', '(-) DESPESAS COM VENDAS', null, 40, 'grupo', 'lucro_operacional', 1),
  ('dre', 'corretagem', 'Desp. Vendas Corretagem Apropriadas', '4', 41, 'conta', 'grupo_despesas_vendas', 2),
  ('dre', 'publicidade', 'Desp. Vendas Publicidade', '4', 42, 'conta', 'grupo_despesas_vendas', 2),
  ('dre', 'grupo_despesas_gerais', '(-) DESPESAS GERAIS E ADMINISTRATIVAS', null, 50, 'grupo', 'lucro_operacional', 1),
  ('dre', 'despesas_administrativas', 'Despesas Administrativas', '4', 51, 'conta', 'grupo_despesas_gerais', 2),
  ('dre', 'taxa_administracao_central', 'Taxa de Administracao Central', '4', 52, 'conta', 'grupo_despesas_gerais', 2),
  ('dre', 'impostos_taxas', 'Impostos e Taxas', '4', 53, 'conta', 'grupo_despesas_gerais', 2),
  ('dre', 'depreciacao_amortizacao', 'Depreciação e amortização', '4', 54, 'conta', 'grupo_despesas_gerais', 2),
  ('dre', 'grupo_outras_operacionais', '(+/-) OUTRAS RECEITAS E DESPESAS OPERACIONAIS', null, 60, 'grupo', 'lucro_operacional', 1),
  ('dre', 'outras_receitas', 'Outras Receitas', '3', 61, 'conta', 'grupo_outras_operacionais', 2),
  ('dre', 'outras_despesas', 'Outras Despesas', '4', 62, 'conta', 'grupo_outras_operacionais', 2),
  ('dre', 'recuperacao_despesas', '(-) Recuperação de Despesas', '3', 63, 'conta', 'grupo_outras_operacionais', 2),
  ('dre', 'lucro_operacional', '(=) LUCRO OPERACIONAL', null, 70, 'total', 'lucro_antes_financiamento', 0),
  ('dre', 'grupo_equivalencia', '(+/-) RESULTADO DE EQUIVALÊNCIA PATRIMONIAL (COLIGADAS/JOINT VENTURES)', null, 80, 'grupo', 'lucro_antes_financiamento', 1),
  ('dre', 'receita_equivalencia', 'Receitas por Equivalência Patrimonial', '3', 81, 'conta', 'grupo_equivalencia', 2),
  ('dre', 'despesa_equivalencia', 'Despesas por Equivalência Patrimonial', '4', 82, 'conta', 'grupo_equivalencia', 2),
  ('dre', 'grupo_outros_ativos', '(+/-) RECEITAS DE APLICAÇÕES E DIVIDENDOS DE OUTROS ATIVOS', null, 90, 'grupo', 'lucro_antes_financiamento', 1),
  ('dre', 'receita_participacao', 'Receita Participação Outras Empresas', '3', 91, 'conta', 'grupo_outros_ativos', 2),
  ('dre', 'perda_participacao', '(-) Perda Participação Outras Empresas', '3', 92, 'conta', 'grupo_outros_ativos', 2),
  ('dre', 'lucro_antes_financiamento', '(=) LUCRO ANTES DE FINANCIAMENTO E TRIBUTOS', null, 100, 'total', 'lucro_antes_tributos', 0),
  ('dre', 'grupo_receitas_financeiras', '(+) RECEITAS FINANCEIRAS', null, 110, 'grupo', 'lucro_antes_tributos', 1),
  ('dre', 'receita_financeira', 'Receita Financeira', '3', 111, 'conta', 'grupo_receitas_financeiras', 2),
  ('dre', 'grupo_despesas_financeiras', '(-) DESPESAS FINANCEIRAS (JUROS SOBRE DÍVIDAS, VARIAÇÃO CAMBIAL)', null, 120, 'grupo', 'lucro_antes_tributos', 1),
  ('dre', 'despesa_financeira', 'Despesa Financeira', '3', 121, 'conta', 'grupo_despesas_financeiras', 2),
  ('dre', 'juros_passivos_financiamento', '(-) Juros Passivos Financiamento', '3', 122, 'conta', 'grupo_despesas_financeiras', 2),
  ('dre', 'lucro_antes_tributos', '(=) LUCRO ANTES DOS TRIBUTOS (LAIR / EBT)', null, 130, 'total', 'lucro_liquido', 0),
  ('dre', 'grupo_tributos_lucro', '(-) IRPJ E CSLL (CORRENTES E DIFERIDOS)', null, 140, 'grupo', 'lucro_liquido', 1),
  ('dre', 'irpj_csll', 'IRPJ & CSLL', '4', 141, 'conta', 'grupo_tributos_lucro', 2),
  ('dre', 'lucro_liquido', '(=) LUCRO LÍQUIDO DO EXERCÍCIO', null, 150, 'total', null, 0),

  ('dfc', 'dfc_lucros_acumulados', '1 - FONTES (+) Lucros Acumulados', null, 10, 'total', 'dfc_caixa_apurado', 0),
  ('dfc', 'grupo_dividendos_pagar_ostensivos', 'Dividendos a Pagar à Sócios Ostensivos', null, 11, 'grupo', 'dfc_lucros_acumulados', 1),
  ('dfc', 'dividendos_pagar_ostensivos', 'Dividendos a Pagar à Sócios Ostensivos', '2', 12, 'conta', 'grupo_dividendos_pagar_ostensivos', 2),
  ('dfc', 'grupo_dividendos_pagar_participantes', 'Dividendos a Pagar Sócios Participantes', null, 13, 'grupo', 'dfc_lucros_acumulados', 1),
  ('dfc', 'dividendos_pagar_participantes', 'Dividendos a Pagar Sócios Participantes', '2', 14, 'conta', 'grupo_dividendos_pagar_participantes', 2),
  ('dfc', 'grupo_lucros_acumulados', 'Distribuição e Ajustes em Lucros Acumulados', null, 15, 'grupo', 'dfc_lucros_acumulados', 1),
  ('dfc', 'lucros_acumulados', 'Lucros Acumulados', '2', 16, 'conta', 'grupo_lucros_acumulados', 2),
  ('dfc', 'grupo_reservas_lucros', 'Reservas de Lucros', null, 17, 'grupo', 'dfc_lucros_acumulados', 1),
  ('dfc', 'reserva_legal', 'Reserva Legal', '2', 18, 'conta', 'grupo_reservas_lucros', 2),
  ('dfc', 'grupo_lucro_exercicio', 'Lucro do Exercício Corrente', null, 19, 'grupo', 'dfc_lucros_acumulados', 1),
  ('dfc', 'lucro_exercicio_corrente', 'Lucro do Exercício Corrente', '2', 20, 'conta', 'grupo_lucro_exercicio', 2),
  ('dfc', 'grupo_ajuste_exercicios_anteriores', 'Ajuste de Exercícios Anteriores', null, 21, 'grupo', 'dfc_lucros_acumulados', 1),
  ('dfc', 'grupo_outros_resultados_abrangentes', 'Outros Resultados Abrangentes (DRA Acumulada)', null, 22, 'grupo', 'dfc_lucros_acumulados', 1),
  ('dfc', 'dfc_recursos_socios', '2 - FONTES (+) Recursos Tomados de Sócios', null, 30, 'total', 'dfc_caixa_apurado', 0),
  ('dfc', 'grupo_capital_social', 'Capital Social Subscrito e Integralizado', null, 31, 'grupo', 'dfc_recursos_socios', 1),
  ('dfc', 'aporte_capital', 'Aporte de Capital', '2', 32, 'conta', 'grupo_capital_social', 2),
  ('dfc', 'grupo_mutuos_partes_relacionadas_lp', 'Mútuos com Partes Relacionadas (LP)', null, 33, 'grupo', 'dfc_recursos_socios', 1),
  ('dfc', 'emprestimos_pagar_partes_relacionadas', 'Empréstimos a Pagar Partes Relacionadas', '2', 34, 'conta', 'grupo_mutuos_partes_relacionadas_lp', 2),
  ('dfc', 'grupo_mutuos_partes_relacionadas', 'Mútuos e Partes Relacionadas', null, 35, 'grupo', 'dfc_recursos_socios', 1),
  ('dfc', 'emprestimos_mutuos_receber', 'Empréstimos e Mútuos a Receber', '1', 36, 'conta', 'grupo_mutuos_partes_relacionadas', 2),
  ('dfc', 'grupo_dividendos_pagos_participantes', '(-) Dividendos Pagos Sócios Participantes', null, 37, 'grupo', 'dfc_recursos_socios', 1),
  ('dfc', 'dividendos_pagos_participantes', '(-) Dividendos Pagos Sócios Participantes', '2', 38, 'conta', 'grupo_dividendos_pagos_participantes', 2),
  ('dfc', 'grupo_reservas_capital', 'Reservas de Capital', null, 39, 'grupo', 'dfc_recursos_socios', 1),
  ('dfc', 'grupo_acoes_tesouraria', 'Ações em Tesouraria', null, 40, 'grupo', 'dfc_recursos_socios', 1),
  ('dfc', 'grupo_nao_controladores', 'Participação de Não Controladores', null, 41, 'grupo', 'dfc_recursos_socios', 1),
  ('dfc', 'dfc_recursos_terceiros', '3 - FONTES (+) Recursos Tomados de Terceiros', null, 50, 'total', 'dfc_caixa_apurado', 0),
  ('dfc', 'grupo_adiantamento_clientes', 'Adiantamento de Clientes', null, 51, 'grupo', 'dfc_recursos_terceiros', 1),
  ('dfc', 'adiantamento_clientes', 'Adiantamento de Clientes', '2', 52, 'conta', 'grupo_adiantamento_clientes', 2),
  ('dfc', 'grupo_credores_diversos', 'Credores Diversos', null, 53, 'grupo', 'dfc_recursos_terceiros', 1),
  ('dfc', 'grupo_financiamentos_longo_prazo', 'Financiamentos, Empréstimos e Debêntures (LP)', null, 54, 'grupo', 'dfc_recursos_terceiros', 1),
  ('dfc', 'emprestimos_bancarios', 'Empréstimos Bancários', '2', 55, 'conta', 'grupo_financiamentos_longo_prazo', 2),
  ('dfc', 'grupo_fornecedores', 'Fornecedores Nacionais e Estrangeiros', null, 56, 'grupo', 'dfc_recursos_terceiros', 1),
  ('dfc', 'fornecedores', 'Fornecedores', '2', 57, 'conta', 'grupo_fornecedores', 2),
  ('dfc', 'grupo_obrigacoes_fiscais', 'Obrigações Fiscais e Tributos a Recolher (CP)', null, 58, 'grupo', 'dfc_recursos_terceiros', 1),
  ('dfc', 'impostos_taxas_pagar', 'Impostos e Taxas a Pagar', '2', 59, 'conta', 'grupo_obrigacoes_fiscais', 2),
  ('dfc', 'grupo_outras_contas_pagar', 'Outras Contas a Pagar', null, 60, 'grupo', 'dfc_recursos_terceiros', 1),
  ('dfc', 'outras_contas_pagar', 'Outras Contas a Pagar', '2', 61, 'conta', 'grupo_outras_contas_pagar', 2),
  ('dfc', 'grupo_salarios_pagar', 'Salários, Encargos Sociais e Benefícios a Pagar', null, 62, 'grupo', 'dfc_recursos_terceiros', 1),
  ('dfc', 'salarios_encargos_pagar', 'Salários e Encargos a Pagar', '2', 63, 'conta', 'grupo_salarios_pagar', 2),
  ('dfc', 'grupo_consorcios_contemplados', 'Consórcios Contemplados a Pagar', null, 64, 'grupo', 'dfc_recursos_terceiros', 1),
  ('dfc', 'consorcios_contemplados_pagar', 'Consórcios Contemplados a Pagar', '2', 65, 'conta', 'grupo_consorcios_contemplados', 2),
  ('dfc', 'grupo_obrigacoes_terrenos', 'Obrigações por aquisição de terrenos', null, 66, 'grupo', 'dfc_recursos_terceiros', 1),
  ('dfc', 'saldo_pagar_terreno', 'Saldo a Pagar de Terreno', '2', 67, 'conta', 'grupo_obrigacoes_terrenos', 2),
  ('dfc', 'grupo_receita_diferida', 'Receita Diferida', null, 68, 'grupo', 'dfc_recursos_terceiros', 1),
  ('dfc', 'receita_diferida', 'Receita Diferida', '2', 69, 'conta', 'grupo_receita_diferida', 2),
  ('dfc', 'grupo_emprestimos_curto_prazo', 'Empréstimos, Financiamentos e Debêntures (CP)', null, 70, 'grupo', 'dfc_recursos_terceiros', 1),
  ('dfc', 'grupo_arrendamento_curto_prazo', 'Passivos de Arrendamento (CP - CPC 06)', null, 71, 'grupo', 'dfc_recursos_terceiros', 1),
  ('dfc', 'grupo_arrendamento_longo_prazo', 'Passivos de Arrendamento (LP - CPC 06)', null, 72, 'grupo', 'dfc_recursos_terceiros', 1),
  ('dfc', 'grupo_dividendos_jcp_pagar', 'Dividendos e Juros sobre Capital Próprio a Pagar', null, 73, 'grupo', 'dfc_recursos_terceiros', 1),
  ('dfc', 'grupo_provisoes_curto_prazo', 'Provisões Operacionais e Trabalhistas (CP)', null, 74, 'grupo', 'dfc_recursos_terceiros', 1),
  ('dfc', 'grupo_tributos_diferidos_passivos', 'Tributos Diferidos Passivos (CPC 32)', null, 75, 'grupo', 'dfc_recursos_terceiros', 1),
  ('dfc', 'grupo_provisoes_riscos', 'Provisões para Riscos Cíveis, Trabalhistas e Fiscais', null, 76, 'grupo', 'dfc_recursos_terceiros', 1),
  ('dfc', 'dfc_recursos_aplicados', '4 - USOS (-) Recursos Aplicados a Retornar', null, 80, 'total', 'dfc_caixa_apurado', 0),
  ('dfc', 'grupo_outros_creditos', 'Outros Créditos', null, 81, 'grupo', 'dfc_recursos_aplicados', 1),
  ('dfc', 'outras_contas_receber', 'Outras Contas a Receber', '1', 82, 'conta', 'grupo_outros_creditos', 2),
  ('dfc', 'grupo_contas_receber_clientes', 'Contas a Receber de Clientes', null, 83, 'grupo', 'dfc_recursos_aplicados', 1),
  ('dfc', 'contas_receber_clientes', 'Contas a Receber de Clientes', '1', 84, 'conta', 'grupo_contas_receber_clientes', 2),
  ('dfc', 'ajustes_contas_receber', '(-) Ajustes Contas a Receber', '1', 85, 'conta', 'grupo_contas_receber_clientes', 2),
  ('dfc', 'grupo_estoques', 'Estoques', null, 86, 'grupo', 'dfc_recursos_aplicados', 1),
  ('dfc', 'estoques', 'Estoques', '1', 87, 'conta', 'grupo_estoques', 2),
  ('dfc', 'grupo_imobilizado_corporeo', 'Imobilizado Corpóreo (Terrenos, Edificações, Máquinas)', null, 88, 'grupo', 'dfc_recursos_aplicados', 1),
  ('dfc', 'imobilizado', 'Imobilizado', '1', 89, 'conta', 'grupo_imobilizado_corporeo', 2),
  ('dfc', 'depreciacao_acumulada', 'Depreciação', '1', 90, 'conta', 'grupo_imobilizado_corporeo', 2),
  ('dfc', 'grupo_impostos_recuperar', 'Impostos a Recuperar', null, 91, 'grupo', 'dfc_recursos_aplicados', 1),
  ('dfc', 'impostos_recuperar', 'Impostos a Recuperar', '1', 92, 'conta', 'grupo_impostos_recuperar', 2),
  ('dfc', 'grupo_salarios_apropriar', 'Salários e Encargos a Apropriar', null, 93, 'grupo', 'dfc_recursos_aplicados', 1),
  ('dfc', 'salarios_apropriar', 'Salários e Encargos a Apropriar', '1', 94, 'conta', 'grupo_salarios_apropriar', 2),
  ('dfc', 'salarios_apropriar_custo', 'Salários e Encargos a Apropriar', '5', 95, 'conta', 'grupo_salarios_apropriar', 2),
  ('dfc', 'grupo_salarios_apropriados', 'Salários e Encargos Apropriados', null, 96, 'grupo', 'dfc_recursos_aplicados', 1),
  ('dfc', 'salarios_apropriados', 'Salários e Encargos Apropriados', '1', 97, 'conta', 'grupo_salarios_apropriados', 2),
  ('dfc', 'salarios_apropriados_custo', 'Salários e Encargos Apropriados', '5', 98, 'conta', 'grupo_salarios_apropriados', 2),
  ('dfc', 'grupo_depositos_judiciais', 'Depósitos Judiciais a LP', null, 99, 'grupo', 'dfc_recursos_aplicados', 1),
  ('dfc', 'depositos_judiciais', 'Depósitos Judiciais', '1', 100, 'conta', 'grupo_depositos_judiciais', 2),
  ('dfc', 'grupo_consorcios_contemplar', 'Consórcios a Contemplar', null, 101, 'grupo', 'dfc_recursos_aplicados', 1),
  ('dfc', 'consorcios', 'Consórcios', '1', 102, 'conta', 'grupo_consorcios_contemplar', 2),
  ('dfc', 'grupo_pcld', '(-) Provisão para Créditos de Liquidação Duvidosa', null, 103, 'grupo', 'dfc_recursos_aplicados', 1),
  ('dfc', 'pcld', '(-) Provisão para Créditos de Liquidação Duvidosa', '1', 104, 'conta', 'grupo_pcld', 2),
  ('dfc', 'grupo_ajuste_valor_presente', '(-) Ajuste a Valor Presente', null, 105, 'grupo', 'dfc_recursos_aplicados', 1),
  ('dfc', 'ajuste_valor_presente', '(-) Ajuste a Valor Presente', '1', 106, 'conta', 'grupo_ajuste_valor_presente', 2),
  ('dfc', 'grupo_participacoes_coligadas', 'Participações em Coligadas e Controladas', null, 107, 'grupo', 'dfc_recursos_aplicados', 1),
  ('dfc', 'participacoes_outras_empresas', 'Participações em Outras Empresas', '1', 108, 'conta', 'grupo_participacoes_coligadas', 2),
  ('dfc', 'grupo_dividendos_receber', 'Dividendos a Receber', null, 109, 'grupo', 'dfc_recursos_aplicados', 1),
  ('dfc', 'dividendos_receber', 'Dividendos a Receber', '1', 110, 'conta', 'grupo_dividendos_receber', 2),
  ('dfc', 'grupo_tributos_recuperar_corrente', 'Tributos a Recuperar (Corrente)', null, 111, 'grupo', 'dfc_recursos_aplicados', 1),
  ('dfc', 'grupo_contas_receber_longo_prazo', 'Contas a Receber', null, 112, 'grupo', 'dfc_recursos_aplicados', 1),
  ('dfc', 'grupo_tributos_diferidos_ativos', 'Tributos Diferidos Ativos (CPC 32)', null, 113, 'grupo', 'dfc_recursos_aplicados', 1),
  ('dfc', 'grupo_propriedades_investimento', 'Propriedades para Investimento', null, 114, 'grupo', 'dfc_recursos_aplicados', 1),
  ('dfc', 'grupo_goodwill', 'Intangível: Ágio por Expectativa de Rentabilidade Futura (Goodwill)', null, 115, 'grupo', 'dfc_recursos_aplicados', 1),
  ('dfc', 'grupo_direito_uso', 'Ativos de Direito de Uso (CPC 06 / IFRS 16)', null, 116, 'grupo', 'dfc_recursos_aplicados', 1),
  ('dfc', 'grupo_outros_intangiveis', 'Outros Ativos Intangíveis', null, 117, 'grupo', 'dfc_recursos_aplicados', 1),
  ('dfc', 'dfc_despesas_antecipadas', '5 - USOS (-) Despesas Antecipadas', null, 120, 'total', 'dfc_caixa_apurado', 0),
  ('dfc', 'grupo_corretagem_apropriar', 'Despesas de Corretagem a Apropriar', null, 121, 'grupo', 'dfc_despesas_antecipadas', 1),
  ('dfc', 'corretagem_apropriar', 'Despesas de Corretagem a Apropriar', '1', 122, 'conta', 'grupo_corretagem_apropriar', 2),
  ('dfc', 'grupo_provisao_assistencia_tecnica', '(-) Provisão de Assistência Técnica', null, 123, 'grupo', 'dfc_despesas_antecipadas', 1),
  ('dfc', 'provisao_assistencia_tecnica', 'Provisão de Assistência Técnica', '2', 124, 'conta', 'grupo_provisao_assistencia_tecnica', 2),
  ('dfc', 'grupo_despesas_antecipadas', 'Despesas Antecipadas', null, 125, 'grupo', 'dfc_despesas_antecipadas', 1),
  ('dfc', 'despesas_diferidas', 'Despesas Diferidas', '1', 126, 'conta', 'grupo_despesas_antecipadas', 2),
  ('dfc', 'dfc_caixa_apurado', '6 = (1+2+3-4-5) CAIXA E EQUIVALENTES DE CAIXA', null, 130, 'total', null, 0),
  ('dfc', 'dfc_caixa', 'CAIXA E EQUIVALENTES DE CAIXA NO BALANÇO', null, 140, 'total', null, 0),
  ('dfc', 'caixa_equivalentes', 'Caixa e Equivalentes de Caixa', '1', 141, 'conta', 'dfc_caixa', 1),
  ('dfc', 'aplicacoes_financeiras', 'Aplicações Financeiras', '1', 142, 'conta', 'dfc_caixa', 1),

  ('custo_incorrido', 'transferencia_custo_vendas_estoque', '(-) TRANSFERÊNCIA CUSTO DAS VENDAS/ESTOQUE', null, 10, 'total', null, 0),
  ('custo_incorrido', 'custo_unidades_vendidas', 'Custo das Unidades Vendidas', '4', 11, 'conta', 'transferencia_custo_vendas_estoque', 1),
  ('custo_incorrido', 'estoques', 'Estoques', '1', 12, 'conta', 'transferencia_custo_vendas_estoque', 1),
  ('custo_incorrido', 'custo_incorrido', 'CUSTO INCORRIDO', null, 20, 'total', null, 0),
  ('custo_incorrido', 'custo_terreno', 'Custo Terreno', '5', 21, 'conta', 'custo_incorrido', 1),
  ('custo_incorrido', 'custo_projetos', 'Custo Projeto', '5', 22, 'conta', 'custo_incorrido', 1),
  ('custo_incorrido', 'custo_legalizacao', 'Custo Licenciamento', '5', 23, 'conta', 'custo_incorrido', 1),
  ('custo_incorrido', 'grupo_custo_construcao', 'Custo de Construção', null, 30, 'grupo', 'custo_incorrido', 1),
  ('custo_incorrido', 'custo_materiais', 'Custo Materiais', '5', 31, 'conta', 'grupo_custo_construcao', 2),
  ('custo_incorrido', 'custo_servicos_terceiros', 'Custo Serviços Terceiros', '5', 32, 'conta', 'grupo_custo_construcao', 2),
  ('custo_incorrido', 'custo_mao_obra', 'Custo Mão de Obra', '5', 33, 'conta', 'grupo_custo_construcao', 2),
  ('custo_incorrido', 'custos_gerais_obra', 'Custos Gerais de Obra', '5', 34, 'conta', 'grupo_custo_construcao', 2),
  ('custo_incorrido', 'pct_levado_ao_resultado', '% do custo incorrido levado ao resultado', null, 40, 'indicador', null, 0),

  ('fora', 'transitorio', 'Transitório', '5', 10, 'conta', null, 1),
  ('fora', 'transitorio_apuracao', 'Transitório', '6', 20, 'conta', null, 1)
) as l (demonstrativo, linha, rotulo, grupo_conta, ordem, tipo, pai, nivel);

-- De-para dos ids que saíram do catálogo. Nulo quando não há linha de mesmo sentido: a conta volta a herdar do
-- prefixo ou cai em "contas a classificar", em vez de ir para uma linha por palpite. Id que continua no catálogo
-- com o mesmo sentido, como fornecedores, fica sem tradução.
create temporary table traducao_linha (antiga text primary key, nova text) on commit drop;
insert into traducao_linha (antiga, nova) values
  ('dividendos_pagar', null), ('resultado_diferido', 'receita_diferida'), ('impostos_pagar', 'impostos_taxas_pagar'),
  ('obrigacoes_terreno', 'saldo_pagar_terreno'), ('salarios_pagar', 'salarios_encargos_pagar'),
  ('taxa_administracao_pagar', null), ('receber_incorporacao', 'contas_receber_clientes'),
  ('receber_ajustes_pdd', 'ajustes_contas_receber'), ('receber_cartao', 'outras_contas_receber'),
  ('receber_outras_atividades', 'outras_contas_receber'), ('taxa_administracao_receber', null),
  ('estoque_imoveis_construcao', 'estoques'), ('estoque_almoxarifado', 'estoques'), ('estoque_projetos', 'estoques'),
  ('adiantamentos_terceiros', 'outras_contas_receber'), ('corretagem_apropriada', 'corretagem_apropriar'),
  ('marketing_institucional', 'despesas_diferidas'), ('seguro_apropriar', 'despesas_diferidas'),
  ('capital_especial', 'aporte_capital'), ('mutuo_pagar', 'emprestimos_pagar_partes_relacionadas'),
  ('mutuo_receber', 'emprestimos_mutuos_receber'), ('equivalencia_patrimonial', 'participacoes_outras_empresas'),
  ('participacoes_spe', 'participacoes_outras_empresas'), ('aplicacoes_longo_prazo', null),
  ('bancos', 'caixa_equivalentes'), ('caixa', 'caixa_equivalentes'),
  ('receita_vendas_incorporacao', 'vendas'), ('juros_tabela_price', 'vendas'), ('ganho_distrato', 'vendas_canceladas'),
  ('receita_servicos', 'outras_receitas'), ('impostos_vendas', 'impostos_faturamento'),
  ('perdas_vendas_canceladas', 'vendas_canceladas'), ('vendas_canceladas_abatimentos', 'vendas_canceladas'),
  ('custo_venda_terreno', 'outros_custos'), ('sentencas', 'despesas_administrativas'),
  ('servicos_terceiros_despesa', 'despesas_administrativas'), ('despesas_tributarias', 'impostos_taxas'),
  ('depreciacao', 'depreciacao_amortizacao'), ('despesas_financeiras', 'despesa_financeira'),
  ('receitas_financeiras', 'receita_financeira'),
  ('materiais_aplicados', 'custo_materiais'), ('salarios_proventos', 'custo_mao_obra'),
  ('encargos_sociais', 'custo_mao_obra'), ('encargos_complementares', 'custo_mao_obra'),
  ('servicos_terceiros_obra', 'custo_servicos_terceiros'), ('gastos_gerais_obra', 'custos_gerais_obra'),
  ('apropriacao_mao_obra', null), ('transferencia_custo_estoque', 'transitorio'),
  ('apuracao_resultado', 'transitorio_apuracao'), ('saldo_abertura', 'transitorio_apuracao');

-- Uma versão nova por mapa vigente que aponta para id antigo; o gatilho confere o grupo de cada linha nova.
-- O(mapeamentos vigentes), com o índice (tenant_id, conta, id desc).
insert into app.mapa_conta_linha (tenant_id, conta, linha, origem)
select v.tenant_id, v.conta, t.nova, 'catalogo'
from (
  select distinct on (tenant_id, conta) tenant_id, conta, linha
  from app.mapa_conta_linha
  order by tenant_id, conta, id desc
) v
join traducao_linha t on t.antiga = v.linha
where not exists (select 1 from marts.linha_relatorio l where l.linha = v.linha and l.tipo = 'conta')
order by v.tenant_id, v.conta;

do $$
declare
  v_orfaos text;
begin
  select string_agg(distinct v.linha, ', ') into v_orfaos
  from (
    select distinct on (tenant_id, conta) linha
    from app.mapa_conta_linha
    order by tenant_id, conta, id desc
  ) v
  where v.linha is not null
    and not exists (select 1 from marts.linha_relatorio l where l.linha = v.linha and l.tipo = 'conta');
  if v_orfaos is not null then
    raise exception 'mapa vigente com linha fora do catálogo: %', v_orfaos;
  end if;
end $$;

-- Sinal por demonstrativo, sobre o saldo com devedor positivo, todos na passagem com zeramento salvo a DRE e o
-- custo do grupo 5:
--   balanço: débito menos crédito no lado do ativo, crédito menos débito no passivo e PL;
--   DFC: crédito menos débito em tudo, salvo o bloco do caixa no balanço. Uso de recurso sai negativo e o caixa
--     apurado é a soma direta dos cinco blocos;
--   DRE: crédito menos débito, sem zeramento;
--   custo: débito menos crédito, sem zeramento; os estoques, com zeramento.
-- contas é quantas analíticas da empresa caem na linha no mês, para a tela esconder linha sem conta.
-- O(linhas de saldo) com hash join no mapa efetivo e no catálogo.
create or replace view marts.saldo_linha_mensal with (security_invoker = true) as
with lado_ativo as (
  select componente as linha
  from marts.composicao_relatorio
  where demonstrativo = 'balanco' and total = 'total_ativo'
)
select s.tenant_id, s.empresa_id, s.competencia, l.demonstrativo, l.linha,
  sum(case l.demonstrativo
        when 'balanco' then case when a.linha is not null then 1 else -1 end * (s.debito - s.credito)
        when 'dfc' then case when l.pai = 'dfc_caixa' then 1 else -1 end * (s.debito - s.credito)
        when 'dre' then s.credito_sem_zeramento - s.debito_sem_zeramento
        when 'custo_incorrido' then case when l.linha = 'estoques'
                                         then s.debito - s.credito
                                         else s.debito_sem_zeramento - s.credito_sem_zeramento end
      end) as valor_mes,
  sum(case l.demonstrativo
        when 'balanco' then case when a.linha is not null then 1 else -1 end * s.saldo_final
        when 'dfc' then case when l.pai = 'dfc_caixa' then 1 else -1 end * s.saldo_final
        when 'dre' then -s.saldo_final_sem_zeramento
        when 'custo_incorrido' then case when l.linha = 'estoques'
                                         then s.saldo_final
                                         else s.saldo_final_sem_zeramento end
      end) as valor_acumulado,
  count(*)::integer as contas
from staging.saldo_contabil_empresa_mensal s
join marts.mapa_conta_efetivo m
  on m.tenant_id = s.tenant_id and m.empresa_id = s.empresa_id and m.conta = s.conta
join marts.linha_relatorio l
  on l.linha = m.linha and l.tipo = 'conta' and l.demonstrativo in ('balanco', 'dfc', 'dre', 'custo_incorrido')
left join lado_ativo a on l.demonstrativo = 'balanco' and a.linha = l.linha
group by s.tenant_id, s.empresa_id, s.competencia, l.demonstrativo, l.linha;

-- Uma linha por empresa, mês e linha de cada demonstrativo, com todas as linhas presentes (zero quando nada
-- mapeado). Total e grupo já somam as contas: não somar com elas. As views de cada demonstrativo filtram esta.
-- O(meses x linhas do catálogo) sobre saldo_linha_mensal.
create view marts.demonstrativo_mensal with (security_invoker = true) as
with mes as (
  select distinct tenant_id, empresa_id, competencia
  from staging.saldo_contabil_empresa_mensal
)
select m.tenant_id, m.empresa_id, e.nome as empresa, m.competencia, l.demonstrativo,
  l.linha, l.rotulo, l.ordem, l.tipo, l.nivel,
  round(coalesce(sum(v.valor_mes), 0), 2) as valor_mes,
  round(coalesce(sum(v.valor_acumulado), 0), 2) as valor_acumulado,
  coalesce(sum(v.contas), 0)::integer as contas
from mes m
join app.empresa e on e.id = m.empresa_id and e.tenant_id = m.tenant_id
cross join marts.linha_relatorio l
left join marts.composicao_relatorio c on c.demonstrativo = l.demonstrativo and c.total = l.linha
left join marts.saldo_linha_mensal v
  on v.tenant_id = m.tenant_id and v.empresa_id = m.empresa_id and v.competencia = m.competencia
 and v.demonstrativo = l.demonstrativo and v.linha = c.componente
where l.demonstrativo in ('balanco', 'dfc', 'dre', 'custo_incorrido') and l.tipo <> 'indicador'
group by m.tenant_id, m.empresa_id, e.nome, m.competencia, l.demonstrativo, l.linha, l.rotulo, l.ordem, l.tipo, l.nivel;

create view marts.balanco_mensal with (security_invoker = true) as
select tenant_id, empresa_id, empresa, competencia, linha, rotulo, ordem, tipo, nivel, valor_mes, valor_acumulado, contas
from marts.demonstrativo_mensal
where demonstrativo = 'balanco';

create view marts.dfc_mensal with (security_invoker = true) as
select tenant_id, empresa_id, empresa, competencia, linha, rotulo, ordem, tipo, nivel, valor_mes, valor_acumulado, contas
from marts.demonstrativo_mensal
where demonstrativo = 'dfc';

create or replace view marts.dre_societaria_mensal with (security_invoker = true) as
select tenant_id, empresa_id, empresa, competencia, linha, rotulo, ordem, tipo, nivel, valor_mes, valor_acumulado, contas
from marts.demonstrativo_mensal
where demonstrativo = 'dre';

create or replace view marts.custo_incorrido_mensal with (security_invoker = true) as
select tenant_id, empresa_id, empresa, competencia, linha, rotulo, ordem, tipo, nivel, valor_mes, valor_acumulado, contas
from marts.demonstrativo_mensal
where demonstrativo = 'custo_incorrido';

revoke all on marts.demonstrativo_mensal, marts.balanco_mensal, marts.dfc_mensal from public, anon;
grant select on marts.demonstrativo_mensal, marts.balanco_mensal, marts.dfc_mensal to authenticated;

-- Um demonstrativo inteiro, na ordem do catálogo, para uma empresa e um intervalo. Acumulado ignora p_inicio e
-- usa o último mês carregado até p_fim; período soma os meses entre os dois. contas é o máximo do intervalo.
-- Empresa que o usuário não enxerga devolve zero linhas. O(meses no intervalo x linhas) por chamada.
-- Os dois CTEs ficam materializados: inlinados, o plano genérico refaz o valor de cada linha para cada total
-- da composição e a chamada passa de 9 s na demo.
create function marts.demonstrativo_contabil(p_demonstrativo text, p_empresa uuid, p_inicio date, p_fim date, p_acumulado boolean)
returns table (ordem integer, linha text, rotulo text, tipo text, nivel integer, valor numeric, contas integer)
language sql stable security invoker set search_path = '' as $$
  with fim as materialized (
    select max(s.competencia) as competencia
    from staging.saldo_contabil_empresa_mensal s
    where s.empresa_id = p_empresa and s.competencia <= date_trunc('month', p_fim)::date
  ), valor as materialized (
    select v.linha, sum(case when p_acumulado then v.valor_acumulado else v.valor_mes end) as valor,
      max(v.contas) as contas
    from marts.saldo_linha_mensal v, fim
    where v.empresa_id = p_empresa and v.demonstrativo = p_demonstrativo
      and case when p_acumulado then v.competencia = fim.competencia
               else v.competencia between date_trunc('month', p_inicio)::date and date_trunc('month', p_fim)::date end
    group by v.linha
  )
  select l.ordem, l.linha, l.rotulo, l.tipo, l.nivel,
    round(coalesce(sum(va.valor), 0), 2) as valor,
    coalesce(sum(va.contas), 0)::integer as contas
  from marts.linha_relatorio l
  left join marts.composicao_relatorio c on c.demonstrativo = l.demonstrativo and c.total = l.linha
  left join valor va on va.linha = c.componente
  where l.demonstrativo = p_demonstrativo and l.tipo <> 'indicador'
    and exists (select 1 from app.empresa e where e.id = p_empresa)
  group by l.ordem, l.linha, l.rotulo, l.tipo, l.nivel
  order by l.ordem
$$;

create function marts.balanco(p_empresa uuid, p_inicio date, p_fim date, p_acumulado boolean)
returns table (ordem integer, linha text, rotulo text, tipo text, nivel integer, valor numeric, contas integer)
language sql stable security invoker set search_path = '' as $$
  select * from marts.demonstrativo_contabil('balanco', p_empresa, p_inicio, p_fim, p_acumulado)
$$;

create function marts.dfc(p_empresa uuid, p_inicio date, p_fim date, p_acumulado boolean)
returns table (ordem integer, linha text, rotulo text, tipo text, nivel integer, valor numeric, contas integer)
language sql stable security invoker set search_path = '' as $$
  select * from marts.demonstrativo_contabil('dfc', p_empresa, p_inicio, p_fim, p_acumulado)
$$;

create function marts.dre_societaria(p_empresa uuid, p_inicio date, p_fim date, p_acumulado boolean)
returns table (ordem integer, linha text, rotulo text, tipo text, nivel integer, valor numeric, contas integer,
               pct_receita_liquida numeric)
language sql stable security invoker set search_path = '' as $$
  select d.ordem, d.linha, d.rotulo, d.tipo, d.nivel, d.valor, d.contas,
    round(d.valor / nullif(max(d.valor) filter (where d.linha = 'receita_liquida') over (), 0), 4)
  from marts.demonstrativo_contabil('dre', p_empresa, p_inicio, p_fim, p_acumulado) d
  order by d.ordem
$$;

-- pct_levado_ao_resultado é o custo das unidades vendidas sobre o custo incorrido (não é POC): o valor é a razão
-- e pct_custo_incorrido fica nulo. Não há taxa de encargos: o modelo da Moradas não separa salário de encargo.
create function marts.custo_incorrido(p_empresa uuid, p_inicio date, p_fim date, p_acumulado boolean)
returns table (ordem integer, linha text, rotulo text, tipo text, nivel integer, valor numeric, contas integer,
               pct_custo_incorrido numeric)
language sql stable security invoker set search_path = '' as $$
  with demonstrativo as (
    select * from marts.demonstrativo_contabil('custo_incorrido', p_empresa, p_inicio, p_fim, p_acumulado)
  ), base as (
    select
      max(valor) filter (where linha = 'custo_incorrido') as custo_incorrido,
      max(valor) filter (where linha = 'custo_unidades_vendidas') as custo_unidades_vendidas
    from demonstrativo
  ), linhas as (
    select d.ordem, d.linha, d.rotulo, d.tipo, d.nivel, d.valor, d.contas,
      round(d.valor / nullif(b.custo_incorrido, 0), 4) as pct_custo_incorrido
    from demonstrativo d cross join base b
    union all
    select l.ordem, l.linha, l.rotulo, l.tipo, l.nivel,
      round(b.custo_unidades_vendidas / nullif(b.custo_incorrido, 0), 4), 0, null::numeric
    from marts.linha_relatorio l cross join base b
    where l.demonstrativo = 'custo_incorrido' and l.linha = 'pct_levado_ao_resultado'
      and exists (select 1 from demonstrativo)
  )
  select ordem, linha, rotulo, tipo, nivel, valor, contas, pct_custo_incorrido
  from linhas
  order by ordem
$$;

revoke execute on function
  marts.demonstrativo_contabil(text, uuid, date, date, boolean),
  marts.balanco(uuid, date, date, boolean),
  marts.dfc(uuid, date, date, boolean),
  marts.dre_societaria(uuid, date, date, boolean),
  marts.custo_incorrido(uuid, date, date, boolean)
  from public, anon;
grant execute on function
  marts.demonstrativo_contabil(text, uuid, date, date, boolean),
  marts.balanco(uuid, date, date, boolean),
  marts.dfc(uuid, date, date, boolean),
  marts.dre_societaria(uuid, date, date, boolean),
  marts.custo_incorrido(uuid, date, date, boolean)
  to authenticated;

-- Conferência por empresa e mês, no acumulado. Com tudo mapeado e o grupo 5 transferido ao estoque, o caixa
-- apurado pela DFC é igual ao caixa do balanço e o ativo é igual ao passivo mais PL; a diferença só vem de conta
-- patrimonial sem mapa. Como a DFC leva todas as linhas do balanço, diferenca_identidade é o negativo de
-- diferenca_balanco. O bloco 1 da DFC contra o lucro da DRE desde o início dá o ajuste de exercícios anteriores
-- ou o dividendo pago, mostrado e não corrigido. Só diretor e financeiro; sem usuário (carga) lê tudo.
-- O(meses x contas) por empresa.
create view marts.controle_dfc with (security_invoker = true) as
with mes as (
  select distinct tenant_id, empresa_id, competencia
  from staging.saldo_contabil_empresa_mensal
), totais as (
  select v.tenant_id, v.empresa_id, v.competencia,
    coalesce(sum(v.valor_acumulado) filter (where c.demonstrativo = 'dfc' and c.total = 'dfc_caixa_apurado'), 0) as caixa_apurado,
    coalesce(sum(v.valor_acumulado) filter (where c.demonstrativo = 'dfc' and c.total = 'dfc_caixa'), 0) as caixa,
    coalesce(sum(v.valor_acumulado) filter (where c.demonstrativo = 'dfc' and c.total = 'dfc_lucros_acumulados'), 0) as lucros_acumulados,
    coalesce(sum(v.valor_acumulado) filter (where c.demonstrativo = 'balanco' and c.total = 'total_ativo'), 0) as total_ativo,
    coalesce(sum(v.valor_acumulado) filter (where c.demonstrativo = 'balanco' and c.total = 'total_passivo_pl'), 0) as total_passivo_pl,
    coalesce(sum(v.valor_acumulado) filter (where c.demonstrativo = 'dre' and c.total = 'lucro_liquido'), 0) as lucro_liquido
  from marts.saldo_linha_mensal v
  join marts.composicao_relatorio c
    on c.demonstrativo = v.demonstrativo and c.componente = v.linha
   and (c.demonstrativo, c.total) in (('dfc', 'dfc_caixa_apurado'), ('dfc', 'dfc_caixa'), ('dfc', 'dfc_lucros_acumulados'),
                                      ('balanco', 'total_ativo'), ('balanco', 'total_passivo_pl'), ('dre', 'lucro_liquido'))
  where v.demonstrativo in ('dfc', 'balanco', 'dre')
  group by v.tenant_id, v.empresa_id, v.competencia
), sem_mapa as (
  select s.tenant_id, s.empresa_id, s.competencia,
    count(*)::integer as contas_sem_mapa,
    sum(abs(s.debito - s.credito)) as movimento_sem_mapa
  from staging.saldo_contabil_empresa_mensal s
  join marts.mapa_conta_efetivo m
    on m.tenant_id = s.tenant_id and m.empresa_id = s.empresa_id and m.conta = s.conta
  where m.linha is null
    and (s.saldo_final <> 0 or s.debito <> 0 or s.credito <> 0
         or s.saldo_final_sem_zeramento <> 0 or s.debito_sem_zeramento <> 0 or s.credito_sem_zeramento <> 0)
  group by s.tenant_id, s.empresa_id, s.competencia
)
select m.tenant_id, m.empresa_id, m.competencia,
  round(coalesce(t.caixa_apurado, 0), 2) as caixa_apurado_acumulado,
  round(coalesce(t.caixa, 0), 2) as caixa_equivalentes_acumulado,
  round(coalesce(t.caixa_apurado, 0) - coalesce(t.caixa, 0), 2) as diferenca_identidade,
  round(coalesce(t.total_ativo, 0), 2) as total_ativo,
  round(coalesce(t.total_passivo_pl, 0), 2) as total_passivo_pl,
  round(coalesce(t.total_ativo, 0) - coalesce(t.total_passivo_pl, 0), 2) as diferenca_balanco,
  round(coalesce(t.lucros_acumulados, 0), 2) as lucros_acumulados,
  round(coalesce(t.lucro_liquido, 0), 2) as lucro_liquido_dre,
  round(coalesce(t.lucros_acumulados, 0) - coalesce(t.lucro_liquido, 0), 2) as ajuste_exercicios_anteriores,
  coalesce(sm.contas_sem_mapa, 0) as contas_sem_mapa,
  round(coalesce(sm.movimento_sem_mapa, 0), 2) as movimento_sem_mapa
from mes m
left join totais t on t.tenant_id = m.tenant_id and t.empresa_id = m.empresa_id and t.competencia = m.competencia
left join sem_mapa sm on sm.tenant_id = m.tenant_id and sm.empresa_id = m.empresa_id and sm.competencia = m.competencia
where (select app.usuario_atual()) is null or (select app.perfil_atual()) in ('diretor', 'financeiro');

revoke all on marts.controle_dfc from public, anon;
grant select on marts.controle_dfc to authenticated;

-- Uma linha por empresa permitida, com a posição acumulada do último mês carregado. Empresa ainda sem
-- balancete aparece com as medidas nulas. Sem perfil no corpo: o RLS de app.empresa decide quem vê.
create view marts.empresa_resumo with (security_invoker = true) as
with periodo as (
  select tenant_id, empresa_id, min(competencia) as primeira_competencia, max(competencia) as ultima_competencia
  from staging.saldo_contabil_empresa_mensal
  group by tenant_id, empresa_id
), totais as (
  select v.tenant_id, v.empresa_id,
    coalesce(sum(v.valor_acumulado) filter (where c.demonstrativo = 'dfc' and c.total = 'dfc_caixa_apurado'), 0) as caixa_apurado,
    coalesce(sum(v.valor_acumulado) filter (where c.demonstrativo = 'dfc' and c.total = 'dfc_caixa'), 0) as caixa,
    coalesce(sum(v.valor_acumulado) filter (where c.demonstrativo = 'balanco' and c.total = 'patrimonio_liquido'), 0) as patrimonio_liquido,
    sum(v.valor_acumulado) filter (where c.demonstrativo = 'dre' and c.total = 'lucro_liquido') as lucro_liquido
  from marts.saldo_linha_mensal v
  join periodo p on p.tenant_id = v.tenant_id and p.empresa_id = v.empresa_id and p.ultima_competencia = v.competencia
  join marts.composicao_relatorio c
    on c.demonstrativo = v.demonstrativo and c.componente = v.linha
   and (c.demonstrativo, c.total) in (('dfc', 'dfc_caixa_apurado'), ('dfc', 'dfc_caixa'),
                                      ('balanco', 'patrimonio_liquido'), ('dre', 'lucro_liquido'))
  where v.demonstrativo in ('dfc', 'balanco', 'dre')
  group by v.tenant_id, v.empresa_id
), sem_mapa as (
  select s.tenant_id, s.empresa_id, count(distinct s.conta)::integer as contas_sem_mapa
  from staging.saldo_contabil_empresa_mensal s
  join marts.mapa_conta_efetivo m
    on m.tenant_id = s.tenant_id and m.empresa_id = s.empresa_id and m.conta = s.conta
  where m.linha is null
    and (s.saldo_final <> 0 or s.debito <> 0 or s.credito <> 0
         or s.saldo_final_sem_zeramento <> 0 or s.debito_sem_zeramento <> 0 or s.credito_sem_zeramento <> 0)
  group by s.tenant_id, s.empresa_id
), obras as (
  select tenant_id, empresa_id, count(*)::integer as obras
  from app.centro_custo
  where empresa_id is not null
  group by tenant_id, empresa_id
)
select e.tenant_id, e.id as empresa_id, e.nome, e.nome_fantasia,
  coalesce(o.obras, 0) as obras,
  p.primeira_competencia, p.ultima_competencia,
  round(t.caixa, 2) as caixa_equivalentes,
  round(t.patrimonio_liquido, 2) as patrimonio_liquido,
  round(t.lucro_liquido, 2) as lucro_liquido,
  round(t.caixa_apurado - t.caixa, 2) as diferenca_identidade,
  coalesce(sm.contas_sem_mapa, 0) as contas_sem_mapa
from app.empresa e
left join obras o on o.tenant_id = e.tenant_id and o.empresa_id = e.id_origem
left join periodo p on p.tenant_id = e.tenant_id and p.empresa_id = e.id
left join totais t on t.tenant_id = e.tenant_id and t.empresa_id = e.id
left join sem_mapa sm on sm.tenant_id = e.tenant_id and sm.empresa_id = e.id;

revoke all on marts.empresa_resumo from public, anon;
grant select on marts.empresa_resumo to authenticated;
