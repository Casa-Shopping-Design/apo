-- Correções vistas com a carga parcial do piloto, onde falta preço, contrato, orçamento e data em parte das obras.
-- Tudo roda como quem consulta (security invoker): o RLS de staging e de app.centro_custo decide as obras.

-- Unidades sem valor por obra, contadas no banco. A contagem em TypeScript lia linhas do mapa e o teto de 1000
-- linhas da API cortava calado. Só aparece obra com alguma pendência; as demais contam zero na tela.
-- O(u) nas unidades das obras do usuário: um agrupamento sobre marts.mapa_unidades, que já lê staging.unidade
-- pelo índice unidade_obra_idx (tenant_id, centro_custo_id) quando a consulta filtra a obra.
create view marts.unidades_sem_preco_obra with (security_invoker = true) as
select tenant_id, centro_custo_id,
  (count(*) filter (where situacao in ('disponivel', 'reservada', 'proposta') and valor is null))::integer as sem_preco,
  (count(*) filter (where situacao = 'vendida' and valor is null))::integer as vendidas_sem_valor
from marts.mapa_unidades
where valor is null and situacao in ('disponivel', 'reservada', 'proposta', 'vendida')
group by 1, 2;

grant select on marts.unidades_sem_preco_obra to authenticated;

-- Obras com pelo menos uma unidade, para a lista do mapa de unidades. Lê staging.unidade direto, sem o preço
-- do mapa, porque só precisa contar. O(u) com o índice unidade_obra_idx cobrindo o agrupamento.
create view marts.unidades_por_obra with (security_invoker = true) as
with contagem as (
  select tenant_id, centro_custo_id, count(*)::integer as unidades
  from staging.unidade
  group by 1, 2
)
select cc.tenant_id, cc.id as centro_custo_id, cc.nome as obra, c.unidades
from app.centro_custo cc
join contagem c on c.tenant_id = cc.tenant_id and c.centro_custo_id = cc.id;

grant select on marts.unidades_por_obra to authenticated;

-- Preço médio do estoque só sobre as unidades com preço, como o avg de marts.estoque_tipologia; antes a unidade
-- sem preço entrava no divisor e puxava a média para baixo. O mês de hoje passa a ser o de São Paulo, o mesmo
-- dia que a tela usa para dizer se a obra já foi entregue.
create or replace view marts.estoque_obra with (security_invoker = true) as
with estoque as (
  select tenant_id, centro_custo_id,
    count(*) filter (where situacao in ('disponivel', 'reservada', 'proposta')) as unidades_estoque,
    count(*) filter (where situacao in ('disponivel', 'reservada', 'proposta') and valor is not null)
      as unidades_estoque_com_preco,
    coalesce(sum(valor) filter (where situacao in ('disponivel', 'reservada', 'proposta')), 0) as valor_estoque,
    count(*) filter (where situacao = 'vendida') as unidades_vendidas
  from marts.mapa_unidades
  group by 1, 2
), entrega as (
  select tenant_id, centro_custo_id, max(data_entrega) as data_entrega
  from staging.unidade
  group by 1, 2
), hoje as (
  select (now() at time zone 'America/Sao_Paulo')::date as dia
), base as (
  select cc.tenant_id, cc.id as centro_custo_id, cc.nome as obra,
    coalesce(e.unidades_estoque, 0) as unidades_estoque,
    coalesce(e.unidades_estoque_com_preco, 0) as unidades_estoque_com_preco,
    coalesce(e.valor_estoque, 0) as valor_estoque,
    coalesce(e.unidades_vendidas, 0) as unidades_vendidas,
    c.vendas_media_6m,
    en.data_entrega,
    (extract(year from en.data_entrega) * 12 + extract(month from en.data_entrega))
      - (extract(year from h.dia) * 12 + extract(month from h.dia)) as meses_ate_entrega
  from app.centro_custo cc
  cross join hoje h
  left join estoque e on e.tenant_id = cc.tenant_id and e.centro_custo_id = cc.id
  left join entrega en on en.tenant_id = cc.tenant_id and en.centro_custo_id = cc.id
  left join marts.cobertura_orcamento_obra c on c.tenant_id = cc.tenant_id and c.centro_custo_id = cc.id
)
select tenant_id, centro_custo_id, obra, unidades_estoque, valor_estoque, unidades_vendidas,
  case when unidades_estoque_com_preco > 0 then round(valor_estoque / unidades_estoque_com_preco, 2) end
    as preco_medio_estoque,
  vendas_media_6m,
  -- sem venda líquida positiva no período não há ritmo para projetar; nulo em vez de infinito
  case when unidades_estoque = 0 then 0
       when vendas_media_6m > 0 then round(unidades_estoque / vendas_media_6m, 1) end as meses_para_vender_estoque,
  data_entrega,
  case when meses_ate_entrega is not null then greatest(meses_ate_entrega, 0) end::integer as meses_ate_entrega
from base;

-- No mês da entrega, com a data ainda por vir, meses_ate_entrega já é zero e a tela dizia "obra entregue".
-- O alerta passa a levar a data de entrega (coluna nova no fim) e entregue é data_entrega <= hoje em São Paulo.
-- Obra entregue com estoque dispara sempre, mesmo com ritmo que arredonda o prazo para zero.
create or replace view marts.alertas_obra with (security_invoker = true) as
with ultima_execucao as (
  select distinct on (tenant_id, centro_custo_id) tenant_id, centro_custo_id, diferenca_financeiro_fisico
  from marts.execucao_fisica_obra
  order by tenant_id, centro_custo_id, competencia desc
), base as (
  select p.tenant_id, p.centro_custo_id, p.obra, p.estouro_orcamento, p.custo_orcado, p.repasse_atrasado,
    p.vencido_direto,
    p.vencido_direto / nullif(p.recebido_direto + p.a_receber_direto + p.vencido_direto, 0) as fracao_vencida,
    x.diferenca_financeiro_fisico,
    e.unidades_estoque, e.meses_para_vender_estoque, e.meses_ate_entrega, e.data_entrega,
    e.data_entrega <= (now() at time zone 'America/Sao_Paulo')::date as entregue
  from marts.posicao_financeira_obra p
  left join ultima_execucao x on x.tenant_id = p.tenant_id and x.centro_custo_id = p.centro_custo_id
  left join marts.estoque_obra e on e.tenant_id = p.tenant_id and e.centro_custo_id = p.centro_custo_id
)
select b.tenant_id, b.centro_custo_id, b.obra, a.tipo, a.valor, a.referencia, a.data_entrega
from base b
cross join lateral (values
  ('estouro_orcamento', b.estouro_orcamento, b.custo_orcado, null::date, b.estouro_orcamento > 0),
  ('repasse_atrasado', b.repasse_atrasado, null::numeric, null, b.repasse_atrasado > 0),
  ('inadimplencia_alta', b.vencido_direto, round(b.fracao_vencida, 4), null, b.fracao_vencida > 0.05),
  ('pago_a_frente_do_fisico', b.diferenca_financeiro_fisico, null, null, b.diferenca_financeiro_fisico > 0.10),
  ('estoque_apos_entrega', b.meses_para_vender_estoque, b.meses_ate_entrega::numeric, b.data_entrega,
     b.unidades_estoque > 0 and b.data_entrega is not null
     and (b.entregue or b.meses_para_vender_estoque is null or b.meses_para_vender_estoque > b.meses_ate_entrega))
) as a (tipo, valor, referencia, data_entrega, disparou)
where a.disparou;

-- custo_orcado no fim, para a tela saber qual obra não tem orçamento (zero na posição financeira). Sem
-- orçamento, resultado e margem projetados descontam só o custo lançado e não entram na comparação.
create or replace view marts.comparativo_obras with (security_invoker = true) as
with vso_12m as (
  select distinct on (tenant_id, centro_custo_id) tenant_id, centro_custo_id,
    sum(vendas_liquidas) over obra as vendas_liquidas_12m,
    estoque_inicio_mes as estoque_inicio_12m
  from marts.vso_mensal
  where competencia > date_trunc('month', current_date) - interval '12 months'
  window obra as (partition by tenant_id, centro_custo_id)
  order by tenant_id, centro_custo_id, competencia
), ultima_execucao as (
  select tenant_id, centro_custo_id, competencia, pct_fisico, pct_financeiro, diferenca_financeiro_fisico
  from marts.execucao_fisica_obra
  where competencia = date_trunc('month', current_date)
), alertas as (
  select tenant_id, centro_custo_id, count(*)::integer as alertas
  from marts.alertas_obra
  group by 1, 2
)
select p.tenant_id, p.centro_custo_id, p.obra,
  p.vgv_total, p.vgv_vendido, p.pct_vgv_vendido,
  coalesce(v.vendas_liquidas_12m, 0)::integer as vendas_liquidas_12m,
  v.estoque_inicio_12m,
  case when v.estoque_inicio_12m > 0 then round(v.vendas_liquidas_12m::numeric / v.estoque_inicio_12m, 4) end as vso_12m,
  coalesce(e.unidades_estoque, 0)::integer as unidades_estoque,
  coalesce(e.valor_estoque, 0) as valor_estoque,
  e.meses_para_vender_estoque,
  p.resultado_projetado,
  case when p.vgv_total > 0 then round(p.resultado_projetado / p.vgv_total, 4) end as margem_projetada,
  p.exposicao_maxima,
  p.caixa_atual,
  p.vencido_direto,
  round(p.vencido_direto / nullif(p.recebido_direto + p.a_receber_direto + p.vencido_direto, 0), 4) as pct_inadimplencia,
  p.repasse_atrasado,
  x.competencia as competencia_execucao,
  x.pct_fisico,
  x.pct_financeiro,
  x.diferenca_financeiro_fisico,
  coalesce(a.alertas, 0) as alertas,
  p.custo_orcado
from marts.posicao_financeira_obra p
left join vso_12m v on v.tenant_id = p.tenant_id and v.centro_custo_id = p.centro_custo_id
left join marts.estoque_obra e on e.tenant_id = p.tenant_id and e.centro_custo_id = p.centro_custo_id
left join ultima_execucao x on x.tenant_id = p.tenant_id and x.centro_custo_id = p.centro_custo_id
left join alertas a on a.tenant_id = p.tenant_id and a.centro_custo_id = p.centro_custo_id;

-- create or replace mantém o grant; repetido aqui para a migration ficar completa sozinha.
grant select on marts.estoque_obra, marts.alertas_obra, marts.comparativo_obras to authenticated;
