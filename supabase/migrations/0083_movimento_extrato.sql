-- Movimento do extrato do ERP item a item e a lista do que o cliente ainda não conciliou no ERP: fase 0 da
-- conciliação bancária (docs/planejamento/conciliacao-bancaria.md e docs/decisoes/0033). Só dado do ERP; nada vem
-- do banco. O caixa diário da 0082 passa a ser somado daqui, para as duas leituras nunca divergirem.

-- valor fica como a origem manda: estorno vem negativo no próprio tipo. efeito, nas views, já traz o sinal do caixa.
-- categoria separa o que muda o caixa da empresa (movimento) do que só passa entre contas ou só acerta saldo.
-- Sem histórico, documento nem conta: a pessoa acha o lançamento no ERP pelo id, pelo título e pela parcela.
create table staging.movimento_extrato (
  tenant_id uuid not null references app.tenant(id) on delete cascade,
  empresa_id uuid not null references app.empresa(id) on delete cascade,
  id_origem bigint not null,
  dia date not null,
  valor numeric not null,
  entrada boolean not null,
  categoria text not null check (categoria in ('movimento', 'transferencia', 'ajuste')),
  operacao text,
  origem text,
  id_titulo bigint,
  parcela integer,
  conciliado boolean not null,
  conciliado_em date,
  primary key (tenant_id, id_origem)
);
-- A lista de pendências lê só o que não foi conciliado, que é a menor parte.
create index movimento_extrato_pendente on staging.movimento_extrato (tenant_id, empresa_id, dia)
  where not conciliado;

alter table staging.movimento_extrato enable row level security;
alter table staging.movimento_extrato force row level security;
create policy leitura_empresa on staging.movimento_extrato for select to authenticated
  using (tenant_id = (select app.tenant_atual()) and empresa_id in (select app.empresas_permitidas()));
create policy segundo_fator on staging.movimento_extrato as restrictive for all to authenticated
  using ((select app.segundo_fator_cumprido()));
revoke all on table staging.movimento_extrato from public, anon, authenticated;
grant select on table staging.movimento_extrato to authenticated;

-- Mesma leitura da 0082, agora gravada linha a linha antes de somar por dia. Movimento sem empresa fica em raw;
-- origem GE é realocação de estoque e não passa por conta. Sem id numérico o movimento não tem chave e fica de
-- fora; a 0082 o contava, mas a carga grava pelo id e não houve caso na demo nem no cliente.
-- O(n log n) nos movimentos do tenant pelo distinct on; apaga e regrava as duas tabelas na mesma transação.
create or replace function staging.recarregar_caixa_diario(p_tenant uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('recarga:' || p_tenant::text, 0));

  delete from staging.movimento_extrato where tenant_id = p_tenant;

  insert into staging.movimento_extrato
    (tenant_id, empresa_id, id_origem, dia, valor, entrada, categoria, operacao, origem, id_titulo, parcela,
     conciliado, conciliado_em)
  with movimento as (
    select distinct on (r.payload ->> 'id')
      (r.payload ->> 'id')::bigint as id_origem,
      (r.payload ->> 'companyId')::integer as empresa_origem,
      staging.data_origem(r.payload ->> 'date') as dia,
      staging.numero_origem(r.payload ->> 'value') as valor,
      lower(r.payload ->> 'type') in ('income', 'entrada') as entrada,
      lower(coalesce(r.payload ->> 'statementType', '')) as tipo,
      nullif(btrim(r.payload ->> 'statementType'), '') as operacao,
      nullif(btrim(r.payload ->> 'statementOrigin'), '') as origem,
      case when r.payload ->> 'billId' ~ '^\d{1,15}$' then (r.payload ->> 'billId')::bigint end as id_titulo,
      case when r.payload ->> 'installmentNumber' ~ '^\d{1,9}$' then (r.payload ->> 'installmentNumber')::integer end
        as parcela,
      nullif(r.payload ->> 'reconciliationDate', '') is not null as conciliado,
      staging.data_origem(r.payload ->> 'reconciliationDate') as conciliado_em
    from raw.registro r
    where r.tenant_id = p_tenant and r.endpoint = 'accounts-statements'
      and r.payload ->> 'id' ~ '^\d{1,15}$'
      and r.payload ->> 'companyId' ~ '^\d{1,9}$'
      and lower(r.payload ->> 'type') in ('income', 'entrada', 'expense', 'saida', 'saída')
      and upper(coalesce(r.payload ->> 'statementOrigin', '')) <> 'GE'
    order by r.payload ->> 'id', r.id desc
  )
  select p_tenant, e.id, m.id_origem, m.dia, m.valor, m.entrada,
    case when m.tipo like '%inicializa%' then 'ajuste' when m.tipo like 'transfer%' then 'transferencia'
         else 'movimento' end,
    m.operacao, m.origem, m.id_titulo, m.parcela, m.conciliado, m.conciliado_em
  from movimento m
  join app.empresa e on e.tenant_id = p_tenant and e.id_origem = m.empresa_origem
  where m.dia is not null and m.valor is not null;

  delete from staging.caixa_diario where tenant_id = p_tenant;

  insert into staging.caixa_diario
    (tenant_id, empresa_id, dia, entradas, saidas, transferencias, ajustes, movimentos, conciliados)
  select p_tenant, m.empresa_id, m.dia,
    coalesce(sum(m.valor) filter (where m.entrada and m.categoria = 'movimento'), 0),
    coalesce(sum(m.valor) filter (where not m.entrada and m.categoria = 'movimento'), 0),
    coalesce(sum(case when m.entrada then m.valor else -m.valor end) filter (where m.categoria = 'transferencia'), 0),
    coalesce(sum(case when m.entrada then m.valor else -m.valor end) filter (where m.categoria = 'ajuste'), 0),
    count(*)::integer,
    (count(*) filter (where m.conciliado))::integer
  from staging.movimento_extrato m
  where m.tenant_id = p_tenant
  group by m.empresa_id, m.dia;
end $$;
revoke execute on function staging.recarregar_caixa_diario(uuid) from public, anon, authenticated;

-- Um movimento por linha do que ainda não tem data de conciliação no ERP. A idade conta do dia de hoje em São Paulo.
-- Pode trazer conta que o cliente nunca concilia (caixa físico, por exemplo): o extrato não diz a conta.
create view marts.extrato_pendente with (security_invoker = true) as
select m.tenant_id, m.empresa_id, coalesce(nullif(btrim(e.nome_fantasia), ''), e.nome) as empresa,
  m.id_origem, m.dia, case when m.entrada then m.valor else -m.valor end as efeito, m.categoria, m.operacao,
  m.origem, m.id_titulo, m.parcela,
  (now() at time zone 'America/Sao_Paulo')::date - m.dia as idade_dias
from staging.movimento_extrato m
join app.empresa e on e.id = m.empresa_id and e.tenant_id = m.tenant_id
where not m.conciliado;
revoke all on marts.extrato_pendente from public, anon;
grant select on marts.extrato_pendente to authenticated;

-- Por empresa: quanto dos últimos 90 dias de extrato está conciliado e quanto falta, por faixa de idade.
-- O(n) nos movimentos do tenant, lidos uma vez.
create view marts.extrato_conciliacao_empresa with (security_invoker = true) as
with base as (
  select m.*, (now() at time zone 'America/Sao_Paulo')::date - m.dia as idade,
    case when m.entrada then m.valor else -m.valor end as efeito
  from staging.movimento_extrato m
)
select b.tenant_id, b.empresa_id, coalesce(nullif(btrim(e.nome_fantasia), ''), e.nome) as empresa,
  max(b.dia) as ultimo_dia,
  (count(*) filter (where b.idade <= 90))::integer as movimentos_90_dias,
  (count(*) filter (where b.idade <= 90 and b.conciliado))::integer as conciliados_90_dias,
  (count(*) filter (where not b.conciliado))::integer as pendentes,
  (count(*) filter (where not b.conciliado and b.idade <= 7))::integer as pendentes_ate_7_dias,
  (count(*) filter (where not b.conciliado and b.idade between 8 and 30))::integer as pendentes_8_a_30_dias,
  (count(*) filter (where not b.conciliado and b.idade between 31 and 90))::integer as pendentes_31_a_90_dias,
  (count(*) filter (where not b.conciliado and b.idade > 90))::integer as pendentes_acima_90_dias,
  round(coalesce(sum(b.efeito) filter (where not b.conciliado and b.efeito > 0), 0), 2) as pendente_entradas,
  round(coalesce(sum(b.efeito) filter (where not b.conciliado and b.efeito < 0), 0), 2) as pendente_saidas,
  min(b.dia) filter (where not b.conciliado) as pendente_mais_antigo
from base b
join app.empresa e on e.id = b.empresa_id and e.tenant_id = b.tenant_id
group by b.tenant_id, b.empresa_id, e.nome_fantasia, e.nome;
revoke all on marts.extrato_conciliacao_empresa from public, anon;
grant select on marts.extrato_conciliacao_empresa to authenticated;

-- A tabela nasce vazia; sem esta recarga o quadro ficaria em branco até a próxima carga, que na demo leva até 15 dias.
select staging.recarregar_caixa_diario(t.id) from app.tenant t;
