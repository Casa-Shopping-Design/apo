// Catalogo semantico das views que o assistente pode consultar.
// E o unico lugar de onde a LLM aprende nomes de tabela e coluna.

export type ViewCatalogo = {
  nome: string;
  descricao: string;
  colunas: string[];
  exemplos: { pergunta: string; sql: string }[];
  // Sem perfis, qualquer perfil consulta; com perfis, a view so entra no catalogo desses perfis.
  perfis?: string[];
};

export const catalogoViews: ViewCatalogo[] = [
  {
    nome: "marts.fluxo_caixa_mensal",
    descricao: "Entradas e saidas de cada obra por mes. Realizado cai no mes de cada recebimento ou pagamento (parcela ou titulo pago em duas vezes aparece nos dois meses); previsto e vencido caem no mes do vencimento. Titulo rateado entre obras entra em cada obra pela fracao do rateio; despesa sem obra nao entra em obra nenhuma. Entrada direta e o que o comprador paga a construtora; repasse e o que o banco paga pelo financiamento. saldo_acumulado soma realizado, previsto e saidas vencidas; entrada vencida fica fora.",
    colunas: ["centro_custo_id", "competencia", "entrada_direta_realizada", "repasse_realizado", "entrada_direta_prevista", "repasse_previsto", "entrada_direta_vencida", "repasse_vencido", "saida_realizada", "saida_prevista", "saida_vencida", "saldo_mes", "saldo_acumulado"],
    exemplos: [
      { pergunta: "Quanto entra de repasse na Parque das Aguas nos proximos 6 meses?", sql: "select sum(f.repasse_previsto) from marts.fluxo_caixa_mensal f join marts.obra_nome c on c.id = f.centro_custo_id where c.nome ilike '%parque%' and f.competencia between date_trunc('month', current_date) and current_date + interval '6 months'" },
      { pergunta: "Em que mes o caixa da Aurora fica mais negativo?", sql: "select f.competencia, f.saldo_acumulado from marts.fluxo_caixa_mensal f join marts.obra_nome c on c.id = f.centro_custo_id where c.nome ilike '%aurora%' order by f.saldo_acumulado limit 1" },
    ],
  },
  {
    nome: "marts.posicao_financeira_obra",
    descricao: "Uma linha por obra com tudo que entrou e vai entrar (direto do comprador, repasse do banco, vencido e estoque a preco de hoje), tudo que saiu e vai sair (pago, a pagar, orcamento ainda sem titulo, estouro), caixa atual, exposicao maxima (dinheiro proprio que a obra exige no pior mes), resultado contratado e projetado e VGV. vgv_total e vgv_vendido (contratos ativos) mais estoque_a_vender; unidade fora de venda nao entra. pct_vgv_vendido e fracao (0,5 = metade do VGV vendido). No painel, caixa_atual se chama geracao de caixa: o que entrou menos o que foi pago desde o inicio da obra, com sinal. Nao e o saldo em banco; para caixa, saldo em conta ou dinheiro disponivel, use caixa_equivalentes de marts.empresa_resumo ou de marts.balanco_mensal. exposicao_maxima se chama maior deficit de caixa.",
    colunas: ["centro_custo_id", "obra", "recebido_direto", "recebido_repasse", "a_receber_direto", "a_receber_repasse", "vencido_direto", "repasse_atrasado", "estoque_a_vender", "pago", "a_pagar", "custo_orcado", "custo_a_incorrer", "estouro_orcamento", "caixa_atual", "exposicao_maxima", "resultado_contratado", "resultado_projetado", "vgv_vendido", "vgv_total", "pct_vgv_vendido"],
    exemplos: [
      { pergunta: "Quanto a Aurora ainda vai receber do banco e quanto dos compradores?", sql: "select obra, a_receber_repasse + repasse_atrasado as do_banco, a_receber_direto + vencido_direto as dos_compradores from marts.posicao_financeira_obra where obra ilike '%aurora%'" },
      { pergunta: "Quanto dinheiro proprio cada obra precisa no pior momento?", sql: "select obra, exposicao_maxima from marts.posicao_financeira_obra order by exposicao_maxima desc" },
      { pergunta: "Qual o VGV de cada obra e quanto dele ja foi vendido?", sql: "select obra, vgv_total, vgv_vendido, pct_vgv_vendido from marts.posicao_financeira_obra order by vgv_total desc" },
      { pergunta: "Alguma obra estourou o orcamento?", sql: "select obra, custo_orcado, pago + a_pagar as custo_lancado, estouro_orcamento from marts.posicao_financeira_obra where estouro_orcamento > 0" },
    ],
  },
  {
    nome: "marts.posicao_carteira",
    descricao: "Uma linha so, com a carteira somada: as obras que quem pergunta enxerga (o gerente ve a carteira do tamanho das obras dele). Nao tem centro_custo_id nem obra; para ver obra a obra, use marts.posicao_financeira_obra, de onde saem as somas. obras e quantas obras entraram. vgv_total, vgv_vendido, estoque_a_vender, caixa_atual, resultado_projetado, vencido_direto, repasse_atrasado, a_receber_direto, a_receber_repasse, a_pagar e estouro_orcamento sao a soma das obras, com o mesmo significado de la. pct_vgv_vendido e fracao, vgv_vendido sobre vgv_total. exposicao_maxima e o dinheiro proprio que a carteira exige no pior mes, tirado do saldo acumulado das obras juntas mes a mes em marts.fluxo_caixa_mensal; nao e a soma das exposicoes, porque o pior mes de cada obra cai em momentos diferentes. mes_exposicao_maxima e o mes desse pior saldo, nulo quando o saldo nunca fica negativo. soma_exposicao_obras e a soma das exposicoes obra a obra, so para comparar. Ao responder exposicao da carteira, usar exposicao_maxima. No painel, caixa_atual se chama geracao de caixa: o que entrou menos o que foi pago desde o inicio da obra, com sinal. Nao e o saldo em banco; para caixa, saldo em conta ou dinheiro disponivel, use caixa_equivalentes de marts.empresa_resumo ou de marts.balanco_mensal. exposicao_maxima se chama maior deficit de caixa.",
    colunas: ["obras", "vgv_total", "vgv_vendido", "pct_vgv_vendido", "estoque_a_vender", "caixa_atual", "resultado_projetado", "vencido_direto", "repasse_atrasado", "a_receber_direto", "a_receber_repasse", "a_pagar", "estouro_orcamento", "exposicao_maxima", "mes_exposicao_maxima", "soma_exposicao_obras"],
    exemplos: [
      { pergunta: "Quanto dinheiro proprio a carteira exige no pior mes?", sql: "select obras, exposicao_maxima, mes_exposicao_maxima, soma_exposicao_obras from marts.posicao_carteira" },
      { pergunta: "Quanto do VGV da carteira ja foi vendido e quanto falta vender?", sql: "select obras, vgv_total, vgv_vendido, pct_vgv_vendido, estoque_a_vender from marts.posicao_carteira" },
    ],
  },
  {
    nome: "marts.vso_mensal",
    descricao: "VSO (vendas sobre oferta) por obra e mes, em calendario continuo do primeiro contrato ate o mes atual; mes sem venda aparece com zero. vendas conta os contratos assinados no mes, inclusive os distratados depois; distratos conta os cancelamentos no mes do cancelamento; vendas_liquidas e vendas menos distratos. vgv_vendido soma o valor dos contratos assinados no mes. estoque_inicio_mes e o denominador: unidades em oferta (fora de venda nao conta) sem contrato ativo no primeiro dia do mes. vso_pct e fracao, vendas_liquidas dividido por estoque_inicio_mes (0,05 = 5% do estoque vendido no mes); fica nulo sem estoque e pode ser negativo quando o distrato supera a venda. Ao responder taxa, mostrar tambem vendas_liquidas e estoque_inicio_mes.",
    colunas: ["centro_custo_id", "competencia", "vendas", "distratos", "vgv_vendido", "vendas_liquidas", "estoque_inicio_mes", "vso_pct"],
    exemplos: [
      { pergunta: "Qual a VSO da Aurora nos ultimos 6 meses?", sql: "select v.competencia, v.vendas_liquidas, v.estoque_inicio_mes, v.vso_pct from marts.vso_mensal v join marts.obra_nome c on c.id = v.centro_custo_id where c.nome ilike '%aurora%' and v.competencia >= date_trunc('month', current_date) - interval '5 months' order by v.competencia" },
      { pergunta: "Quantos distratos houve em 2026?", sql: "select sum(distratos) from marts.vso_mensal where competencia >= '2026-01-01'" },
    ],
  },
  {
    nome: "marts.estoque_atual",
    descricao: "Contagem de unidades por obra e tipologia: disponiveis, reservadas, em proposta, vendidas e fora de venda.",
    colunas: ["centro_custo_id", "tipologia", "disponiveis", "reservadas", "propostas", "vendidas", "indisponiveis", "total"],
    exemplos: [
      { pergunta: "Quantas unidades disponiveis existem hoje no total?", sql: "select sum(disponiveis) from marts.estoque_atual" },
    ],
  },
  {
    nome: "marts.mapa_unidades",
    descricao: "Uma linha por unidade com situacao e valor de hoje. Vendida vale o contrato; em estoque vale quantidade da tabela vigente vezes o indice do mes.",
    colunas: ["centro_custo_id", "unidade", "tipologia", "area_privativa", "situacao", "valor", "origem_valor", "valor_m2", "tabela", "tabela_versao", "quantidade_indexada", "indice", "indice_referencia", "indice_valor", "data_venda"],
    exemplos: [
      { pergunta: "Quanto custa hoje a unidade 3Q-0202 da Parque das Aguas?", sql: "select m.unidade, m.valor, m.valor_m2, m.indice_referencia from marts.mapa_unidades m join marts.obra_nome c on c.id = m.centro_custo_id where c.nome ilike '%parque%' and m.unidade = '3Q-0202'" },
      { pergunta: "Quanto vale o estoque disponivel da Aurora a preco de hoje?", sql: "select sum(m.valor) from marts.mapa_unidades m join marts.obra_nome c on c.id = m.centro_custo_id where c.nome ilike '%aurora%' and m.situacao = 'disponivel'" },
    ],
  },
  {
    nome: "marts.cobertura_orcamento_obra",
    descricao: "Cobertura do orcamento pelo VGV contratado, por obra. Compara o valor dos contratos ativos com o custo orcado; nao e caixa nem ponto de equilibrio, porque ignora quando o dinheiro entra e sai. pct_cobertura e fracao (1,0 = VGV igual ao orcamento). unidades_para_cobrir e quantas vendas ao ticket medio faltam para o VGV alcancar o orcamento. vendas_media_6m e a media de vendas liquidas por mes nos seis meses do calendario ate o mes atual (ou desde o primeiro contrato, se a obra tem menos historia), contando mes sem venda como zero. meses_para_cobrir e unidades_para_cobrir dividido por vendas_media_6m; e projecao no ritmo recente, nao prazo garantido, e fica nulo quando nao houve venda liquida no periodo.",
    colunas: ["centro_custo_id", "obra", "custo_orcado", "vgv_contratado", "pct_cobertura", "ticket_medio", "unidades_para_cobrir", "vendas_media_6m", "meses_para_cobrir"],
    exemplos: [
      { pergunta: "Quantas vendas faltam para o VGV da Parque das Aguas cobrir o orcamento?", sql: "select obra, custo_orcado, vgv_contratado, pct_cobertura, unidades_para_cobrir from marts.cobertura_orcamento_obra where obra ilike '%parque%'" },
      { pergunta: "No ritmo atual, em quantos meses as vendas cobrem o orcamento de cada obra?", sql: "select obra, unidades_para_cobrir, vendas_media_6m, meses_para_cobrir from marts.cobertura_orcamento_obra order by meses_para_cobrir desc nulls first" },
    ],
  },
  {
    nome: "marts.estoque_obra",
    descricao: "Uma linha por obra com o estoque e o tempo para vende-lo. Estoque e unidade disponivel, reservada ou em proposta; vendida e fora de venda nao entram. unidades_estoque conta essas unidades e valor_estoque soma o valor delas a preco de hoje, pela regra de marts.mapa_unidades (unidade sem preco conta na quantidade e nao no valor). preco_medio_estoque e valor_estoque dividido pelas unidades em estoque que tem preco, igual a media de marts.estoque_tipologia; nulo se nenhuma tem preco. unidades_vendidas conta as vendidas. vendas_media_6m e o ritmo de vendas liquidas por mes, o mesmo de marts.cobertura_orcamento_obra. meses_para_vender_estoque e unidades_estoque dividido por vendas_media_6m: projecao no ritmo recente, nao prazo garantido; e zero sem estoque e nulo quando nao houve venda liquida no periodo (estoque parado). data_entrega e a maior data de entrega das unidades da obra. meses_ate_entrega conta os meses do mes atual ate o mes da entrega, zero no mes da entrega e depois dela, nulo sem data; para saber se a obra ja foi entregue compare data_entrega com a data de hoje. Estoque que nao acaba ate a entrega aparece em marts.alertas_obra.",
    colunas: ["centro_custo_id", "obra", "unidades_estoque", "valor_estoque", "unidades_vendidas", "preco_medio_estoque", "vendas_media_6m", "meses_para_vender_estoque", "data_entrega", "meses_ate_entrega"],
    exemplos: [
      { pergunta: "Quanto tempo leva para vender o estoque de cada obra?", sql: "select obra, unidades_estoque, vendas_media_6m, meses_para_vender_estoque, meses_ate_entrega from marts.estoque_obra order by meses_para_vender_estoque desc nulls first" },
      { pergunta: "O estoque da Aurora acaba antes da entrega?", sql: "select obra, unidades_estoque, valor_estoque, meses_para_vender_estoque, data_entrega, meses_ate_entrega from marts.estoque_obra where obra ilike '%aurora%'" },
    ],
  },
  {
    nome: "marts.estoque_tipologia",
    descricao: "Unidades e valor do estoque por obra e tipologia; unidade sem tipologia cai em 'Sem tipologia'. disponiveis, reservadas, propostas, vendidas e fora_de_venda contam as unidades em cada situacao e total conta todas. Estoque e disponivel, reservada e proposta, como em marts.estoque_obra. valor_estoque soma o valor dessas unidades a preco de hoje, pela regra de marts.mapa_unidades; preco_medio_estoque e a media delas; preco_m2_estoque e o valor dividido pela area privativa, so com unidade que tem area e preco. Nao tem o nome da obra: faca join de marts.obra_nome.",
    colunas: ["centro_custo_id", "tipologia", "disponiveis", "reservadas", "propostas", "vendidas", "fora_de_venda", "total", "valor_estoque", "preco_medio_estoque", "preco_m2_estoque"],
    exemplos: [
      { pergunta: "Quanto vale o estoque de cada tipologia a preco de hoje?", sql: "select c.nome as obra, e.tipologia, e.disponiveis + e.reservadas + e.propostas as unidades_estoque, e.valor_estoque, e.preco_m2_estoque from marts.estoque_tipologia e join marts.obra_nome c on c.id = e.centro_custo_id order by c.nome, e.tipologia" },
      { pergunta: "Qual o preco medio por m2 do estoque de 3 quartos da Parque das Aguas?", sql: "select e.tipologia, e.preco_medio_estoque, e.preco_m2_estoque from marts.estoque_tipologia e join marts.obra_nome c on c.id = e.centro_custo_id where c.nome ilike '%parque%' and e.tipologia ilike '3q%'" },
    ],
  },
  {
    nome: "marts.repasse_obra",
    descricao: "Repasse do financiamento bancario por obra, cruzando o CRM de vendas com o ERP. So aparece obra que tem repasse no CRM. A etapa vem das datas do CRM: em analise (sem contrato assinado no banco), assinado (contrato assinado, recurso ainda nao liberado) e liberado (banco liberou o recurso). repasses_atrasados e valor_atrasado nao sao etapa: sao os repasses sem recurso liberado cuja parcela de financiamento ja venceu e esta em aberto no ERP, e tambem estao contados em analise ou assinado. Valores de etapa sao o valor financiado no CRM. contratos_financiados_origem sao os contratos ativos do ERP com parcela de financiamento; contratos_sem_repasse sao os que nao tem repasse no CRM. dias_medios_assinatura_liberacao e a media de dias entre a assinatura e a liberacao, nula sem repasse liberado. a_receber_repasse_origem e repasse_atrasado_origem vem do ERP pela mesma regra do fluxo de caixa. liberado_sem_baixa_origem e o valor que o CRM ja da como liberado e o ERP ainda nao baixou: recebimento proximo.",
    colunas: ["centro_custo_id", "obra", "contratos_financiados_origem", "contratos_com_repasse", "contratos_sem_repasse", "repasses_em_analise", "valor_em_analise", "repasses_assinados", "valor_assinado", "repasses_liberados", "valor_liberado", "repasses_atrasados", "valor_atrasado", "dias_medios_assinatura_liberacao", "a_receber_repasse_origem", "repasse_atrasado_origem", "liberado_sem_baixa_origem"],
    exemplos: [
      { pergunta: "Quantos repasses da Aurora estao em analise no banco e quanto valem?", sql: "select obra, repasses_em_analise, valor_em_analise from marts.repasse_obra where obra ilike '%aurora%'" },
      { pergunta: "Quanto o banco ja liberou e ainda nao entrou no ERP?", sql: "select obra, repasses_liberados, liberado_sem_baixa_origem from marts.repasse_obra order by liberado_sem_baixa_origem desc" },
      { pergunta: "Quanto tempo o banco leva da assinatura a liberacao em cada obra?", sql: "select obra, repasses_liberados, dias_medios_assinatura_liberacao from marts.repasse_obra order by dias_medios_assinatura_liberacao desc nulls last" },
    ],
  },
  {
    nome: "marts.repasse_banco",
    descricao: "Repasse do financiamento por obra e banco, com a mesma regra de marts.repasse_obra: somando os bancos de uma obra, contagens e valores de etapa e de atraso fecham com a linha da obra la. banco e o nome que o CRM grava; vazio vira 'Nao informado'. contratos_com_repasse, repasses_em_analise, valor_em_analise, repasses_assinados, valor_assinado, repasses_liberados, valor_liberado, repasses_atrasados e valor_atrasado tem o mesmo significado de marts.repasse_obra. dias_medios_assinatura_liberacao e a media de dias entre a assinatura e a liberacao naquele banco, nula quando o banco ainda nao liberou nenhum; para a media de varios bancos, ponderar por repasses_liberados, nunca tirar media simples. repasses_parados_analise e valor_parado_analise contam os repasses em analise (sem assinatura) cuja situacao no CRM nao muda ha mais de 60 dias; repasse sem data de mudanca de situacao nao entra nessa conta.",
    colunas: ["centro_custo_id", "obra", "banco", "contratos_com_repasse", "repasses_em_analise", "valor_em_analise", "repasses_assinados", "valor_assinado", "repasses_liberados", "valor_liberado", "repasses_atrasados", "valor_atrasado", "dias_medios_assinatura_liberacao", "repasses_parados_analise", "valor_parado_analise"],
    exemplos: [
      { pergunta: "Qual banco demora mais para liberar o repasse na Torre Comercial Sul?", sql: "select banco, repasses_liberados, dias_medios_assinatura_liberacao from marts.repasse_banco where obra ilike '%torre%' and dias_medios_assinatura_liberacao is not null order by dias_medios_assinatura_liberacao desc" },
      { pergunta: "Quanto esta parado em analise ha mais de 60 dias em cada banco?", sql: "select banco, sum(repasses_parados_analise) as repasses, sum(valor_parado_analise) as valor from marts.repasse_banco group by banco order by valor desc" },
    ],
  },
  {
    nome: "marts.funil_vendas_mensal",
    descricao: "Funil de vendas por obra e mes, em calendario continuo; so aparece obra com dado do CRM de vendas. leads e reservas vem do CRM (reserva pela data de cadastro, reservas_canceladas pela data do cancelamento). vendas e distratos vem do ERP pela mesma regra de marts.vso_mensal. conversao_lead_reserva e reservas dividido por leads do mesmo mes, e conversao_reserva_venda e vendas dividido por reservas do mesmo mes; sao fracoes (0,1 = 10%), nulas quando o denominador e zero, e nao sao coorte: a reserva de marco pode vir de lead de janeiro. Para conversao de um periodo, somar as contagens antes de dividir, nunca tirar media das conversoes mensais.",
    colunas: ["centro_custo_id", "competencia", "leads", "reservas", "reservas_canceladas", "vendas", "distratos", "conversao_lead_reserva", "conversao_reserva_venda"],
    exemplos: [
      { pergunta: "Quantos leads e reservas a Parque das Aguas teve nos ultimos 3 meses?", sql: "select f.competencia, f.leads, f.reservas, f.vendas from marts.funil_vendas_mensal f join marts.obra_nome c on c.id = f.centro_custo_id where c.nome ilike '%parque%' and f.competencia >= date_trunc('month', current_date) - interval '2 months' order by f.competencia" },
      { pergunta: "Qual a conversao de reserva em venda da Aurora em 2026?", sql: "select sum(f.reservas) as reservas, sum(f.vendas) as vendas, round(sum(f.vendas)::numeric / nullif(sum(f.reservas), 0), 4) as conversao from marts.funil_vendas_mensal f join marts.obra_nome c on c.id = f.centro_custo_id where c.nome ilike '%aurora%' and f.competencia >= '2026-01-01'" },
    ],
  },
  {
    nome: "marts.leads_origem",
    descricao: "Leads do CRM de vendas por obra, origem e midia nos ultimos 12 meses (o mes atual e os 11 anteriores). leads conta os leads cadastrados no periodo; leads_descartados conta os que tem motivo de cancelamento ou situacao de descarte, cancelamento ou perda. pct_descartados e fracao, leads_descartados sobre leads (0,4 = 40%). motivo_principal_descarte e o motivo mais frequente entre os descartados com motivo, nulo quando nenhum descartado tem motivo; leads_motivo_principal e quantos leads tiveram esse motivo. O lead nao se liga a reserva nem a venda, entao esta view nao responde conversao por origem; para conversao use marts.funil_vendas_mensal, que e da obra inteira. Para o total por origem, somar leads e leads_descartados das midias; o motivo principal nao soma.",
    colunas: ["centro_custo_id", "obra", "origem", "midia", "leads", "leads_descartados", "pct_descartados", "motivo_principal_descarte", "leads_motivo_principal"],
    exemplos: [
      { pergunta: "De onde vem a maior parte dos leads da Aurora?", sql: "select origem, sum(leads) as leads, sum(leads_descartados) as descartados from marts.leads_origem where obra ilike '%aurora%' group by origem order by leads desc" },
      { pergunta: "Qual origem de lead tem mais descarte na Parque das Aguas?", sql: "select origem, midia, leads, leads_descartados, pct_descartados, motivo_principal_descarte from marts.leads_origem where obra ilike '%parque%' order by pct_descartados desc nulls last" },
    ],
  },
  {
    nome: "marts.execucao_fisica_obra",
    descricao: "Execucao fisica contra financeira por obra e mes, do primeiro mes com medicao ate o mes atual. pct_fisico e o valor medido sobre o valor planejado das tarefas, so com medicao aprovada no ERP; tarefa sem medicao no mes segue com o acumulado anterior. pct_financeiro e o pago acumulado ate o mes sobre o custo orcado; pct_financeiro_origem e o custo incorrido sobre o orcado segundo o mapa imobiliario do ERP, nulo no mes que o ERP nao fechou. diferenca_financeiro_fisico e pct_financeiro menos pct_fisico: positivo quer dizer pago na frente da obra. Todas sao fracoes (0,5 = 50%). valor_medido, valor_planejado, custo_orcado e pago_acumulado estao em reais.",
    colunas: ["centro_custo_id", "competencia", "valor_medido", "valor_planejado", "pct_fisico", "custo_orcado", "pago_acumulado", "pct_financeiro", "pct_financeiro_origem", "diferenca_financeiro_fisico"],
    exemplos: [
      { pergunta: "Qual o percentual fisico da Aurora hoje contra o financeiro?", sql: "select e.competencia, e.pct_fisico, e.pct_financeiro, e.diferenca_financeiro_fisico from marts.execucao_fisica_obra e join marts.obra_nome c on c.id = e.centro_custo_id where c.nome ilike '%aurora%' and e.pct_fisico is not null order by e.competencia desc limit 1" },
      { pergunta: "Em que obras o pago esta mais de 10 pontos na frente do fisico neste mes?", sql: "select c.nome, e.pct_fisico, e.pct_financeiro from marts.execucao_fisica_obra e join marts.obra_nome c on c.id = e.centro_custo_id where e.competencia = date_trunc('month', current_date) and e.diferenca_financeiro_fisico > 0.1" },
    ],
  },
  {
    nome: "marts.inadimplencia_faixa",
    descricao: "Inadimplencia dos compradores por obra e faixa de dias de atraso (1-30, 31-90, 91-180, >180), na ultima posicao que o ERP entregou (data_posicao). Cada obra com posicao carregada tem sempre as quatro faixas, com zero quando a faixa esta vazia. Cada titulo entra na faixa da sua parcela mais atrasada. titulos conta os titulos, parcelas soma as parcelas atrasadas, valor_atrasado e o valor das parcelas atrasadas corrigido sem acrescimos e valor_atualizado soma juros, multa e pro rata. ordem vai de 1 (menor atraso) a 4. Nao identifica comprador.",
    colunas: ["centro_custo_id", "obra", "data_posicao", "ordem", "faixa", "titulos", "parcelas", "valor_atrasado", "valor_atualizado"],
    exemplos: [
      { pergunta: "Quanto esta atrasado ha mais de 90 dias em cada obra?", sql: "select obra, sum(valor_atualizado) from marts.inadimplencia_faixa where ordem >= 3 group by obra order by 2 desc" },
      { pergunta: "Como se distribui a inadimplencia da Parque das Aguas por faixa?", sql: "select faixa, titulos, parcelas, valor_atrasado, valor_atualizado, data_posicao from marts.inadimplencia_faixa where obra ilike '%parque%' order by ordem" },
    ],
  },
  {
    nome: "marts.alertas_obra",
    descricao: "Alertas por obra, uma linha por alerta que disparou; obra sem alerta nao aparece. valor e referencia mudam de unidade conforme o tipo, entao nunca some valor de tipos diferentes. Tipos: estouro_orcamento dispara quando o custo lancado (pago mais a pagar) passa o orcamento; valor e o estouro em reais e referencia e o custo orcado em reais (zero quando a obra nao tem orcamento). repasse_atrasado dispara com repasse do banco vencido e nao pago; valor e esse repasse em reais e referencia e nula. inadimplencia_alta dispara quando o vencido do comprador passa de 5% da carteira direta (recebido, a receber e vencido direto); valor e o vencido em reais e referencia e a fracao (0,06 = 6%). pago_a_frente_do_fisico dispara quando, no mes mais recente de marts.execucao_fisica_obra, o pago passa o fisico em mais de 10 pontos; valor e a diferenca em fracao (0,23 = 23 pontos) e referencia e nula. estoque_apos_entrega dispara quando ha estoque e, no ritmo dos ultimos 6 meses, ele nao acaba ate a entrega; valor e meses_para_vender_estoque de marts.estoque_obra (nulo quando nao houve venda liquida, estoque parado) e referencia e meses_ate_entrega; data_entrega so vem preenchida neste tipo, e a obra esta entregue quando data_entrega e hoje ou antes (no mes da entrega meses_ate_entrega ja e zero e a obra pode nao ter sido entregue). Com obra entregue e estoque, o alerta sempre dispara.",
    colunas: ["centro_custo_id", "obra", "tipo", "valor", "referencia", "data_entrega"],
    exemplos: [
      { pergunta: "Quais obras pedem atencao agora?", sql: "select obra, tipo, valor, referencia from marts.alertas_obra order by obra, tipo" },
      { pergunta: "Em que obras a inadimplencia passou do limite?", sql: "select obra, valor as vencido_comprador, referencia as fracao_vencida from marts.alertas_obra where tipo = 'inadimplencia_alta' order by valor desc" },
    ],
  },
  {
    nome: "marts.comparativo_obras",
    descricao: "Uma linha por obra com os indicadores de comparacao entre obras, tirados dos outros marts sem regra nova. vgv_total, vgv_vendido, pct_vgv_vendido, resultado_projetado, exposicao_maxima, caixa_atual, vencido_direto e repasse_atrasado sao os de marts.posicao_financeira_obra. vendas_liquidas_12m soma as vendas menos distratos dos ultimos 12 meses de marts.vso_mensal, estoque_inicio_12m e o estoque no inicio do primeiro desses meses e vso_12m e a divisao dos dois (fracao, 0,5 = metade do estoque vendido no ano; nula sem estoque). unidades_estoque, valor_estoque e meses_para_vender_estoque sao os de marts.estoque_obra. margem_projetada e resultado_projetado sobre vgv_total (fracao). pct_inadimplencia e vencido_direto sobre recebido, a receber e vencido direto, a mesma fracao do alerta inadimplencia_alta. pct_fisico, pct_financeiro e diferenca_financeiro_fisico sao os do mes atual (competencia_execucao) em marts.execucao_fisica_obra, nulos sem medicao. alertas conta as linhas da obra em marts.alertas_obra, zero sem alerta. custo_orcado e o de marts.posicao_financeira_obra; zero quer dizer obra sem orcamento, e ai resultado_projetado e margem_projetada descontam so o custo lancado e nao servem para comparar com as outras. Exposicao maxima da carteira nao e a soma desta coluna: use marts.posicao_carteira. No painel, caixa_atual se chama geracao de caixa: o que entrou menos o que foi pago desde o inicio da obra, com sinal. Nao e o saldo em banco; para caixa, saldo em conta ou dinheiro disponivel, use caixa_equivalentes de marts.empresa_resumo ou de marts.balanco_mensal. exposicao_maxima se chama maior deficit de caixa.",
    colunas: ["centro_custo_id", "obra", "vgv_total", "vgv_vendido", "pct_vgv_vendido", "vendas_liquidas_12m", "estoque_inicio_12m", "vso_12m", "unidades_estoque", "valor_estoque", "meses_para_vender_estoque", "resultado_projetado", "margem_projetada", "exposicao_maxima", "caixa_atual", "vencido_direto", "pct_inadimplencia", "repasse_atrasado", "competencia_execucao", "pct_fisico", "pct_financeiro", "diferenca_financeiro_fisico", "alertas", "custo_orcado"],
    exemplos: [
      { pergunta: "Qual obra tem a maior exposicao?", sql: "select obra, exposicao_maxima from marts.comparativo_obras order by exposicao_maxima desc limit 1" },
      { pergunta: "Compare a margem e a VSO das obras", sql: "select obra, resultado_projetado, margem_projetada, vendas_liquidas_12m, estoque_inicio_12m, vso_12m from marts.comparativo_obras order by margem_projetada" },
      { pergunta: "Qual obra tem mais inadimplencia e mais alertas?", sql: "select obra, vencido_direto, pct_inadimplencia, alertas from marts.comparativo_obras order by pct_inadimplencia desc nulls last" },
    ],
  },
  {
    nome: "marts.conferencia_origem",
    descricao: "Conferencia do painel contra o mapa imobiliario do ERP, por obra, no ultimo mes que o ERP fechou (competencia_origem). Cada indicador vem com o valor do painel, o do ERP, a diferenca em reais (painel menos ERP) e, quando ha, a diferenca em fracao sobre o ERP: VGV (o do painel e o de hoje), custo orcado, custo incorrido (painel soma o pago ate o mes e os titulos em aberto que vencem ate o mes; o ERP apropria pela competencia do titulo, entao titulo com vencimento futuro vira diferenca) e recebido ate o fim do mes. Diferenca de ate 1% e arredondamento; acima de 5% pede conferencia do lancamento. So diretor e financeiro consultam.",
    colunas: ["centro_custo_id", "obra", "competencia_origem", "vgv_painel", "vgv_origem", "diferenca_vgv", "diferenca_vgv_pct", "custo_orcado_painel", "custo_orcado_origem", "diferenca_custo_orcado", "custo_incorrido_painel", "custo_incorrido_origem", "diferenca_custo_incorrido", "diferenca_custo_incorrido_pct", "recebido_painel", "recebido_origem", "diferenca_recebido", "diferenca_recebido_pct"],
    exemplos: [
      { pergunta: "O VGV do painel bate com o do ERP?", sql: "select obra, competencia_origem, vgv_painel, vgv_origem, diferenca_vgv, diferenca_vgv_pct from marts.conferencia_origem order by abs(diferenca_vgv) desc" },
      { pergunta: "Em que obras o custo incorrido diverge mais de 5% do ERP?", sql: "select obra, custo_incorrido_painel, custo_incorrido_origem, diferenca_custo_incorrido_pct from marts.conferencia_origem where abs(diferenca_custo_incorrido_pct) > 0.05" },
    ],
    perfis: ["diretor", "financeiro"],
  },
  {
    nome: "marts.conferencia_financeiro",
    descricao: "Folha de conferencia com o financeiro, uma linha por obra, com quantidades e valores para bater contra os relatorios do ERP. obra_id_origem e o codigo da obra (centro de custo) no ERP e empresa_id_origem o codigo da empresa. titulos_abertos conta os titulos a pagar com saldo que tem a obra no rateio (titulo rateado entre obras conta em cada uma, entao nunca some a coluna para ter o total de titulos: use marts.conferencia_financeiro_total); a_pagar_aberto soma o saldo pela fracao do rateio e a_pagar_vencido a parte dos titulos cuja primeira parcela em aberto ja venceu. Despesa sem obra no rateio nao entra; ela esta em marts.conferencia_financeiro_total. pago soma os pagamentos pela fracao do rateio desde o inicio. parcelas_abertas, a_receber_aberto e a_receber_vencido sao das parcelas dos compradores e do banco com saldo, sem contrato distratado, pelo saldo corrigido. recebido soma o que entrou desde o inicio. unidades conta todas as unidades da obra; unidades_disponiveis, unidades_reservadas (reserva ou proposta) e unidades_vendidas separam por situacao. estoque_disponivel soma o valor de hoje das disponiveis e disponiveis_sem_valor conta as que estao sem preco no ERP. So diretor e financeiro consultam.",
    colunas: ["centro_custo_id", "obra", "obra_id_origem", "empresa_id_origem", "titulos_abertos", "a_pagar_aberto", "a_pagar_vencido", "pago", "parcelas_abertas", "a_receber_aberto", "a_receber_vencido", "recebido", "unidades", "unidades_disponiveis", "unidades_reservadas", "unidades_vendidas", "estoque_disponivel", "disponiveis_sem_valor"],
    exemplos: [
      { pergunta: "Quanto cada obra tem a pagar em aberto e quanto disso ja venceu?", sql: "select obra, titulos_abertos, a_pagar_aberto, a_pagar_vencido from marts.conferencia_financeiro order by a_pagar_aberto desc" },
      { pergunta: "Quantas unidades disponiveis estao sem preco?", sql: "select obra, unidades_disponiveis, disponiveis_sem_valor from marts.conferencia_financeiro where disponiveis_sem_valor > 0 order by disponiveis_sem_valor desc" },
    ],
    perfis: ["diretor", "financeiro"],
  },
  {
    nome: "marts.conferencia_financeiro_total",
    descricao: "Rodape da folha de conferencia com o financeiro, uma linha so, do contas a pagar inteiro. titulos_abertos conta uma vez cada titulo a pagar com saldo que tem obra no rateio, mesmo o rateado entre varias obras. titulos_sem_obra conta os titulos com saldo sem obra no rateio (despesa da empresa) e a_pagar_sem_obra soma o saldo deles. O contas a pagar em aberto do ERP e a soma de a_pagar_aberto de marts.conferencia_financeiro mais a_pagar_sem_obra. So diretor e financeiro consultam.",
    colunas: ["titulos_abertos", "titulos_sem_obra", "a_pagar_sem_obra"],
    exemplos: [
      { pergunta: "Quantos titulos a pagar estao em aberto, contando os sem obra?", sql: "select titulos_abertos, titulos_sem_obra, titulos_abertos + titulos_sem_obra as total_titulos from marts.conferencia_financeiro_total" },
    ],
    perfis: ["diretor", "financeiro"],
  },
  {
    nome: "marts.dre_viabilidade",
    descricao: "DRE de viabilidade por obra. Uma linha por obra e por linha do resultado (campo linha: vgv_bruto, impostos, vgv_liquido, custo_vendas, custo_empreendimento, custo_terreno, custo_projetos, custo_licenciamento, custo_construcao, assistencia_tecnica, juros_financiamento, estoque, resultado_bruto, despesas, despesas_comerciais, despesas_administrativas, lucro_operacional). viabilidade e o valor do estudo. apropriado e o realizado contabil ate a competencia. a_apropriar e o que ja esta vendido ou lancado e ainda nao foi apropriado. a_contratar e o que falta vender (no VGV) ou contratar (no custo). tendencia e apropriado mais a_apropriar mais a_contratar: o valor da linha no fim da obra se nada mudar. desvio e tendencia menos viabilidade; desvio_favoravel diz se o desvio ajuda o resultado. Linhas com linha_de_total verdadeiro ja somam as outras: nunca some a coluna inteira, sempre filtre por linha. pct_ sao fracoes sobre o VGV liquido. Diretor, financeiro e leitura consultam.",
    colunas: ["centro_custo_id", "obra", "competencia", "estudo_versao", "estudo_data_base", "linha", "ordem", "nivel", "natureza", "linha_de_total", "fonte_realizado", "viabilidade", "pct_viabilidade", "apropriado", "a_apropriar", "a_contratar", "a_realizar", "tendencia", "pct_tendencia", "desvio", "desvio_pct", "desvio_favoravel"],
    exemplos: [
      { pergunta: "Qual a tendencia do lucro de cada obra contra o estudo?", sql: "select obra, viabilidade, tendencia, desvio, desvio_pct from marts.dre_viabilidade where linha = 'lucro_operacional' order by desvio" },
      { pergunta: "Em que linha a Parque das Aguas mais desvia do estudo?", sql: "select linha, viabilidade, tendencia, desvio from marts.dre_viabilidade where obra ilike '%parque%' and linha_de_total = false and desvio_favoravel = false order by desvio desc limit 3" },
      { pergunta: "Quanto falta apropriar de receita em cada obra?", sql: "select obra, a_apropriar, a_contratar from marts.dre_viabilidade where linha = 'vgv_bruto' order by obra" },
    ],
    perfis: ["diretor", "financeiro", "leitura"],
  },
  {
    nome: "marts.dre_resumo_obra",
    descricao: "Uma linha por obra com estudo de viabilidade vigente, resumo de marts.dre_viabilidade. vgv_bruto_viabilidade e o VGV do estudo e vgv_bruto_tendencia e o VGV de hoje (vendido mais estoque). pct_vendido e vgv_vendido sobre vgv_bruto_tendencia. receita_apropriada e a receita contabil ate a competencia e poc e receita_apropriada sobre vgv_vendido. custo_apropriado e o custo de vendas ja apropriado. recebido_acumulado e o caixa recebido do comprador e do banco, que nao e receita apropriada. resultado_bruto e lucro_operacional vem nas versoes viabilidade e tendencia. margem_operacional_viabilidade e margem_operacional_tendencia sao o lucro operacional sobre o VGV liquido de cada coluna e desvio_margem_operacional e a diferenca entre elas; sao fracoes (0,1 = 10%). Diretor, financeiro e leitura consultam.",
    colunas: ["centro_custo_id", "obra", "competencia", "estudo_versao", "vgv_bruto_viabilidade", "vgv_bruto_tendencia", "vgv_vendido", "pct_vendido", "receita_apropriada", "poc", "custo_apropriado", "recebido_acumulado", "resultado_bruto_viabilidade", "resultado_bruto_tendencia", "lucro_operacional_viabilidade", "lucro_operacional_tendencia", "margem_operacional_viabilidade", "margem_operacional_tendencia", "desvio_margem_operacional"],
    exemplos: [
      { pergunta: "Qual a margem operacional de cada obra, no estudo e na tendencia?", sql: "select obra, margem_operacional_viabilidade, margem_operacional_tendencia, desvio_margem_operacional from marts.dre_resumo_obra order by desvio_margem_operacional" },
      { pergunta: "Quanto de receita ja foi apropriado em cada obra e qual o POC?", sql: "select obra, competencia, vgv_vendido, receita_apropriada, poc from marts.dre_resumo_obra order by poc desc" },
      { pergunta: "Qual obra tem o lucro operacional mais abaixo do estudo?", sql: "select obra, lucro_operacional_viabilidade, lucro_operacional_tendencia, lucro_operacional_tendencia - lucro_operacional_viabilidade as desvio from marts.dre_resumo_obra order by desvio limit 1" },
    ],
    perfis: ["diretor", "financeiro", "leitura"],
  },
  {
    nome: "marts.dre_resumo_carteira",
    descricao: "Uma linha por tenant com a soma de marts.dre_resumo_obra nas obras com estudo de viabilidade vigente que quem pergunta ve. obras e quantas obras entraram na soma. vgv_bruto_tendencia e o VGV de hoje e pct_vendido e vgv_vendido sobre ele. poc e receita_apropriada sobre vgv_vendido. custo_apropriado e o custo de vendas ja apropriado e recebido_acumulado e o caixa recebido do comprador e do banco. margem_operacional_viabilidade e margem_operacional_tendencia sao o lucro operacional somado sobre o VGV liquido somado, nao a media das margens das obras; desvio_margem_operacional e a diferenca entre elas. Fracoes (0,1 = 10%). Diretor, financeiro e leitura consultam.",
    colunas: ["obras", "vgv_bruto_tendencia", "vgv_vendido", "pct_vendido", "receita_apropriada", "poc", "custo_apropriado", "recebido_acumulado", "lucro_operacional_viabilidade", "lucro_operacional_tendencia", "margem_operacional_viabilidade", "margem_operacional_tendencia", "desvio_margem_operacional"],
    exemplos: [
      { pergunta: "Qual a margem operacional da carteira no estudo e na tendencia?", sql: "select obras, margem_operacional_viabilidade, margem_operacional_tendencia, desvio_margem_operacional from marts.dre_resumo_carteira" },
      { pergunta: "Qual o POC e o percentual vendido somando todas as obras?", sql: "select obras, vgv_bruto_tendencia, pct_vendido, poc from marts.dre_resumo_carteira" },
    ],
    perfis: ["diretor", "financeiro", "leitura"],
  },
  {
    nome: "marts.tendencia_resultado_mensal",
    descricao: "Serie mensal da DRE de viabilidade: uma linha por obra e competencia (primeiro dia do mes), gravada pela carga a cada mes. vgv_liquido, custo_vendas, despesas e lucro_operacional vem nas versoes _viabilidade (o estudo vigente naquele mes) e _tendencia (apropriado mais o que falta, se nada mudar). margem_operacional_viabilidade e margem_operacional_tendencia sao o lucro operacional sobre o VGV liquido da mesma coluna, em fracao (0,1 = 10%). A serie comeca no mes da primeira carga; para o valor de hoje use marts.dre_resumo_obra. Diretor, financeiro e leitura consultam.",
    colunas: ["centro_custo_id", "obra", "competencia", "vgv_liquido_viabilidade", "vgv_liquido_tendencia", "custo_vendas_viabilidade", "custo_vendas_tendencia", "despesas_viabilidade", "despesas_tendencia", "lucro_operacional_viabilidade", "lucro_operacional_tendencia", "margem_operacional_viabilidade", "margem_operacional_tendencia", "gravado_em"],
    exemplos: [
      { pergunta: "Como a margem operacional da Parque das Aguas andou nos ultimos 12 meses?", sql: "select competencia, margem_operacional_viabilidade, margem_operacional_tendencia from marts.tendencia_resultado_mensal where obra ilike '%parque%' and competencia >= date_trunc('month', current_date) - interval '11 months' order by competencia" },
      { pergunta: "Qual a tendencia de lucro operacional de cada obra mes a mes?", sql: "select obra, competencia, lucro_operacional_viabilidade, lucro_operacional_tendencia from marts.tendencia_resultado_mensal order by obra, competencia" },
      { pergunta: "Em que mes a margem da tendencia da Aurora ficou mais baixa?", sql: "select competencia, margem_operacional_tendencia from marts.tendencia_resultado_mensal where obra ilike '%aurora%' order by margem_operacional_tendencia limit 1" },
    ],
    perfis: ["diretor", "financeiro", "leitura"],
  },
  {
    nome: "marts.imposto_obra",
    descricao: "Gestao de imposto por obra: uma linha por obra com estudo de viabilidade vigente e aliquota de imposto informada; obra sem aliquota nao aparece. aliquota e a fracao vigente (0,0632 = 6,32%), aplicada igual sobre todas as bases, sem regra de regime; aliquota_vigencia_inicio e aliquota_informada_em dizem desde quando vale e quando foi gravada. Bases: vgv_total (VGV de hoje, vendido mais estoque), receita_apropriada (receita contabil pelo POC ate a competencia), receita_a_apropriar (vendido ainda nao apropriado), vgv_estoque (estoque a vender) e recebido_acumulado (caixa recebido do comprador e do banco). Cada imposto_ e a aliquota vezes a base do mesmo nome; imposto_recebimento usa recebido_acumulado. imposto_diferido e imposto_recebimento menos imposto_receita_apropriada, negativo quando a receita apropriada passou do recebido. imposto_a_realizar e imposto_receita_a_apropriar mais imposto_vgv_estoque. imposto_viabilidade e a linha impostos do estudo. Sao estimativas pela aliquota informada, nao a apuracao do contador nem imposto pago. Diretor, financeiro e leitura consultam.",
    colunas: ["centro_custo_id", "obra", "competencia", "aliquota", "aliquota_vigencia_inicio", "aliquota_informada_em", "vgv_total", "receita_apropriada", "receita_a_apropriar", "vgv_estoque", "recebido_acumulado", "imposto_receita_apropriada", "imposto_recebimento", "imposto_diferido", "imposto_vgv_estoque", "imposto_receita_a_apropriar", "imposto_vgv_total", "imposto_a_realizar", "imposto_viabilidade"],
    exemplos: [
      { pergunta: "Quanto de imposto ainda falta incidir em cada obra?", sql: "select obra, aliquota, imposto_receita_a_apropriar, imposto_vgv_estoque, imposto_a_realizar from marts.imposto_obra order by imposto_a_realizar desc" },
      { pergunta: "Qual o imposto diferido sobre contas a receber de cada obra?", sql: "select obra, imposto_recebimento, imposto_receita_apropriada, imposto_diferido from marts.imposto_obra order by imposto_diferido" },
      { pergunta: "O imposto sobre o VGV total passa do previsto no estudo?", sql: "select obra, aliquota, imposto_vgv_total, imposto_viabilidade, imposto_vgv_total - imposto_viabilidade as diferenca from marts.imposto_obra order by diferenca desc" },
    ],
    perfis: ["diretor", "financeiro", "leitura"],
  },
  {
    nome: "marts.balanco_mensal",
    descricao: "Balanco patrimonial por empresa (SPE) e mes, nas linhas do CPC do modelo de demonstrativos da construtora. Uma linha por empresa, competencia (primeiro dia do mes) e linha do relatorio. Sinal: ativo com saldo devedor positivo; passivo e patrimonio liquido com saldo credor positivo. valor_acumulado e a posicao no fim do mes; valor_mes e a variacao no mes. Totais: ativo_circulante, ativo_nao_circulante, total_ativo, passivo_circulante, passivo_nao_circulante, patrimonio_liquido e total_passivo_pl; grupos comecam com grupo_ (grupo_caixa_equivalentes, grupo_estoques, grupo_fornecedores e outros) ou sao realizavel_longo_prazo, bloco_investimentos e bloco_imobilizado. Linhas de conta: caixa_equivalentes, aplicacoes_financeiras, contas_receber_clientes, estoques, impostos_recuperar, fornecedores, emprestimos_bancarios, saldo_pagar_terreno, adiantamento_clientes, aporte_capital, lucros_acumulados, lucro_exercicio_corrente e outras. contas e quantas contas contabeis caem na linha; linha com contas = 0 nao tem conta mapeada e vale zero. tipo e conta, grupo ou total; nivel e o recuo de tela. Totais e grupos ja vem calculados: filtre sempre por linha e nunca some a coluna inteira nem some um total ou grupo com as linhas que o compoem, senao o valor sai em dobro. Para achar a empresa use empresa ilike. Diretor, financeiro e leitura consultam.",
    colunas: ["empresa_id", "empresa", "competencia", "linha", "rotulo", "ordem", "tipo", "nivel", "valor_mes", "valor_acumulado", "contas"],
    exemplos: [
      { pergunta: "Quanto a Aurora tinha em caixa no fim de cada mes deste ano?", sql: "select empresa, competencia, valor_acumulado as caixa_equivalentes from marts.balanco_mensal where empresa ilike '%aurora%' and linha = 'caixa_equivalentes' and competencia >= date_trunc('year', current_date) order by competencia" },
      { pergunta: "Qual o patrimonio liquido de cada empresa no ultimo mes carregado?", sql: "select empresa, competencia, valor_acumulado as patrimonio_liquido from marts.balanco_mensal where linha = 'patrimonio_liquido' and competencia = (select max(competencia) from marts.balanco_mensal) order by empresa" },
    ],
    perfis: ["diretor", "financeiro", "leitura"],
  },
  {
    nome: "marts.dfc_mensal",
    descricao: "DFC por empresa (SPE) e mes, em cinco blocos que fecham no caixa, com as mesmas linhas de conta do balanco. Uma linha por empresa, competencia (primeiro dia do mes) e linha do relatorio. Sinal: fonte de recurso positiva e uso negativo (credito menos debito); so o bloco do caixa (dfc_caixa, com caixa_equivalentes e aplicacoes_financeiras) tem o saldo devedor positivo. valor_acumulado e a posicao no fim do mes; valor_mes e a variacao no mes. Totais: dfc_lucros_acumulados (bloco 1), dfc_recursos_socios (bloco 2), dfc_recursos_terceiros (bloco 3), dfc_recursos_aplicados (bloco 4, usos), dfc_despesas_antecipadas (bloco 5, usos), dfc_caixa_apurado (soma dos cinco blocos) e dfc_caixa (caixa no balanco); com todas as contas mapeadas dfc_caixa_apurado e igual a dfc_caixa. Grupos comecam com grupo_. contas e quantas contas contabeis caem na linha. tipo e conta, grupo ou total; nivel e o recuo de tela. Totais e grupos ja vem calculados: filtre sempre por linha e nunca some a coluna inteira nem some um total ou grupo com as linhas que o compoem, senao o valor sai em dobro. Para achar a empresa use empresa ilike. Diretor, financeiro e leitura consultam.",
    colunas: ["empresa_id", "empresa", "competencia", "linha", "rotulo", "ordem", "tipo", "nivel", "valor_mes", "valor_acumulado", "contas"],
    exemplos: [
      { pergunta: "Quanto cada empresa recebeu de recursos de socios ate o ultimo mes carregado?", sql: "select empresa, competencia, valor_acumulado as recursos_socios from marts.dfc_mensal where linha = 'dfc_recursos_socios' and competencia = (select max(competencia) from marts.dfc_mensal) order by empresa" },
      { pergunta: "Quanto o caixa da Aurora variou mes a mes neste ano?", sql: "select empresa, competencia, valor_mes as variacao_caixa from marts.dfc_mensal where empresa ilike '%aurora%' and linha = 'dfc_caixa' and competencia >= date_trunc('year', current_date) order by competencia" },
    ],
    perfis: ["diretor", "financeiro", "leitura"],
  },
  {
    nome: "marts.dre_societaria_mensal",
    descricao: "DRE societaria por empresa (SPE) e mes, nos subtotais do CPC 51, calculada sem o zeramento mensal do resultado. Uma linha por empresa, competencia (primeiro dia do mes) e linha do relatorio. Sinal: credito menos debito, entao receita e positiva e custo, despesa, deducao e imposto sao negativos. valor_mes e o resultado do mes; valor_acumulado e o resultado desde o inicio da contabilidade. Totais (subtotais do CPC 51): lucro_bruto, lucro_operacional, lucro_antes_financiamento, lucro_antes_tributos e lucro_liquido; grupos: receita_liquida, grupo_custo_vendas, grupo_despesas_vendas, grupo_despesas_gerais, grupo_outras_operacionais, grupo_equivalencia, grupo_outros_ativos, grupo_receitas_financeiras, grupo_despesas_financeiras e grupo_tributos_lucro. contas e quantas contas contabeis caem na linha. tipo e conta, grupo ou total; nivel e o recuo de tela. Totais e grupos ja vem calculados: filtre sempre por linha e nunca some a coluna inteira nem some um total ou grupo com as linhas que o compoem. Nao e a DRE de viabilidade das obras (marts.dre_viabilidade). Diretor, financeiro e leitura consultam.",
    colunas: ["empresa_id", "empresa", "competencia", "linha", "rotulo", "ordem", "tipo", "nivel", "valor_mes", "valor_acumulado", "contas"],
    exemplos: [
      { pergunta: "Qual o lucro liquido de cada empresa mes a mes neste ano?", sql: "select empresa, competencia, valor_mes as lucro_liquido_mes from marts.dre_societaria_mensal where linha = 'lucro_liquido' and competencia >= date_trunc('year', current_date) order by empresa, competencia" },
      { pergunta: "Qual a receita liquida acumulada da Torre Comercial Sul?", sql: "select empresa, competencia, valor_acumulado as receita_liquida from marts.dre_societaria_mensal where empresa ilike '%torre%' and linha = 'receita_liquida' order by competencia desc limit 1" },
    ],
    perfis: ["diretor", "financeiro", "leitura"],
  },
  {
    nome: "marts.custo_incorrido_mensal",
    descricao: "Custo incorrido por empresa (SPE) e mes. Uma linha por empresa, competencia (primeiro dia do mes) e linha do relatorio. Sinal: debito menos credito, entao custo e positivo. valor_mes e o custo do mes; valor_acumulado e o custo desde o inicio da contabilidade. custo_incorrido e o total de custo_terreno, custo_projetos, custo_legalizacao e grupo_custo_construcao (custo_materiais, custo_servicos_terceiros, custo_mao_obra e custos_gerais_obra). transferencia_custo_vendas_estoque e o total de custo_unidades_vendidas (custo das unidades vendidas) e estoques. contas e quantas contas contabeis caem na linha. tipo e conta, grupo ou total; nivel e o recuo de tela. Totais e grupos ja vem calculados: filtre sempre por linha e nunca some a coluna inteira nem some um total ou grupo com as linhas que o compoem. Diretor, financeiro e leitura consultam.",
    colunas: ["empresa_id", "empresa", "competencia", "linha", "rotulo", "ordem", "tipo", "nivel", "valor_mes", "valor_acumulado", "contas"],
    exemplos: [
      { pergunta: "Quanto a Parque das Aguas ja gastou em custo de construcao?", sql: "select empresa, competencia, valor_acumulado as custo_construcao from marts.custo_incorrido_mensal where empresa ilike '%parque%' and linha = 'grupo_custo_construcao' order by competencia desc limit 1" },
    ],
    perfis: ["diretor", "financeiro", "leitura"],
  },
  {
    nome: "marts.controle_dfc",
    descricao: "Conferencia do balanco e da DFC por empresa e mes, na posicao acumulada no fim do mes (competencia e o primeiro dia do mes). caixa_apurado_acumulado e a soma dos cinco blocos da DFC e caixa_equivalentes_acumulado e o caixa no balanco; diferenca_identidade e a diferenca entre os dois. total_ativo e total_passivo_pl sao os totais do balanco e diferenca_balanco e a diferenca entre eles. As duas diferencas sao zero quando todas as contas estao mapeadas. lucros_acumulados e o bloco 1 da DFC e lucro_liquido_dre e o lucro liquido acumulado da DRE societaria; ajuste_exercicios_anteriores e a diferenca entre os dois, mostrada e nao corrigida. contas_sem_mapa e quantas contas com saldo ou movimento estao sem linha de relatorio e movimento_sem_mapa e o movimento delas em reais. A view nao tem o nome da empresa: faca join com marts.empresa_resumo por empresa_id. Diretor e financeiro consultam.",
    colunas: ["empresa_id", "competencia", "caixa_apurado_acumulado", "caixa_equivalentes_acumulado", "diferenca_identidade", "total_ativo", "total_passivo_pl", "diferenca_balanco", "lucros_acumulados", "lucro_liquido_dre", "ajuste_exercicios_anteriores", "contas_sem_mapa", "movimento_sem_mapa"],
    exemplos: [
      { pergunta: "Alguma empresa nao fecha o balanco ou a DFC no ultimo mes?", sql: "select r.nome, c.competencia, c.diferenca_identidade, c.diferenca_balanco, c.contas_sem_mapa from marts.controle_dfc c join marts.empresa_resumo r on r.empresa_id = c.empresa_id where c.competencia = r.ultima_competencia and (c.diferenca_identidade <> 0 or c.diferenca_balanco <> 0) order by r.nome" },
    ],
    perfis: ["diretor", "financeiro"],
  },
  {
    nome: "marts.empresa_resumo",
    descricao: "Uma linha por empresa (SPE ou holding) que quem pergunta ve, com o resumo do balanco, da DFC e da DRE societaria no ultimo mes carregado. nome e a razao social e nome_fantasia o nome de uso. obras e quantas obras do painel pertencem a empresa (zero na holding). primeira_competencia e ultima_competencia sao o primeiro e o ultimo mes com contabilidade carregada, nulas antes da primeira carga. caixa_equivalentes, patrimonio_liquido e lucro_liquido sao acumulados ate ultima_competencia. diferenca_identidade e o caixa apurado pela DFC contra o caixa do balanco (zero quando fecha) e contas_sem_mapa e quantas contas com saldo ou movimento estao sem linha de relatorio. Use para os numeros de hoje e para achar a empresa pelo nome (nome ilike ou nome_fantasia ilike); para a serie mes a mes use as views mensais. Diretor, financeiro e leitura consultam.",
    colunas: ["empresa_id", "nome", "nome_fantasia", "obras", "primeira_competencia", "ultima_competencia", "caixa_equivalentes", "patrimonio_liquido", "lucro_liquido", "diferenca_identidade", "contas_sem_mapa"],
    exemplos: [
      { pergunta: "Quanto cada empresa tem em caixa hoje?", sql: "select nome, ultima_competencia, caixa_equivalentes from marts.empresa_resumo order by caixa_equivalentes desc" },
    ],
    perfis: ["diretor", "financeiro", "leitura"],
  },
];

// Catalogo que vai para o prompt e para o validador de quem pergunta. perfil e o valor cru de app.perfil_atual.
export function catalogoDoPerfil(perfil: string | null): ViewCatalogo[] {
  return catalogoViews.filter((view) => !view.perfis || (perfil !== null && view.perfis.includes(perfil)));
}
