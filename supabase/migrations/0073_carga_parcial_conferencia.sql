-- Carga parcial à vista do painel e folha de conferência fechando com o ERP.
--
-- A carga que esgota a cota no meio ainda recarrega o staging com o que leu, e marts.ultima_carga a contava
-- como terminada. O carregador passa a gravar o que ficou por ler em app.carga_pendencia; somada ao ponto de
-- retomada da 0059, ela diz ao painel que os números estão incompletos.
--
-- Na folha de conferência (0072): o gerente de obra deixa de ler a folha, o pago sai da mesma fonte da visão
-- geral e uma view por tenant fecha o rodapé com os títulos distintos e o que está fora das obras.

-- Uma linha por tarefa que não terminou na última execução. O carregador apaga e regrava as linhas do tenant no
-- fim de cada execução, pela conexão do dono do banco, como app.carga_retomada. lidos e total são registros da
-- tarefa, quando ela sabe o total; tarefa que nem começou fica com os dois nulos.
create table app.carga_pendencia (
  tenant_id uuid not null references app.tenant(id) on delete cascade,
  endpoint text not null,
  lidos integer check (lidos >= 0),
  total integer check (total >= 0),
  atualizado_em timestamptz not null default now(),
  primary key (tenant_id, endpoint)
);

-- Sem política e sem grant: o painel só enxerga o resumo de app.carga_pendente.
alter table app.carga_pendencia enable row level security;
alter table app.carga_pendencia force row level security;
revoke all on app.carga_pendencia from public, anon, authenticated;

-- As duas tabelas da carga ficam fechadas (0059), então a leitura passa por uma função dona. Ela só responde
-- pelo tenant de quem pergunta, com o segundo fator cumprido, porque o schema app está exposto e qualquer
-- usuário pode chamá-la direto. Sem usuário (dono do banco), responde por qualquer tenant.
-- Duas buscas pela chave primária de cada tabela: O(1) por tenant.
create function app.carga_pendente(p_tenant uuid)
returns table (incompleta boolean, titulos_lidos integer, titulos_total integer)
language sql stable security definer set search_path = '' as $$
  select
    exists (select 1 from app.carga_pendencia p where p.tenant_id = p_tenant)
      or exists (select 1 from app.carga_retomada r where r.tenant_id = p_tenant),
    (select p.lidos from app.carga_pendencia p where p.tenant_id = p_tenant and p.endpoint = 'bills'),
    (select p.total from app.carga_pendencia p where p.tenant_id = p_tenant and p.endpoint = 'bills')
  where app.usuario_atual() is null
     or (p_tenant = app.tenant_atual() and app.segundo_fator_cumprido())
$$;

revoke execute on function app.carga_pendente(uuid) from public, anon;
grant execute on function app.carga_pendente(uuid) to authenticated;

-- Mesmas duas colunas da 0021, mais a pendência. Tenant que a função não responde fica com incompleta nula.
create or replace view marts.ultima_carga with (security_invoker = true) as
with ultima as (
  select tenant_id, max(terminado_em) as ultima_carga_em
  from app.carga_execucao
  where situacao = 'ok' and endpoint = 'staging'
  group by tenant_id
)
select u.tenant_id, u.ultima_carga_em, p.incompleta, p.titulos_lidos, p.titulos_total
from ultima u
left join lateral app.carga_pendente(u.tenant_id) p on true;

-- Título a pagar sem rateio de obra não passa no RLS de staging.titulo_pagar, que libera o título pela obra.
-- Diretor e financeiro precisam do total dele para fechar o contas a pagar com o ERP, e só do total: a função
-- dona devolve contagem e soma, nunca o título. Mesmas guardas de app.carga_pendente, mais o perfil.
-- Uma passada nos títulos com saldo do tenant e um anti-join pela chave primária do rateio: O(títulos).
create function app.titulos_sem_obra()
returns table (tenant_id uuid, titulos_sem_obra bigint, a_pagar_sem_obra numeric)
language sql stable security definer set search_path = '' as $$
  select t.tenant_id, count(*), sum(t.saldo)
  from staging.titulo_pagar t
  where t.saldo > 0
    and not exists (
      select 1 from staging.rateio_titulo rt
      where rt.tenant_id = t.tenant_id and rt.titulo_id_origem = t.id_origem
    )
    and (app.usuario_atual() is null
         or (t.tenant_id = (select app.tenant_atual())
             and (select app.perfil_atual()) in ('diretor', 'financeiro')
             and (select app.segundo_fator_cumprido())))
  group by t.tenant_id
$$;

revoke execute on function app.titulos_sem_obra() from public, anon;
grant execute on function app.titulos_sem_obra() to authenticated;

-- Mesmo corpo da 0072 com duas trocas: o pago soma a saída realizada de marts.fluxo_caixa_mensal, já
-- arredondada por obra e mês como na visão geral, e a leitura fica com o dono do banco, diretor e financeiro,
-- como marts.conferencia_origem (0046).
create or replace view marts.conferencia_financeiro with (security_invoker = true) as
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
  select tenant_id, centro_custo_id, sum(saida_realizada) as pago
  from marts.fluxo_caixa_mensal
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
left join unidades u on u.tenant_id = cc.tenant_id and u.centro_custo_id = cc.id
where (select app.usuario_atual()) is null or (select app.perfil_atual()) in ('diretor', 'financeiro');

-- Rodapé da folha, uma linha por tenant. A soma da coluna titulos_abertos conta duas vezes o título rateado
-- entre duas obras; aqui ele conta uma. O que não tem obra no rateio vem de app.titulos_sem_obra.
-- Uma passada nos títulos com saldo e uma busca pela chave primária do rateio por título: O(títulos).
create view marts.conferencia_financeiro_total with (security_invoker = true) as
with com_obra as (
  select t.tenant_id, count(*) as titulos_abertos
  from staging.titulo_pagar t
  where t.saldo > 0
    and exists (
      select 1 from staging.rateio_titulo rt
      where rt.tenant_id = t.tenant_id and rt.titulo_id_origem = t.id_origem
    )
  group by 1
)
select coalesce(c.tenant_id, s.tenant_id) as tenant_id,
  coalesce(c.titulos_abertos, 0) as titulos_abertos,
  coalesce(s.titulos_sem_obra, 0) as titulos_sem_obra,
  coalesce(s.a_pagar_sem_obra, 0) as a_pagar_sem_obra
from com_obra c
full join app.titulos_sem_obra() s on s.tenant_id = c.tenant_id
where (select app.usuario_atual()) is null or (select app.perfil_atual()) in ('diretor', 'financeiro');

revoke all on marts.conferencia_financeiro_total from public, anon;
grant select on marts.conferencia_financeiro_total to authenticated;
