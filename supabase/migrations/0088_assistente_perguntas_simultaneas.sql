-- Perguntas abertas ao mesmo tempo no assistente. A 0075 limitava 30 por hora e o gasto do dia, mas não quantas
-- ficavam em andamento juntas: um usuário abria vinte de uma vez, cada uma podendo segurar uma consulta de 8 s
-- no banco que é de todos os clientes. A reserva passa a recusar a terceira aberta do usuário e a sétima do
-- cliente, com o mesmo P0001 'limite' do limite por hora, que o painel já traduz.
-- O corpo é o da 0075 com esse trecho a mais. O painel publicado antes segue funcionando.
-- Custo: duas contagens numa janela de 2 minutos, por pergunta_assistente_usuario_criado_idx e
-- pergunta_assistente_tenant_criado_idx; poucas linhas por reserva, sem índice novo.
create or replace function app.reservar_pergunta(p_id_requisicao uuid, p_pergunta text) returns bigint
language plpgsql volatile security definer set search_path = '' as $$
declare
  usuario uuid := app.usuario_atual();
  tenant uuid := app.tenant_atual();
  limites record;
  perguntas_na_hora integer;
  perguntas_no_mes integer;
  abertas_do_usuario integer;
  abertas_do_tenant integer;
  gasto_no_dia numeric;
  inicio_do_dia timestamptz;
  inicio_do_mes timestamptz;
  id_reservado bigint;
begin
  if usuario is null or tenant is null then
    raise exception 'pergunta exige usuário ligado a uma construtora' using errcode = '42501';
  end if;
  if not app.segundo_fator_cumprido() then
    raise exception 'pergunta exige o segundo fator' using errcode = '42501';
  end if;
  if p_pergunta is null or length(p_pergunta) = 0 then
    raise exception 'pergunta vazia' using errcode = '22023';
  end if;
  if length(p_pergunta) > 500 then
    raise exception 'pergunta acima de 500 caracteres' using errcode = '22023';
  end if;

  -- Usuário antes do tenant, sempre nessa ordem: duas reservas nunca esperam uma pela outra em ciclo.
  perform pg_advisory_xact_lock(hashtext('pergunta_assistente'), hashtext(usuario::text));
  perform pg_advisory_xact_lock(hashtext('pergunta_assistente_tenant'), hashtext(tenant::text));

  select * into limites from app.limites_assistente(tenant);

  -- A rota termina em 60 s; pendente de dez minutos é função que morreu sem fechar a reserva.
  update app.pergunta_assistente
  set resultado = 'erro', custo_estimado = limites.teto_por_pergunta_usd
  where tenant_id = tenant
    and resultado = 'pendente'
    and criado_em < now() - interval '10 minutes';

  -- Pendente de até dois minutos conta como pergunta em andamento: a rota fecha em 60 s, e a que morreu sem
  -- fechar deixa de segurar o usuário depois disso. O usuário é contado em todos os clientes dele.
  select count(*) into abertas_do_usuario
  from app.pergunta_assistente
  where user_id = usuario and criado_em >= now() - interval '2 minutes' and resultado = 'pendente';
  select count(*) into abertas_do_tenant
  from app.pergunta_assistente
  where tenant_id = tenant and criado_em >= now() - interval '2 minutes' and resultado = 'pendente';
  if abertas_do_usuario >= 2 or abertas_do_tenant >= 6 then
    raise exception 'limite' using errcode = 'P0001';
  end if;

  select count(*) into perguntas_na_hora
  from app.pergunta_assistente
  where user_id = usuario and criado_em >= now() - interval '1 hour';
  if perguntas_na_hora >= limites.perguntas_por_hora then
    raise exception 'limite' using errcode = 'P0001';
  end if;

  inicio_do_dia := date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  select coalesce(sum(coalesce(custo_estimado, limites.teto_por_pergunta_usd)), 0) into gasto_no_dia
  from app.pergunta_assistente
  where tenant_id = tenant and criado_em >= inicio_do_dia;
  if gasto_no_dia >= limites.teto_diario_usd then
    raise exception 'teto' using errcode = 'P0001';
  end if;

  if limites.perguntas_mes is not null then
    inicio_do_mes := date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
    select count(*) into perguntas_no_mes
    from app.pergunta_assistente
    where tenant_id = tenant and criado_em >= inicio_do_mes;
    if perguntas_no_mes >= limites.perguntas_mes then
      raise exception 'franquia' using errcode = 'P0001';
    end if;
  end if;

  insert into app.pergunta_assistente (user_id, tenant_id, id_requisicao, pergunta, resultado)
  values (usuario, tenant, p_id_requisicao, p_pergunta, 'pendente')
  returning id into id_reservado;
  return id_reservado;
end;
$$;

revoke execute on function app.reservar_pergunta(uuid, text) from public, anon;
grant execute on function app.reservar_pergunta(uuid, text) to authenticated;
