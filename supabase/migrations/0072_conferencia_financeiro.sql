-- Folha de conferência com o financeiro do cliente: por obra, quantos títulos a pagar e parcelas a receber
-- estão em aberto e quanto somam, quanto já foi pago e recebido e quantas unidades há em cada situação. As
-- contagens são o que o financeiro bate primeiro contra os relatórios do ERP; os valores seguem as mesmas
-- regras de marts.fluxo_caixa_mensal (título pelo rateio, parcela de distrato fora, vencido antes de hoje),
-- para a folha não divergir das outras telas.
-- Cada bloco agrega uma vez por obra e junta por chave com índice: O(títulos + parcelas + unidades).

create view marts.conferencia_financeiro with (security_invoker = true) as
with pagar as (
  select rt.tenant_id, rt.centro_custo_id,
    count(*) as titulos_abertos,
    round(sum(t.saldo * rt.fracao), 2) as a_pagar_aberto,
    round(coalesce(sum(t.saldo * rt.fracao) filter (where t.vencimento < current_date), 0), 2) as a_pagar_vencido
  from staging.titulo_pagar t
  join staging.rateio_titulo rt on rt.tenant_id = t.tenant_id and rt.titulo_id_origem = t.id_origem
  where t.saldo > 0
  group by 1, 2
), pago as (
  select rt.tenant_id, rt.centro_custo_id, round(sum(pg.valor * rt.fracao), 2) as pago
  from staging.pagamento pg
  join staging.rateio_titulo rt on rt.tenant_id = pg.tenant_id and rt.titulo_id_origem = pg.titulo_id_origem
  group by 1, 2
), receber as (
  select p.tenant_id, p.centro_custo_id,
    count(*) as parcelas_abertas,
    sum(coalesce(p.saldo_corrigido, p.saldo)) as a_receber_aberto,
    coalesce(sum(coalesce(p.saldo_corrigido, p.saldo)) filter (where p.vencimento < current_date), 0) as a_receber_vencido
  from staging.parcela_receber p
  left join staging.contrato_venda c on c.tenant_id = p.tenant_id and c.id_origem = p.contrato_id_origem
  where coalesce(p.saldo_corrigido, p.saldo) > 0 and c.situacao is distinct from '3'
  group by 1, 2
), recebido as (
  select tenant_id, centro_custo_id, sum(valor) as recebido
  from staging.recebimento
  group by 1, 2
), unidades as (
  select tenant_id, centro_custo_id,
    count(*) as unidades,
    count(*) filter (where situacao = 'disponivel') as unidades_disponiveis,
    count(*) filter (where situacao in ('reservada', 'proposta')) as unidades_reservadas,
    count(*) filter (where situacao = 'vendida') as unidades_vendidas,
    coalesce(sum(valor) filter (where situacao = 'disponivel'), 0) as estoque_disponivel,
    count(*) filter (where situacao = 'disponivel' and valor is null) as disponiveis_sem_valor
  from marts.mapa_unidades
  group by 1, 2
)
select cc.tenant_id, cc.id as centro_custo_id, cc.nome as obra,
  cc.id_origem as obra_id_origem, cc.empresa_id as empresa_id_origem,
  coalesce(pg.titulos_abertos, 0) as titulos_abertos,
  coalesce(pg.a_pagar_aberto, 0) as a_pagar_aberto,
  coalesce(pg.a_pagar_vencido, 0) as a_pagar_vencido,
  coalesce(pp.pago, 0) as pago,
  coalesce(r.parcelas_abertas, 0) as parcelas_abertas,
  coalesce(r.a_receber_aberto, 0) as a_receber_aberto,
  coalesce(r.a_receber_vencido, 0) as a_receber_vencido,
  coalesce(rc.recebido, 0) as recebido,
  coalesce(u.unidades, 0) as unidades,
  coalesce(u.unidades_disponiveis, 0) as unidades_disponiveis,
  coalesce(u.unidades_reservadas, 0) as unidades_reservadas,
  coalesce(u.unidades_vendidas, 0) as unidades_vendidas,
  coalesce(u.estoque_disponivel, 0) as estoque_disponivel,
  coalesce(u.disponiveis_sem_valor, 0) as disponiveis_sem_valor
from app.centro_custo cc
left join pagar pg on pg.tenant_id = cc.tenant_id and pg.centro_custo_id = cc.id
left join pago pp on pp.tenant_id = cc.tenant_id and pp.centro_custo_id = cc.id
left join receber r on r.tenant_id = cc.tenant_id and r.centro_custo_id = cc.id
left join recebido rc on rc.tenant_id = cc.tenant_id and rc.centro_custo_id = cc.id
left join unidades u on u.tenant_id = cc.tenant_id and u.centro_custo_id = cc.id;

revoke all on marts.conferencia_financeiro from public, anon;
grant select on marts.conferencia_financeiro to authenticated;
