-- Limites do assistente que a revisão de segurança de 07/12 achou abertos.
-- 1. O teto de 500 linhas não limitava bytes: replace aninhado ou string_agg devolvia célula de 100 MB.
--    executar_consulta passa a recusar resultado acima de 256 KB (54000), que o painel traduz.
-- 2. A soma do dia ignorava a pergunta pendente (custo nulo) e a trava era por usuário, enquanto teto e
--    franquia são por tenant: trinta perguntas em paralelo passavam com o gasto a um centavo do teto.
--    Agora a pendente conta pelo teto por pergunta, a reserva trava também o tenant e a pendente com mais de
--    dez minutos é fechada como erro, no teto, pela própria reserva.
-- 3. Pergunta acima de 500 caracteres é recusada também por RPC direta; a rota já cortava.
-- 4. app.centro_custo estava no catálogo do assistente e entregava tenant_id, id_origem e empresa_id.
--    marts.obra_nome mostra só id e nome, com o RLS de quem consulta.
-- O painel antigo segue funcionando com esta migration; o painel novo precisa dela (marts.obra_nome).

create or replace function app.reservar_pergunta(p_id_requisicao uuid, p_pergunta text) returns bigint
language plpgsql volatile security definer set search_path = '' as $$
declare
  usuario uuid := app.usuario_atual();
  tenant uuid := app.tenant_atual();
  limites record;
  perguntas_na_hora integer;
  perguntas_no_mes integer;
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

-- Mesmo corpo da 0046, com o teto de bytes depois do jsonb_agg.
create or replace function marts.executar_consulta(p_id_pergunta bigint, p_sql text, p_assinatura text) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare
  consulta refcursor;
  linhas jsonb;
  claims_antes text;
  papel_antes text;
begin
  if app.usuario_atual() is null then
    raise exception 'consulta exige usuário autenticado' using errcode = '42501';
  end if;
  if not app.assinatura_consulta_valida(p_sql, p_assinatura) then
    raise exception 'consulta sem assinatura válida' using errcode = '42501';
  end if;

  perform app.registrar_sql_executado(p_id_pergunta, p_sql, p_assinatura);

  set local transaction_read_only = on;
  -- O cronômetro é armado no início de cada comando, então esta linha não encurta a chamada em que está.
  -- Quem corta esta chamada é o statement_timeout que o PostgREST põe a partir do papel.
  set local statement_timeout = '8s';
  claims_antes := current_setting('request.jwt.claims', true);
  papel_antes := current_setting('role', true);

  -- Cursor em vez de execute: o Postgres recusa abrir cursor com mais de um comando.
  open consulta for execute format('select coalesce(jsonb_agg(l), ''[]''::jsonb) from (%s) l', p_sql);
  fetch consulta into linhas;
  close consulta;

  -- Claims ou papel diferentes na saída querem dizer que as linhas foram lidas com outro RLS.
  if current_setting('request.jwt.claims', true) is distinct from claims_antes
     or current_setting('role', true) is distinct from papel_antes then
    raise exception 'consulta alterou a identidade da sessão' using errcode = '42501';
  end if;

  -- 256 KB cobrem 500 linhas de painel com folga; acima disso o texto vem de amplificação, não de dado.
  if pg_column_size(linhas) > 262144 then
    raise exception 'resultado acima de 256 KB' using errcode = '54000';
  end if;
  return linhas;
end;
$$;

revoke execute on function marts.executar_consulta(bigint, text, text) from public, anon;
grant execute on function marts.executar_consulta(bigint, text, text) to authenticated;

create view marts.obra_nome with (security_invoker = true) as
select cc.id, cc.nome
from app.centro_custo cc;

revoke all on marts.obra_nome from public, anon;
grant select on marts.obra_nome to authenticated;
