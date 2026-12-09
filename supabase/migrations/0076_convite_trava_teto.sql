-- Dois ajustes de revisão em funções da 0071, sem tabela nova.
-- 1. Corrida entre bloquear a pessoa e ela aceitar convite de outro cliente: responder_convite e
--    alterar_situacao_usuario passam a travar a linha da pessoa em app.usuario.
-- 2. Teto de 20 convites por hora e por cliente em convidar_usuario. O filtro (tenant, data) cai no índice
--    evento_auditoria_tenant_data da 0048 e a janela é de uma hora; índice novo não compensa.
-- As funções repetem o corpo da 0071 com a mesma assinatura, security definer, search_path e grants.


create or replace function app.convidar_usuario(p_email text, p_perfil text, p_obras uuid[] default '{}', p_ip inet default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_obras uuid[] := coalesce(p_obras, '{}'::uuid[]);
  v_limite integer;
begin
  v_tenant := app.travar_usuarios_cliente();
  if p_perfil is null or p_perfil not in ('diretor', 'financeiro', 'comercial', 'gerente_obra', 'leitura') then
    raise exception 'Perfil fora da lista.' using errcode = 'PT400', hint = 'perfil';
  end if;
  if length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'E-mail fora do formato.' using errcode = 'PT400', hint = 'email';
  end if;
  if cardinality(v_obras) > 500 then
    raise exception 'Obras demais.' using errcode = 'PT400', hint = 'obra';
  end if;
  if exists (
    select 1 from unnest(v_obras) as obra(id)
    where obra.id is null
       or not exists (select 1 from app.centro_custo cc where cc.id = obra.id and cc.tenant_id = v_tenant)
  ) then
    raise exception 'Obra fora deste cliente.' using errcode = '42501', hint = 'obra';
  end if;
  v_obras := array(select distinct obra.id from unnest(v_obras) as obra(id) order by obra.id);

  -- Só olha contas que já estão neste cliente, que o diretor vê na lista de qualquer jeito.
  if exists (
    select 1 from app.usuario_tenant ut join auth.users au on au.id = ut.user_id
    where ut.tenant_id = v_tenant and lower(au.email) = v_email
  ) then
    raise exception 'Pessoa já tem acesso.' using errcode = 'PT409', hint = 'ja_tem_acesso';
  end if;

  select pl.max_usuarios into v_limite
  from app.tenant t join app.plano pl on pl.codigo = t.plano_codigo
  where t.id = v_tenant;
  if v_limite is not null and (
    (select count(*) from app.usuario_tenant ut where ut.tenant_id = v_tenant)
    + (select count(*) from app.convite_usuario c
       where c.tenant_id = v_tenant and c.expira_em > now() and c.email <> v_email)
  ) >= v_limite then
    raise exception 'Limite de usuários do plano.' using errcode = 'PT403', hint = 'limite';
  end if;

  -- O limite de envio de e-mail do Auth é do projeto inteiro: um diretor que convida e cancela em laço
  -- derrubaria "esqueci a senha" de todos os clientes. Conta os convites do cliente na última hora.
  if (select count(*) from app.evento_auditoria e
      where e.tenant_id = v_tenant and e.evento = 'convite' and e.registrado_em > now() - interval '1 hour') >= 20 then
    raise exception 'Convites demais na última hora.' using errcode = 'PT429', hint = 'limite_envio';
  end if;

  insert into app.convite_usuario (tenant_id, email, perfil, obras, convidado_por)
  values (v_tenant, v_email, p_perfil, v_obras, app.usuario_atual())
  on conflict (tenant_id, email) do update
    set perfil = excluded.perfil, obras = excluded.obras, convidado_por = excluded.convidado_por,
        criado_em = now(), expira_em = now() + interval '7 days';
  perform app.registrar_evento(v_tenant, 'convite', null,
    jsonb_build_object('perfil', p_perfil, 'obras', cardinality(v_obras)), p_ip);
end $$;
revoke execute on function app.convidar_usuario(text, text, uuid[], inet) from public, anon;
grant execute on function app.convidar_usuario(text, text, uuid[], inet) to authenticated;

create or replace function app.responder_convite(p_tenant uuid, p_aceitar boolean, p_ip inet default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := app.usuario_atual();
  v_email text;
  v_convite app.convite_usuario%rowtype;
  v_limite integer;
begin
  if v_usuario is null then
    raise exception 'Entre no painel.' using errcode = 'PT401';
  end if;
  if p_tenant is null or p_aceitar is null then
    raise exception 'Resposta incompleta.' using errcode = 'PT400', hint = 'resposta';
  end if;
  perform app.travar_usuarios(p_tenant);
  -- A trava acima é por cliente; bloquear esta pessoa em outro cliente não passa por ela. A linha da pessoa
  -- serializa o aceite com o bloqueio, e o bloqueio confere os vínculos de outro cliente depois de pegá-la.
  perform 1 from app.usuario u where u.id = v_usuario for update;

  select lower(au.email::text) into v_email from auth.users au
  where au.id = v_usuario and au.email_confirmed_at is not null;
  select c.* into v_convite from app.convite_usuario c
  join app.tenant t on t.id = c.tenant_id and t.status = 'ativo'
  where c.tenant_id = p_tenant and c.email = v_email and c.expira_em > now();
  if v_convite.tenant_id is null then
    raise exception 'Convite não encontrado.' using errcode = 'PT404', hint = 'convite';
  end if;

  if not p_aceitar then
    delete from app.convite_usuario c where c.tenant_id = p_tenant and c.email = v_email;
    perform app.registrar_evento(p_tenant, 'convite_recusado', v_usuario, '{}'::jsonb, p_ip);
    return;
  end if;

  if exists (select 1 from app.operador_plataforma o where o.user_id = v_usuario) then
    raise exception 'Conta da equipe da plataforma.' using errcode = 'PT409', hint = 'equipe';
  end if;
  if exists (select 1 from app.usuario u where u.id = v_usuario and u.situacao <> 'ativo') then
    raise exception 'Conta bloqueada.' using errcode = '42501', hint = 'bloqueado';
  end if;
  if not exists (select 1 from app.usuario_tenant ut where ut.user_id = v_usuario and ut.tenant_id = p_tenant) then
    select pl.max_usuarios into v_limite
    from app.tenant t join app.plano pl on pl.codigo = t.plano_codigo
    where t.id = p_tenant;
    if v_limite is not null and (select count(*) from app.usuario_tenant ut where ut.tenant_id = p_tenant) >= v_limite then
      raise exception 'Limite de usuários do plano.' using errcode = 'PT403', hint = 'limite';
    end if;
    insert into app.usuario_tenant (user_id, tenant_id, perfil) values (v_usuario, p_tenant, v_convite.perfil);
    -- Obra apagada depois do convite fica de fora.
    insert into app.usuario_centro_custo (user_id, tenant_id, centro_custo_id)
    select v_usuario, p_tenant, cc.id
    from app.centro_custo cc
    where cc.tenant_id = p_tenant and cc.id = any (v_convite.obras);
  end if;
  delete from app.convite_usuario c where c.tenant_id = p_tenant and c.email = v_email;
  perform app.registrar_evento(p_tenant, 'convite_aceito', v_usuario,
    jsonb_build_object('perfil', v_convite.perfil), p_ip);
end $$;
revoke execute on function app.responder_convite(uuid, boolean, inet) from public, anon;
grant execute on function app.responder_convite(uuid, boolean, inet) to authenticated;

create or replace function app.alterar_situacao_usuario(p_usuario uuid, p_situacao text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid := app.travar_usuarios_cliente();
  v_perfil text;
  v_atual text;
begin
  if p_situacao is null or p_situacao not in ('ativo', 'bloqueado') then
    raise exception 'Situação fora da lista.' using errcode = 'PT400', hint = 'situacao';
  end if;
  -- Par da linha travada em responder_convite: sem ela, o bloqueio e o aceite de convite de outro cliente
  -- confirmam juntos e a pessoa fica bloqueada com vínculo em dois clientes.
  perform 1 from app.usuario u where u.id = p_usuario for update;
  v_perfil := app.perfil_no_cliente(v_tenant, p_usuario);
  if p_usuario = app.usuario_atual() then
    raise exception 'O diretor não bloqueia a própria conta.' using errcode = 'PT409', hint = 'proprio';
  end if;
  if exists (select 1 from app.operador_plataforma o where o.user_id = p_usuario) then
    raise exception 'Conta da equipe da plataforma.' using errcode = 'PT409', hint = 'equipe';
  end if;
  if exists (select 1 from app.usuario_tenant ut where ut.user_id = p_usuario and ut.tenant_id <> v_tenant) then
    raise exception 'Pessoa com acesso a outro cliente.' using errcode = 'PT409', hint = 'outro_cliente';
  end if;
  select u.situacao into v_atual from app.usuario u where u.id = p_usuario;
  if v_atual = p_situacao then
    return;
  end if;
  if p_situacao = 'bloqueado' and v_perfil = 'diretor' and not app.sobra_diretor(v_tenant, p_usuario) then
    raise exception 'Cliente ficaria sem diretor.' using errcode = 'PT409', hint = 'ultimo_diretor';
  end if;
  update app.usuario set situacao = p_situacao where id = p_usuario;
  if p_situacao = 'bloqueado' then
    update auth.users set banned_until = now() + interval '100 years' where id = p_usuario;
    delete from auth.sessions s where s.user_id = p_usuario;
  else
    update auth.users set banned_until = null where id = p_usuario;
  end if;
end $$;
revoke execute on function app.alterar_situacao_usuario(uuid, text) from public, anon;
grant execute on function app.alterar_situacao_usuario(uuid, text) to authenticated;
