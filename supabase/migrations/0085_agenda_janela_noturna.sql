-- Carga agendada só à noite, das 22h à meia-noite de São Paulo, para todos os clientes (decisão do João em
-- 19/12/2026). Às 22h o expediente da construtora já acabou e a carga usa o que sobrou da cota do dia no ERP.
-- Com a 0077 o pedido de retomada nascia na primeira passagem do controlador depois da meia-noite, e a Verg vinha
-- carregando perto das 4h, quando o expediente começa e a cota do dia ainda é toda do cliente.
-- 1. horario_carga passa a 22:00 em todas as linhas e no padrão da coluna.
-- 2. app.janela_agenda_aberta diz se a hora local já passou do horario_carga. A janela fecha na meia-noite de
--    propósito: depois dela a carga gastaria a cota do dia seguinte logo no começo do dia.
-- 3. app.criar_pedidos_agendados só cria pedido dentro da janela, tanto no vencimento dos dias 1 e 15 quanto na
--    retomada diária. Ganha o parâmetro p_agora para o teste fixar o instante; o controlador chama sem argumento.
-- 4. app.reservar_pedidos só admite pedido de agenda dentro da janela do cliente. Pedido do botão segue a
--    qualquer hora: é decisão de uma pessoa no painel.
-- 5. Pedido de agenda que expirou sem nunca ter sido reservado deixa de contar como a agenda da quinzena. Sem
--    isso, o pedido do dia 1 criado às 23:50 que não fosse admitido até a meia-noite ficava pendente fora da
--    janela, expirava 24 horas depois e travava a regra do vencimento: o cliente sem pendência só voltava a
--    carregar no dia 15. Agora a passagem seguinte dentro da janela cria outro.

alter table app.origem_configuracao alter column horario_carga set default '22:00';
update app.origem_configuracao set horario_carga = '22:00' where horario_carga is distinct from '22:00';

comment on column app.origem_configuracao.horario_carga is
  'Início da janela da carga agendada, em America/Sao_Paulo; a janela vai até a meia-noite. Vale para o vencimento dos dias 1 e 15 e para a retomada diária';

-- Recebe o instante para o teste fixar a data, como app.vencimento_agenda. Horário nulo deixa a janela fechada.
create function app.janela_agenda_aberta(p_horario time, p_agora timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select (p_agora at time zone 'America/Sao_Paulo')::time >= p_horario
$$;
revoke execute on function app.janela_agenda_aberta(time, timestamptz) from public, anon, authenticated;

-- Corpo da 0077 com a janela, o p_agora e a regra 5. A assinatura muda, então a função antiga sai: com as duas,
-- a chamada sem argumento ficaria ambígua.
-- O(t) em tenants agendados, com buscas pela chave primária de carga_pendencia e carga_retomada e por índice em
-- carga_pedido (tenant_id, criado_em) para cada um.
drop function app.criar_pedidos_agendados();
create function app.criar_pedidos_agendados(p_agora timestamptz default now()) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_criados integer;
  v_inicio_dia timestamptz :=
    ((p_agora at time zone 'America/Sao_Paulo')::date)::timestamp at time zone 'America/Sao_Paulo';
begin
  perform pg_advisory_xact_lock(hashtextextended('controlador_cargas', 0));
  with vencidos as (
    select c.tenant_id
    from app.origem_configuracao c
    join app.tenant t on t.id = c.tenant_id and t.status = 'ativo'
    where c.modo_carga = 'agendado'
      and app.janela_agenda_aberta(c.horario_carga, p_agora)
      and (
        not exists (
          select 1 from app.carga_pedido p
          where p.tenant_id = c.tenant_id and p.origem = 'agenda'
            and p.criado_em >= app.vencimento_agenda(c.horario_carga, p_agora)
            and not (p.situacao = 'expirado' and p.reservado_em is null))
        or (
          (exists (select 1 from app.carga_pendencia pe where pe.tenant_id = c.tenant_id)
           or exists (select 1 from app.carga_retomada r where r.tenant_id = c.tenant_id))
          and not exists (
            select 1 from app.carga_pedido p
            where p.tenant_id = c.tenant_id and p.origem = 'agenda'
              and p.criado_em >= v_inicio_dia)
        )
      )
  ), inseridos as (
    insert into app.carga_pedido (tenant_id, origem, criado_em)
    select v.tenant_id, 'agenda', p_agora from vencidos v
    on conflict (tenant_id) where situacao in ('pendente', 'reservado', 'executando') do nothing
    returning id
  )
  select count(*) into v_criados from inseridos;
  return v_criados;
end $$;
revoke execute on function app.criar_pedidos_agendados(timestamptz) from public, anon, authenticated;

-- Corpo da 0044 com uma condição a mais: pedido de agenda só entra dentro da janela do cliente. Fora dela ele
-- espera pendente a janela da noite seguinte, dentro das 24 horas de app.expirar_pedidos.
-- O(p) em pedidos pendentes (dezenas), uma consulta.
create or replace function app.reservar_pedidos(p_teto_global integer default 3)
returns table (pedido_id bigint, tenant_id uuid, conta_origem text)
language plpgsql security definer set search_path = '' as $$
declare
  v_vagas integer;
begin
  if p_teto_global is null or p_teto_global < 1 then
    raise exception 'teto global precisa ser pelo menos 1';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('controlador_cargas', 0));
  select p_teto_global - count(*) into v_vagas
  from app.carga_pedido p
  where p.situacao in ('reservado', 'executando');
  if v_vagas <= 0 then
    return;
  end if;
  return query
  with consumo as (
    select c.tenant_id, c.sistema, c.chamadas from app.consumo_requisicoes_dia c
  ), candidatos as (
    select p.id
    from app.carga_pedido p
    join app.tenant t on t.id = p.tenant_id and t.status = 'ativo'
    join app.origem_configuracao oc on oc.tenant_id = p.tenant_id
    where p.situacao = 'pendente'
      and (p.origem <> 'agenda' or app.janela_agenda_aberta(oc.horario_carga, now()))
      and oc.cota_diaria_rest > coalesce(
        (select c.chamadas from consumo c where c.tenant_id = p.tenant_id and c.sistema = 'erp'), 0)
      and oc.cota_diaria_bulk > coalesce(
        (select c.chamadas from consumo c where c.tenant_id = p.tenant_id and c.sistema = 'erp_bulk'), 0)
      and oc.cota_diaria_crm > coalesce(
        (select c.chamadas from consumo c where c.tenant_id = p.tenant_id and c.sistema = 'crm'), 0)
    order by p.criado_em, p.id
    limit v_vagas
    for update of p skip locked
  ), reservados as (
    update app.carga_pedido p
    set situacao = 'reservado', reservado_em = now(), atualizado_em = now()
    from candidatos c
    where p.id = c.id
    returning p.id, p.tenant_id
  )
  select r.id, r.tenant_id, t.conta_origem
  from reservados r
  join app.tenant t on t.id = r.tenant_id
  order by r.id;
end $$;
revoke execute on function app.reservar_pedidos(integer) from public, anon, authenticated;
