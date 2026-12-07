-- O custo da pergunta vinha de quem chama app.concluir_pergunta, e o usuário consegue chamá-la com o próprio
-- JWT antes da rota: fechava a pergunta com custo zero e a soma do dia não subia. Agora só o custo assinado
-- pelo servidor, com a mesma chave do sql_gerado, entra como veio; sem assinatura válida grava o teto por
-- pergunta. O painel antigo, que não assina, segue funcionando e só fica mais conservador; por isso esta
-- migration vai para o banco antes do painel novo.

drop function app.concluir_pergunta(bigint, text, text, text, integer, integer, integer, integer, numeric);

create function app.concluir_pergunta(
  p_id bigint,
  p_sql_gerado text,
  p_assinatura_sql_gerado text,
  p_resultado text,
  p_linhas integer,
  p_duracao_ms integer,
  p_tokens_entrada integer,
  p_tokens_saida integer,
  p_custo numeric,
  p_assinatura_custo text default null
) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  teto numeric;
  custo_gravado numeric;
  sql_gerado_gravado text := nullif(p_sql_gerado, '');
begin
  if not app.segundo_fator_cumprido() then
    raise exception 'pergunta exige o segundo fator' using errcode = '42501';
  end if;
  if p_resultado not in ('ok', 'recusada', 'erro') then
    raise exception 'resultado inválido' using errcode = '22023';
  end if;
  if p_custo < 0 then
    raise exception 'custo inválido' using errcode = '22023';
  end if;
  if sql_gerado_gravado is not null
     and not app.assinatura_consulta_valida(format('sql_gerado:%s:%s', p_id, sql_gerado_gravado), p_assinatura_sql_gerado) then
    raise exception 'sql_gerado sem assinatura válida' using errcode = '42501';
  end if;

  -- O teto é o do tenant da pergunta, não o da sessão, para a conta bater com a reserva.
  select l.teto_por_pergunta_usd into teto
  from app.pergunta_assistente p
  cross join lateral app.limites_assistente(p.tenant_id) l
  where p.id = p_id;

  -- Seis casas, como o painel formata antes de assinar; custo nulo assina texto vazio.
  if p_assinatura_custo is not null
     and app.assinatura_consulta_valida(
           format('custo:%s:%s', p_id, coalesce(round(p_custo, 6)::text, '')), p_assinatura_custo) then
    custo_gravado := least(p_custo, teto);
  else
    custo_gravado := teto;
  end if;

  update app.pergunta_assistente
  set sql_gerado = sql_gerado_gravado,
      resultado = p_resultado,
      linhas_devolvidas = p_linhas,
      duracao_ms = p_duracao_ms,
      tokens_entrada = p_tokens_entrada,
      tokens_saida = p_tokens_saida,
      custo_estimado = custo_gravado
  where id = p_id
    and user_id = app.usuario_atual()
    and resultado = 'pendente'
    and case p_resultado
          when 'ok' then sql_executado is not null
          when 'recusada' then sql_executado is null
          else true
        end;

  if not found then
    raise exception 'pergunta não está pendente para este usuário ou o resultado não confere com a execução'
      using errcode = '42501';
  end if;
end;
$$;

revoke execute on function app.concluir_pergunta(bigint, text, text, text, integer, integer, integer, integer, numeric, text)
  from public, anon;
grant execute on function app.concluir_pergunta(bigint, text, text, text, integer, integer, integer, integer, numeric, text)
  to authenticated;
