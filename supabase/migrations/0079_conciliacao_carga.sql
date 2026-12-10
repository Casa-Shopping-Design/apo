-- Conciliação automática depois de cada carga.
--
-- A folha de conferência (0072, 0073) depende de alguém do financeiro comparar com o ERP. Antes disso, a carga
-- precisa provar que não perdeu nada no caminho: o que a API devolveu (raw) chega inteiro ao staging, e o
-- staging chega inteiro à folha. app.conciliar_carga refaz as contas pelos dois lados, grava uma linha por
-- verificação e o financeiro passa a olhar só o que divergiu.
--
-- Três camadas: completude (a carga terminou?), origem_staging (raw contra staging, lido do payload só em
-- staging.totais_origem, para trocar de ERP mexer só ali) e staging_painel (staging contra as views da folha).

create table app.conciliacao_carga (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references app.tenant(id) on delete cascade,
  pedido_id bigint references app.carga_pedido(id) on delete set null,
  verificado_em timestamptz not null default now(),
  camada text not null check (camada in ('completude', 'origem_staging', 'staging_painel')),
  verificacao text not null,
  -- endpoint, na completude
  detalhe text,
  esperado numeric,
  obtido numeric,
  diferenca numeric generated always as (obtido - esperado) stored,
  tolerancia numeric not null default 0 check (tolerancia >= 0),
  situacao text not null check (situacao in ('ok', 'divergente', 'incompleta'))
);

create index conciliacao_carga_tenant_verificado on app.conciliacao_carga (tenant_id, verificado_em desc);
create index conciliacao_carga_pedido on app.conciliacao_carga (pedido_id);

-- Diretor e financeiro do tenant, com o segundo fator, como a folha. Nenhuma política de escrita: só a função
-- dona grava.
alter table app.conciliacao_carga enable row level security;
alter table app.conciliacao_carga force row level security;
create policy leitura_conciliacao on app.conciliacao_carga for select to authenticated
  using (tenant_id = (select app.tenant_atual())
         and (select app.perfil_atual()) in ('diretor', 'financeiro'));
create policy segundo_fator on app.conciliacao_carga as restrictive for all to authenticated
  using ((select app.segundo_fator_cumprido()));
revoke all on table app.conciliacao_carga from public, anon, authenticated;
grant select on table app.conciliacao_carga to authenticated;

-- Totais do caminho REST lidos direto do payload, por uma conta independente da recarga: contagem de ids
-- distintos e soma de valores. A diferença para o staging é o que a recarga deixou de fora (unidade sem obra,
-- título sem data, parcela de contrato sem obra) ou repetiu.
-- Uma passada por endpoint no índice (tenant_id, endpoint) de raw.registro; as junções são por hash: O(registros).
create function staging.totais_origem(p_tenant uuid)
returns table (verificacao text, medida numeric)
language sql stable security definer set search_path = '' as $$
  with registro as (
    select r.endpoint, r.payload
    from raw.registro r
    where r.tenant_id = p_tenant
      and r.endpoint in ('units', 'sales-contracts', 'bills', 'accounts-statements', 'receivable-bills/installments')
  ), titulo as (
    select distinct on ((payload->>'id')::int) (payload->>'id')::int as id,
           staging.numero_origem(payload->>'totalInvoiceAmount') as valor
    from registro
    where endpoint = 'bills' and payload->>'id' ~ '^\d{1,9}$'
    order by (payload->>'id')::int
  ), titulo_receber as (
    select distinct payload->>'receivableBillId' as id
    from registro
    where endpoint = 'sales-contracts' and payload->>'receivableBillId' ~ '^\d{1,9}$'
      and payload->>'id' ~ '^\d{1,9}$'
  ), parcela_receber as (
    select distinct on (payload->>'receivableBillId', payload->>'installmentId')
           staging.numero_origem(payload->>'balanceDue') as saldo
    from registro
    where endpoint = 'receivable-bills/installments' and payload->>'receivableBillId' in (select id from titulo_receber)
      and payload->>'installmentId' ~ '^\d{1,9}$'
    order by payload->>'receivableBillId', payload->>'installmentId'
  ), movimento as (
    select payload, abs(staging.numero_origem(payload->>'value')) as valor
    from registro
    where endpoint = 'accounts-statements'
      and staging.data_origem(payload->>'date') is not null and staging.numero_origem(payload->>'value') is not null
  )
  select 'unidades', count(distinct payload->>'id')::numeric
  from registro where endpoint = 'units' and payload->>'id' ~ '^\d{1,9}$'
  union all
  select 'contratos', count(distinct payload->>'id')::numeric
  from registro where endpoint = 'sales-contracts' and payload->>'id' ~ '^\d{1,9}$'
  union all
  select 'titulos_pagar', count(*)::numeric from titulo
  union all
  select 'titulos_pagar_valor', round(coalesce(sum(valor), 0), 2) from titulo
  union all
  select 'pago', round(coalesce(sum(m.valor), 0), 2)
  from movimento m
  where coalesce(lower(m.payload->>'type') in ('expense', 'saida', 'saída'), upper(m.payload->>'statementOrigin') = 'CP')
    and m.payload->>'billId' ~ '^\d{1,9}$'
    and (m.payload->>'billId')::int in (select id from titulo)
  union all
  select 'a_receber', round(coalesce(sum(saldo), 0), 2) from parcela_receber
  union all
  select 'recebido', round(coalesce(sum(m.valor), 0), 2)
  from movimento m
  where coalesce(lower(m.payload->>'type') in ('income', 'entrada'), upper(m.payload->>'statementOrigin') = 'CR')
    and m.payload->>'installmentNumber' ~ '^\d{1,9}$'
    and m.payload->>'billId' in (select id from titulo_receber)
$$;
revoke execute on function staging.totais_origem(uuid) from public, anon, authenticated;

-- Concilia o tenant e devolve as linhas gravadas. Roda pela conexão do dono do banco, depois da recarga do
-- staging, e pega a mesma trava da recarga para não ler o staging pela metade. Tenant com Bulk fica sem a
-- camada origem_staging, porque o staging dele junta os dois caminhos e o total do REST não fecha sozinho.
-- Cada verificação é uma agregação sobre as tabelas do tenant, por índice que começa em tenant_id: O(linhas do
-- tenant). Guarda 180 dias.
create function app.conciliar_carga(p_tenant uuid, p_pedido bigint default null)
returns setof app.conciliacao_carga
language plpgsql security definer set search_path = '' as $$
declare
  -- Um momento por chamada, e não now(): duas conciliações na mesma transação continuam separadas.
  v_momento timestamptz := clock_timestamp();
  v_tem_bulk boolean;
  v_obras_com_pagar integer;
begin
  if not exists (select 1 from app.tenant where id = p_tenant) then
    raise exception 'tenant % não existe', p_tenant;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('recarga:' || p_tenant::text, 0));

  delete from app.conciliacao_carga
  where tenant_id = p_tenant and verificado_em < now() - interval '180 days';

  insert into app.conciliacao_carga (tenant_id, pedido_id, verificado_em, camada, verificacao, detalhe, esperado, obtido, situacao)
  select p_tenant, p_pedido, v_momento, 'completude', 'carga_incompleta', p.endpoint, p.total, p.lidos, 'incompleta'
  from app.carga_pendencia p
  where p.tenant_id = p_tenant
  union all
  select p_tenant, p_pedido, v_momento, 'completude', 'carga_incompleta', r.endpoint, null, null, 'incompleta'
  from app.carga_retomada r
  where r.tenant_id = p_tenant
    and not exists (select 1 from app.carga_pendencia p where p.tenant_id = p_tenant and p.endpoint = r.endpoint);

  select exists (
    select 1 from raw.registro
    where tenant_id = p_tenant and endpoint in ('outcome', 'income', 'sales', 'building-cost-estimation-items')
  ) into v_tem_bulk;

  if not v_tem_bulk then
    insert into app.conciliacao_carga (tenant_id, pedido_id, verificado_em, camada, verificacao, esperado, obtido, situacao)
    with painel as (
      select 'unidades' as verificacao, count(*)::numeric as medida from staging.unidade where tenant_id = p_tenant
      union all
      select 'contratos', count(*) from staging.contrato_venda where tenant_id = p_tenant
      union all
      select 'titulos_pagar', count(*) from staging.titulo_pagar where tenant_id = p_tenant
      union all
      select 'titulos_pagar_valor', round(coalesce(sum(valor_original), 0), 2)
      from staging.titulo_pagar where tenant_id = p_tenant
      union all
      select 'pago', round(coalesce(sum(valor), 0), 2) from staging.pagamento where tenant_id = p_tenant
      union all
      select 'a_receber', round(coalesce(sum(saldo), 0), 2) from staging.parcela_receber where tenant_id = p_tenant
      union all
      select 'recebido', round(coalesce(sum(valor), 0), 2) from staging.recebimento where tenant_id = p_tenant
    )
    select p_tenant, p_pedido, v_momento, 'origem_staging', o.verificacao, o.medida, s.medida,
           case when o.medida = s.medida then 'ok' else 'divergente' end
    from staging.totais_origem(p_tenant) o
    join painel s on s.verificacao = o.verificacao;
  end if;

  -- A folha arredonda o a pagar por obra; cada obra pode deslocar meio centavo.
  select count(*) into v_obras_com_pagar
  from marts.conferencia_financeiro
  where tenant_id = p_tenant and a_pagar_aberto <> 0;

  insert into app.conciliacao_carga (tenant_id, pedido_id, verificado_em, camada, verificacao, esperado, obtido, tolerancia, situacao)
  with folha as (
    select coalesce(sum(a_pagar_aberto), 0) as a_pagar, coalesce(sum(a_receber_aberto), 0) as a_receber,
           coalesce(sum(recebido), 0) as recebido, coalesce(sum(unidades), 0) as unidades
    from marts.conferencia_financeiro
    where tenant_id = p_tenant
  ), sem_obra as (
    select coalesce(sum(a_pagar_sem_obra), 0) as a_pagar
    from app.titulos_sem_obra()
    where tenant_id = p_tenant
  ), rateio as (
    select titulo_id_origem, sum(fracao) as fracao
    from staging.rateio_titulo
    where tenant_id = p_tenant
    group by titulo_id_origem
  ), fora_das_obras as (
    -- Parte do título rateada para departamento ou para obra fora do APO: está no staging e não em obra nenhuma.
    select coalesce(sum(t.saldo * (1 - r.fracao)), 0) as a_pagar
    from staging.titulo_pagar t
    join rateio r on r.titulo_id_origem = t.id_origem
    where t.tenant_id = p_tenant and t.saldo > 0 and r.fracao < 1
  ), staging_total as (
    select
      (select coalesce(sum(saldo), 0) from staging.titulo_pagar where tenant_id = p_tenant and saldo > 0) as a_pagar,
      (select coalesce(sum(coalesce(p.saldo_corrigido, p.saldo)), 0)
       from staging.parcela_receber p
       left join staging.contrato_venda c on c.tenant_id = p.tenant_id and c.id_origem = p.contrato_id_origem
       where p.tenant_id = p_tenant and coalesce(p.saldo_corrigido, p.saldo) > 0
         and c.situacao is distinct from '3') as a_receber,
      (select coalesce(sum(valor), 0) from staging.recebimento where tenant_id = p_tenant) as recebido,
      (select count(*) from staging.unidade where tenant_id = p_tenant) as unidades
  ), comparacao as (
    select 'a_pagar_aberto' as verificacao, round(st.a_pagar, 2) as esperado,
           round(f.a_pagar + so.a_pagar + fo.a_pagar, 2) as obtido, 0.01 * v_obras_com_pagar as tolerancia
    from staging_total st, folha f, sem_obra so, fora_das_obras fo
    union all
    select 'a_receber_aberto', round(st.a_receber, 2), round(f.a_receber, 2), 0 from staging_total st, folha f
    union all
    select 'recebido', round(st.recebido, 2), round(f.recebido, 2), 0 from staging_total st, folha f
    union all
    select 'unidades', st.unidades, f.unidades, 0 from staging_total st, folha f
  )
  select p_tenant, p_pedido, v_momento, 'staging_painel', verificacao, esperado, obtido, tolerancia,
         case when abs(obtido - esperado) <= tolerancia then 'ok' else 'divergente' end
  from comparacao;

  return query
    select * from app.conciliacao_carga
    where tenant_id = p_tenant and verificado_em = v_momento
    order by id;
end;
$$;
revoke execute on function app.conciliar_carga(uuid, bigint) from public, anon, authenticated;

-- Última conciliação de cada tenant, para a folha. Lê com o RLS de quem consulta.
-- Uma busca pelo índice (tenant_id, verificado_em) para achar a última e outra para as linhas dela.
create view marts.conciliacao_ultima with (security_invoker = true) as
select c.tenant_id, c.verificado_em, c.pedido_id, c.camada, c.verificacao, c.detalhe,
       c.esperado, c.obtido, c.diferenca, c.tolerancia, c.situacao
from app.conciliacao_carga c
where c.verificado_em = (
  select max(u.verificado_em) from app.conciliacao_carga u where u.tenant_id = c.tenant_id
);

revoke all on marts.conciliacao_ultima from public, anon;
grant select on marts.conciliacao_ultima to authenticated;
