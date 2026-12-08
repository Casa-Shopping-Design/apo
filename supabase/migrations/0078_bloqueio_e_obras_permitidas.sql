-- Duas correções de acesso.
--
-- Conta bloqueada: a 0071 diz que o bloqueio fecha tudo na hora porque tenant_atual() devolve nulo, mas isso só
-- vale para o que passa por app.vinculos_vivos. As funções abaixo conferiam app.usuario_tenant ou
-- app.operador_plataforma direto, sem olhar app.usuario.situacao: com o access token ainda válido, o financeiro
-- bloqueado pedia carga até o teto do dia e gastava a cota do ERP do cliente, e o operador bloqueado seguia
-- operador. Agora o papel de operador só sai de app.operador_ativo, e o vínculo próprio só vale com conta ativa.
--
-- Obras permitidas: o filtro chamava perfil_atual() e vinculos_vivos() uma vez por linha de app.centro_custo,
-- e cada perfil_atual() refaz tenant_atual() e vinculos_vivos(). Toda política por obra passa por aqui. A
-- sessão passa a ser lida uma vez, numa CTE materializada, e só depois junta com as obras. O conjunto devolvido
-- é o mesmo. app.empresas_permitidas() ganha a mesma forma.

-- Papel do operador só para conta ativa; nulo para quem não é operador ou está bloqueado.
create function app.operador_ativo(p_usuario uuid) returns text
language sql stable security definer set search_path = '' as $$
  select o.papel
  from app.operador_plataforma o
  join app.usuario u on u.id = o.user_id and u.situacao = 'ativo'
  where o.user_id = p_usuario
$$;
revoke execute on function app.operador_ativo(uuid) from public, anon, authenticated;

create or replace function app.e_operador() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.operador_ativo(app.usuario_atual()) is not null
$$;

create or replace function app.papel_operador() returns text
language sql stable security definer set search_path = '' as $$
  select app.operador_ativo(app.usuario_atual())
$$;

create or replace function app.listar_clientes_operador() returns table (id uuid, razao_social text)
language sql stable security definer set search_path = '' as $$
  select t.id, t.razao_social
  from app.tenant t
  where app.sessao_com_segundo_fator()
    and app.operador_ativo(app.usuario_atual()) is not null
  order by t.razao_social, t.id
$$;

-- O vínculo confere a conta ativa direto, e não por vinculos_vivos, para o diretor de cliente suspenso seguir
-- recebendo "Cliente não está ativo para carga" e seguir cancelando pedido pendente, como antes.
create or replace function app.pedir_carga(p_tenant uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := app.usuario_atual();
  v_status text;
  v_teto integer;
  v_pedido bigint;
  v_hoje integer;
begin
  if v_usuario is null then
    raise exception 'Entre no painel para pedir a carga.' using errcode = 'PT401';
  end if;
  if not app.sessao_com_segundo_fator() then
    raise exception 'Confirme o segundo fator antes de pedir a carga.' using errcode = 'PT401';
  end if;
  if not (
    app.operador_ativo(v_usuario) is not null
    or exists (
      select 1 from app.usuario_tenant ut
      join app.usuario u on u.id = ut.user_id and u.situacao = 'ativo'
      where ut.user_id = v_usuario and ut.tenant_id = p_tenant and ut.perfil in ('diretor', 'financeiro'))
  ) then
    raise exception 'Só diretor e financeiro do cliente pedem carga.' using errcode = 'PT403';
  end if;

  select t.status into v_status from app.tenant t where t.id = p_tenant;
  if v_status is distinct from 'ativo' then
    raise exception 'Cliente não está ativo para carga; fale com o suporte.' using errcode = 'PT403';
  end if;
  select c.teto_pedidos_manuais_dia into v_teto from app.origem_configuracao c where c.tenant_id = p_tenant;
  if v_teto is null then
    raise exception 'Cliente ainda sem configuração de carga; fale com o suporte.' using errcode = 'PT403';
  end if;

  -- Dois cliques ao mesmo tempo passariam juntos pela contagem; a trava serializa por tenant.
  perform pg_advisory_xact_lock(hashtextextended('carga_pedido:' || p_tenant::text, 0));
  select p.id into v_pedido
  from app.carga_pedido p
  where p.tenant_id = p_tenant and p.situacao in ('pendente', 'reservado', 'executando')
  order by p.id
  limit 1;
  if v_pedido is not null then
    return v_pedido;
  end if;

  select count(*) into v_hoje
  from app.carga_pedido p
  where p.tenant_id = p_tenant and p.origem = 'botao' and p.criado_em >= app.inicio_do_dia_local();
  if v_hoje >= v_teto then
    raise exception 'Limite de % pedidos manuais por dia atingido; a próxima carga pode ser pedida amanhã.', v_teto
      using errcode = 'PT429';
  end if;

  insert into app.carga_pedido (tenant_id, origem, solicitante_id)
  values (p_tenant, 'botao', v_usuario)
  returning id into v_pedido;
  return v_pedido;
end $$;

create or replace function app.cancelar_pedido(p_pedido bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := app.usuario_atual();
  v_tenant uuid;
  v_situacao text;
begin
  if v_usuario is null or not app.sessao_com_segundo_fator() then
    raise exception 'Entre no painel e confirme o segundo fator para cancelar o pedido.' using errcode = 'PT401';
  end if;
  select p.tenant_id, p.situacao into v_tenant, v_situacao from app.carga_pedido p where p.id = p_pedido;
  if v_tenant is null or not (
    app.operador_ativo(v_usuario) is not null
    or exists (
      select 1 from app.usuario_tenant ut
      join app.usuario u on u.id = ut.user_id and u.situacao = 'ativo'
      where ut.user_id = v_usuario and ut.tenant_id = v_tenant and ut.perfil in ('diretor', 'financeiro'))
  ) then
    raise exception 'Pedido não encontrado ou sem permissão para cancelar.' using errcode = 'PT403';
  end if;
  if v_situacao <> 'pendente' then
    raise exception 'Só pedido ainda na fila pode ser cancelado.' using errcode = 'PT409';
  end if;
  update app.carga_pedido
  set situacao = 'cancelado', terminado_em = now(), atualizado_em = now()
  where id = p_pedido and situacao = 'pendente';
end $$;

create or replace function app.pedir_acesso_suporte(p_tenant uuid, p_motivo text, p_horas integer default 2) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := app.usuario_atual();
  v_id bigint;
begin
  if v_usuario is null or not app.sessao_com_segundo_fator() then
    raise exception 'Entre no painel e confirme o segundo fator para pedir acesso.' using errcode = 'PT401';
  end if;
  if app.operador_ativo(v_usuario) is null then
    raise exception 'Só o operador da plataforma pede acesso de suporte.' using errcode = 'PT403';
  end if;
  if not exists (select 1 from app.tenant t where t.id = p_tenant and t.status = 'ativo') then
    raise exception 'Cliente não encontrado ou sem acesso.' using errcode = 'PT403';
  end if;
  if exists (select 1 from app.usuario_tenant ut where ut.user_id = v_usuario and ut.tenant_id = p_tenant) then
    raise exception 'Você já tem vínculo com este cliente; não precisa de janela de suporte.' using errcode = 'PT409';
  end if;
  if exists (select 1 from app.acesso_suporte s
             where s.user_id = v_usuario and s.tenant_id = p_tenant
               and (s.situacao = 'pendente' or (s.situacao = 'aceito' and now() < s.fim))) then
    raise exception 'Já existe pedido ou janela aberta para este cliente.' using errcode = 'PT409';
  end if;
  insert into app.acesso_suporte (tenant_id, user_id, motivo, horas)
  values (p_tenant, v_usuario, p_motivo, p_horas)
  returning id into v_id;
  perform app.registrar_evento(p_tenant, 'suporte_pedido', v_usuario,
    jsonb_build_object('acesso_id', v_id, 'horas', p_horas, 'perfil', 'leitura'));
  return v_id;
end $$;

-- O próprio suporte encerra a janela dele só com a conta ativa, como as outras ações. O papel nulo não pode
-- chegar ao if: not (false or nulo) é nulo, e o if deixaria passar.
create or replace function app.encerrar_acesso_suporte(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := app.usuario_atual();
  v_janela record;
begin
  if v_usuario is null or not app.sessao_com_segundo_fator() then
    raise exception 'Entre no painel e confirme o segundo fator para encerrar.' using errcode = 'PT401';
  end if;
  select s.id, s.tenant_id, s.user_id, s.situacao, s.fim into v_janela from app.acesso_suporte s where s.id = p_id;
  if v_janela.id is null or not (
    (v_janela.user_id = v_usuario
     and exists (select 1 from app.usuario u where u.id = v_usuario and u.situacao = 'ativo'))
    or (v_janela.tenant_id = app.tenant_atual() and coalesce(app.perfil_atual(), '') = 'diretor')
    or app.operador_ativo(v_usuario) is not distinct from 'administrador'
  ) then
    raise exception 'Janela não encontrada ou sem permissão para encerrar.' using errcode = 'PT403';
  end if;
  if v_janela.situacao <> 'aceito' or now() >= v_janela.fim then
    raise exception 'Esta janela já não está aberta.' using errcode = 'PT409';
  end if;
  update app.acesso_suporte set situacao = 'encerrado', fim = now() where id = p_id;
  perform app.registrar_evento(v_janela.tenant_id, 'suporte_encerrado', v_janela.user_id,
    jsonb_build_object('acesso_id', p_id));
end $$;

-- O(obras do tenant): a sessão sai uma vez; cada obra custa uma busca em usuario_centro_custo pela chave.
-- vinculos_vivos devolve no máximo uma linha por tenant (0050), então o vínculo do tenant atual dá o perfil e a
-- origem que perfil_atual() e o exists da janela de suporte davam.
create or replace function app.obras_permitidas() returns setof uuid
language sql stable security definer set search_path = '' as $$
  with sessao as materialized (
    select app.usuario_atual() as usuario_id, app.tenant_atual() as tenant_id
  ),
  vinculo as materialized (
    select s.usuario_id, s.tenant_id, v.perfil, v.origem
    from sessao s
    left join app.vinculos_vivos(s.usuario_id) v on v.tenant_id = s.tenant_id
  )
  select cc.id
  from vinculo v
  join app.centro_custo cc on cc.tenant_id = v.tenant_id
  where v.perfil in ('diretor', 'financeiro')
    or v.origem = 'suporte'
    or exists (
      select 1 from app.usuario_centro_custo ucc
      where ucc.user_id = v.usuario_id and ucc.centro_custo_id = cc.id
    )
$$;

create or replace function app.empresas_permitidas() returns setof uuid
language sql stable security definer set search_path = '' as $$
  with sessao as materialized (
    select app.tenant_atual() as tenant_id, app.perfil_atual() as perfil
  ),
  obras as materialized (
    select o.id from app.obras_permitidas() as o (id)
  )
  select e.id
  from sessao s
  join app.empresa e on e.tenant_id = s.tenant_id
  where s.perfil in ('diretor', 'financeiro')
    or (
      s.perfil = 'leitura'
      and exists (
        select 1 from app.centro_custo cc
        where cc.tenant_id = e.tenant_id and cc.empresa_id = e.id_origem
      )
      and not exists (
        select 1 from app.centro_custo cc
        where cc.tenant_id = e.tenant_id and cc.empresa_id = e.id_origem
          and cc.id not in (select o.id from obras o)
      )
    )
$$;
