-- Carga que para na cota continua no dia seguinte sem esperar a próxima quinzena.
--
-- Com cota de 100 a 1.000 chamadas por dia, a primeira carga de um cliente leva vários dias (ADR 0025). A agenda
-- da 0052 só criava pedido nos dias 1 e 15, e o pedido que parava na cota fechava como falha: o ciclo ficava
-- parado até a quinzena seguinte e o aviso de falha abria issue todo dia. Duas mudanças:
-- 1. app.criar_pedidos_agendados também cria um pedido por dia (dia de São Paulo) para o tenant agendado que tem
--    pendência, em app.carga_pendencia (0073) ou em app.carga_retomada (0059), até o ciclo fechar.
-- 2. app.concluir_pedido_parcial fecha como concluído, com o resumo do que falta, o pedido que parou só na cota.
--    O carregador chama esta função em vez de app.concluir_pedido; a situação continua dentro do check da 0044 e
--    a tela de carga do painel não precisa conhecer valor novo.

-- Corpo da 0052 (a última que a redefiniu) com a segunda condição. A carga_pendencia vem da 0073, que roda antes.
-- O(t) em tenants agendados, com buscas pela chave primária de carga_pendencia e carga_retomada e por índice em
-- carga_pedido (tenant_id, criado_em) para cada um.
create or replace function app.criar_pedidos_agendados() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_criados integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('controlador_cargas', 0));
  with vencidos as (
    select c.tenant_id
    from app.origem_configuracao c
    join app.tenant t on t.id = c.tenant_id and t.status = 'ativo'
    where c.modo_carga = 'agendado'
      and (
        not exists (
          select 1 from app.carga_pedido p
          where p.tenant_id = c.tenant_id and p.origem = 'agenda'
            and p.criado_em >= app.vencimento_agenda(c.horario_carga, now()))
        or (
          (exists (select 1 from app.carga_pendencia pe where pe.tenant_id = c.tenant_id)
           or exists (select 1 from app.carga_retomada r where r.tenant_id = c.tenant_id))
          and not exists (
            select 1 from app.carga_pedido p
            where p.tenant_id = c.tenant_id and p.origem = 'agenda'
              and p.criado_em >= app.inicio_do_dia_local())
        )
      )
  ), inseridos as (
    insert into app.carga_pedido (tenant_id, origem)
    select v.tenant_id, 'agenda' from vencidos v
    on conflict (tenant_id) where situacao in ('pendente', 'reservado', 'executando') do nothing
    returning id
  )
  select count(*) into v_criados from inseridos;
  return v_criados;
end $$;
revoke execute on function app.criar_pedidos_agendados() from public, anon, authenticated;

-- Mesma guarda de app.concluir_pedido (só fecha reservado ou em execução e devolve falso quando já estava fechado).
create function app.concluir_pedido_parcial(p_pedido bigint, p_resumo text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update app.carga_pedido
  set situacao = 'concluido', erro_resumo = left(p_resumo, 200), terminado_em = now(), atualizado_em = now()
  where id = p_pedido and situacao in ('reservado', 'executando');
  return found;
end $$;
revoke execute on function app.concluir_pedido_parcial(bigint, text) from public, anon, authenticated;
