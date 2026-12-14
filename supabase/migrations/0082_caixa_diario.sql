-- Caixa diário por empresa, a partir do extrato do ERP: quanto o saldo em bancos, caixa e aplicações variou de um dia
-- para o outro (ver docs/decisoes/0032). O extrato não traz saldo; o saldo do dia parte do disponível do balancete e
-- anda com os movimentos.

-- Grupo do disponível no plano de contas: caixa, bancos e aplicações de liquidez imediata.
create function staging.conta_do_disponivel(p_conta text) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select p_conta = '1.1.1' or p_conta like '1.1.1.%'
$$;
revoke execute on function staging.conta_do_disponivel(text) from public, anon;
grant execute on function staging.conta_do_disponivel(text) to authenticated;

-- entradas e saidas ficam sem as transferências, que entre contas da mesma empresa só inflam os dois lados.
-- transferencias é o líquido do dia e, na empresa, mostra o que foi para outra do grupo. ajustes é a inicialização de
-- saldo de conta no ERP: muda o saldo sem dinheiro entrar ou sair.
create table staging.caixa_diario (
  tenant_id uuid not null references app.tenant(id) on delete cascade,
  empresa_id uuid not null references app.empresa(id) on delete cascade,
  dia date not null,
  entradas numeric not null,
  saidas numeric not null,
  transferencias numeric not null,
  ajustes numeric not null,
  movimentos integer not null,
  conciliados integer not null,
  primary key (tenant_id, empresa_id, dia)
);

alter table staging.caixa_diario enable row level security;
alter table staging.caixa_diario force row level security;
create policy leitura_empresa on staging.caixa_diario for select to authenticated
  using (tenant_id = (select app.tenant_atual()) and empresa_id in (select app.empresas_permitidas()));
create policy segundo_fator on staging.caixa_diario as restrictive for all to authenticated
  using ((select app.segundo_fator_cumprido()));
revoke all on table staging.caixa_diario from public, anon, authenticated;
grant select on table staging.caixa_diario to authenticated;

-- Movimento sem empresa (lido antes da leitura por empresa) fica em raw e não entra. Origem GE é realocação de
-- estoque, que não passa por conta. Estorno vem com valor negativo no próprio tipo, então soma no lado dele.
-- O(n log n) nos movimentos do tenant pelo distinct on; apaga e regrava na mesma transação.
create function staging.recarregar_caixa_diario(p_tenant uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('recarga:' || p_tenant::text, 0));

  delete from staging.caixa_diario where tenant_id = p_tenant;

  insert into staging.caixa_diario
    (tenant_id, empresa_id, dia, entradas, saidas, transferencias, ajustes, movimentos, conciliados)
  with movimento as (
    select distinct on (r.payload ->> 'id')
      (r.payload ->> 'companyId')::integer as empresa_origem,
      staging.data_origem(r.payload ->> 'date') as dia,
      staging.numero_origem(r.payload ->> 'value') as valor,
      lower(r.payload ->> 'type') in ('income', 'entrada') as entrada,
      lower(coalesce(r.payload ->> 'statementType', '')) as tipo,
      nullif(r.payload ->> 'reconciliationDate', '') is not null as conciliado
    from raw.registro r
    where r.tenant_id = p_tenant and r.endpoint = 'accounts-statements'
      and r.payload ->> 'companyId' ~ '^\d{1,9}$'
      and lower(r.payload ->> 'type') in ('income', 'entrada', 'expense', 'saida', 'saída')
      and upper(coalesce(r.payload ->> 'statementOrigin', '')) <> 'GE'
    order by r.payload ->> 'id', r.id desc
  ), classificado as (
    select m.*, case when m.entrada then m.valor else -m.valor end as efeito,
      m.tipo like 'transfer%' as transferencia, m.tipo like '%inicializa%' as ajuste
    from movimento m
    where m.dia is not null and m.valor is not null
  )
  select p_tenant, e.id, c.dia,
    coalesce(sum(c.valor) filter (where c.entrada and not c.transferencia and not c.ajuste), 0),
    coalesce(sum(c.valor) filter (where not c.entrada and not c.transferencia and not c.ajuste), 0),
    coalesce(sum(c.efeito) filter (where c.transferencia and not c.ajuste), 0),
    coalesce(sum(c.efeito) filter (where c.ajuste), 0),
    count(*)::integer,
    (count(*) filter (where c.conciliado))::integer
  from classificado c
  join app.empresa e on e.tenant_id = p_tenant and e.id_origem = c.empresa_origem
  group by e.id, c.dia;
end $$;
revoke execute on function staging.recarregar_caixa_diario(uuid) from public, anon, authenticated;

create view marts.caixa_diario with (security_invoker = true) as
select tenant_id, empresa_id, dia, entradas, saidas, transferencias, ajustes,
  entradas - saidas + transferencias + ajustes as variacao,
  movimentos, conciliados
from staging.caixa_diario;
revoke all on marts.caixa_diario from public, anon;
grant select on marts.caixa_diario to authenticated;

-- Variação do mês no extrato contra a do disponível no balancete, por empresa. O mês do primeiro dia lido fica de fora
-- porque a janela da carga pode começar no meio dele. Mês em que o disponível não teve lançamento ainda não foi
-- contabilizado.
-- O(d + a) em dias de extrato e linhas do disponível no balancete.
create view marts.caixa_conferencia_empresa with (security_invoker = true) as
with inicio as materialized (
  select tenant_id, date_trunc('month', min(dia)::timestamp)::date as primeiro_mes
  from staging.caixa_diario
  group by tenant_id
), extrato as (
  select tenant_id, empresa_id, date_trunc('month', dia::timestamp)::date as competencia, sum(variacao) as variacao
  from marts.caixa_diario
  group by 1, 2, 3
), contabil as (
  select tenant_id, empresa_id, competencia,
    sum(saldo_final - saldo_anterior) as variacao, sum(saldo_final) as saldo
  from staging.saldo_contabil_empresa_mensal
  where staging.conta_do_disponivel(conta)
  group by tenant_id, empresa_id, competencia
  having bool_or(debito <> 0 or credito <> 0)
)
select tenant_id, empresa_id, competencia,
  round(coalesce(x.variacao, 0), 2) as variacao_extrato,
  round(c.variacao, 2) as variacao_contabil,
  round(coalesce(x.variacao, 0) - c.variacao, 2) as diferenca,
  round(c.saldo, 2) as saldo_contabil
from extrato x
full join contabil c using (tenant_id, empresa_id, competencia)
join inicio i using (tenant_id)
where competencia > i.primeiro_mes;
revoke all on marts.caixa_conferencia_empresa from public, anon;
grant select on marts.caixa_conferencia_empresa to authenticated;

-- Empresas com extrato e de onde sai o saldo de cada uma: o disponível no fim do último mês em que o extrato confere
-- com a contabilidade ou, sem nenhum, do último mês contabilizado. Sem balancete a empresa tem variação e não tem saldo.
create view marts.caixa_empresa with (security_invoker = true) as
with faixa as (
  select tenant_id, empresa_id, min(dia) as primeiro_dia, max(dia) as ultimo_dia
  from staging.caixa_diario
  group by tenant_id, empresa_id
), ancora as (
  select distinct on (tenant_id, empresa_id) tenant_id, empresa_id, competencia, saldo_contabil, diferenca
  from marts.caixa_conferencia_empresa
  where variacao_contabil is not null
  order by tenant_id, empresa_id, (diferenca = 0) desc, competencia desc
)
select f.tenant_id, f.empresa_id, coalesce(nullif(btrim(e.nome_fantasia), ''), e.nome) as empresa,
  f.primeiro_dia, f.ultimo_dia,
  (a.competencia::timestamp + interval '1 month' - interval '1 day')::date as saldo_em,
  a.saldo_contabil as saldo,
  a.diferenca = 0 as saldo_confere
from faixa f
join app.empresa e on e.id = f.empresa_id and e.tenant_id = f.tenant_id
left join ancora a on a.tenant_id = f.tenant_id and a.empresa_id = f.empresa_id;
revoke all on marts.caixa_empresa from public, anon;
grant select on marts.caixa_empresa to authenticated;

-- Uma linha por dia corrido do período, de uma empresa ou de todas (p_empresa nulo), dentro dos dias que o extrato
-- cobre: depois do último dia lido o saldo parado pareceria caixa sem movimento. saldo soma só as empresas que têm de
-- onde partir. Empresa que o usuário não enxerga devolve zero linhas.
-- O(d) nos dias do extrato das empresas pedidas, lidos uma vez.
create function marts.caixa_periodo(p_empresa uuid, p_inicio date, p_fim date)
returns table (dia date, entradas numeric, saidas numeric, transferencias numeric, ajustes numeric, variacao numeric,
               acumulado numeric, saldo numeric, movimentos integer, conciliados integer)
language sql stable security invoker set search_path = '' as $$
  with empresa as materialized (
    select * from marts.caixa_empresa e where p_empresa is null or e.empresa_id = p_empresa
  ), movimento as materialized (
    select d.*, e.saldo_em
    from marts.caixa_diario d
    join empresa e on e.tenant_id = d.tenant_id and e.empresa_id = d.empresa_id
  ), faixa as (
    -- sem empresa, greatest e least ignorariam o nulo e o período pedido viria cheio de zeros
    select greatest(p_inicio, min(primeiro_dia)) as inicio, least(p_fim, max(ultimo_dia)) as fim
    from empresa having count(*) > 0
  ), abertura as (
    select (select sum(e.saldo) from empresa e)
      + coalesce(sum(m.variacao) filter (where m.dia < f.inicio), 0)
      - coalesce(sum(m.variacao) filter (where m.dia <= m.saldo_em), 0) as saldo
    from faixa f
    left join movimento m on m.saldo_em is not null
  ), por_dia as (
    select g::date as dia,
      coalesce(sum(m.entradas), 0) as entradas, coalesce(sum(m.saidas), 0) as saidas,
      coalesce(sum(m.transferencias), 0) as transferencias, coalesce(sum(m.ajustes), 0) as ajustes,
      coalesce(sum(m.variacao), 0) as variacao,
      coalesce(sum(m.variacao) filter (where m.saldo_em is not null), 0) as variacao_com_saldo,
      coalesce(sum(m.movimentos), 0)::integer as movimentos, coalesce(sum(m.conciliados), 0)::integer as conciliados
    from faixa f
    cross join lateral generate_series(f.inicio::timestamp, f.fim::timestamp, interval '1 day') as g
    left join movimento m on m.dia = g::date
    group by g
  )
  select p.dia, round(p.entradas, 2), round(p.saidas, 2), round(p.transferencias, 2), round(p.ajustes, 2),
    round(p.variacao, 2),
    round(sum(p.variacao) over (order by p.dia), 2),
    round(a.saldo + sum(p.variacao_com_saldo) over (order by p.dia), 2),
    p.movimentos, p.conciliados
  from por_dia p cross join abertura a
  order by p.dia
$$;
revoke execute on function marts.caixa_periodo(uuid, date, date) from public, anon;
grant execute on function marts.caixa_periodo(uuid, date, date) to authenticated;

-- A conferência de uma empresa ou da soma de todas. Empresa sem balancete no mês fica fora dos dois lados e conta em
-- empresas_sem_contabilidade; sem nenhuma contabilizada, os valores contábeis vêm nulos.
create function marts.caixa_conferencia(p_empresa uuid)
returns table (competencia date, variacao_extrato numeric, variacao_contabil numeric, diferenca numeric,
               saldo_contabil numeric, empresas_sem_contabilidade integer)
language sql stable security invoker set search_path = '' as $$
  select c.competencia,
    coalesce(sum(c.variacao_extrato) filter (where c.variacao_contabil is not null), sum(c.variacao_extrato)),
    sum(c.variacao_contabil), sum(c.diferenca), sum(c.saldo_contabil),
    (count(*) filter (where c.variacao_contabil is null))::integer
  from marts.caixa_conferencia_empresa c
  where p_empresa is null or c.empresa_id = p_empresa
  group by c.competencia
  order by c.competencia
$$;
revoke execute on function marts.caixa_conferencia(uuid) from public, anon;
grant execute on function marts.caixa_conferencia(uuid) to authenticated;
