-- Pedido reservado que espera a aprovação do job no Environment do cliente.
--
-- A 0044 expirava o reservado com 30 minutos sem batimento, como o executando. Só que o reservado ainda não
-- começou: o job está parado na aprovação, e não há batimento a esperar. Com a agenda diária (0077), o pedido
-- entra logo depois da meia-noite de São Paulo; aprovado de manhã, ele já tinha expirado, o carregador parava
-- e o dia se perdia, porque a agenda não cria um segundo pedido no mesmo dia. O reservado passa a ter o mesmo
-- prazo do pendente, contado da reserva. O executando segue com o batimento.

create or replace function app.expirar_pedidos(p_minutos_sem_batimento integer default 30, p_horas_pendente integer default 24)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_expirados integer;
begin
  with expirados as (
    update app.carga_pedido p
    set situacao = 'expirado', terminado_em = now(), atualizado_em = now(),
        erro_resumo = case p.situacao
          when 'pendente' then format('não admitido em %s horas', p_horas_pendente)
          when 'reservado' then format('não aprovado em %s horas', p_horas_pendente)
          else format('sem batimento há mais de %s minutos', p_minutos_sem_batimento)
        end
    where (p.situacao = 'executando'
           and p.atualizado_em < now() - make_interval(mins => p_minutos_sem_batimento))
       or (p.situacao = 'reservado'
           and coalesce(p.reservado_em, p.atualizado_em) < now() - make_interval(hours => p_horas_pendente))
       or (p.situacao = 'pendente' and p.criado_em < now() - make_interval(hours => p_horas_pendente))
    returning p.id
  )
  select count(*) into v_expirados from expirados;
  return v_expirados;
end $$;
revoke execute on function app.expirar_pedidos(integer, integer) from public, anon, authenticated;
