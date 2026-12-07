-- Tela de usuários do cliente (estrutura-saas, item 9). O diretor convida, troca o perfil, libera e retira obra,
-- bloqueia e reativa conta sem Dashboard nem SQL à mão. O painel só usa a chave de serviço para criar a conta no
-- Auth; o convite é gravado aqui, com o JWT do diretor, e cada função confere de novo quem chama, o segundo fator
-- e o cliente. Os gatilhos da 0048 já registram vínculo, perfil e obra; esta migration acrescenta o bloqueio.
--
-- Ninguém ganha acesso sem aceitar. O convite guarda o e-mail, não a conta, e o vínculo só nasce quando a pessoa,
-- logada com aquele e-mail já confirmado, aceita no painel. O diretor recebe a mesma resposta para e-mail com e
-- sem conta no APO, e a conta de outro cliente não entra numa construtora nova sem saber.

-- Bloqueio, reativação e as respostas ao convite entram na lista fechada de eventos. Mesma lista da 0053 mais cinco.
alter table app.evento_auditoria
  drop constraint evento_auditoria_evento_check,
  add constraint evento_auditoria_evento_check check (evento in (
    'entrada', 'entrada_recusada', 'saida', 'sessoes_encerradas', 'senha_trocada',
    'segundo_fator_cadastrado', 'segundo_fator_removido', 'segundo_fator_recusado',
    'convite', 'convite_aceito', 'convite_recusado', 'convite_cancelado',
    'vinculo_criado', 'perfil_alterado', 'vinculo_removido', 'obra_vinculada', 'obra_desvinculada',
    'conta_bloqueada', 'conta_reativada',
    'credencial_alterada', 'exportacao', 'tenant_suspenso', 'tenant_reativado', 'tenant_inativado', 'tenant_excluido',
    'suporte_pedido', 'suporte_aceito', 'suporte_recusado', 'suporte_iniciado', 'suporte_encerrado'));

-- A lista de usuários junta as obras por cliente; a chave primária começa pela pessoa.
create index usuario_centro_custo_tenant on app.usuario_centro_custo (tenant_id, user_id);

-- Um convite vivo por e-mail e cliente; convidar de novo renova perfil, obras e prazo. A linha sai quando a pessoa
-- responde ou o diretor cancela, e a trilha guarda o histórico. Sem grant nem política: só as funções abaixo leem.
create table app.convite_usuario (
  tenant_id uuid not null references app.tenant(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and length(email) <= 254),
  perfil text not null check (perfil in ('diretor', 'financeiro', 'comercial', 'gerente_obra', 'leitura')),
  obras uuid[] not null default '{}',
  convidado_por uuid references app.usuario(id) on delete set null,
  criado_em timestamptz not null default now(),
  expira_em timestamptz not null default now() + interval '7 days',
  primary key (tenant_id, email)
);
alter table app.convite_usuario enable row level security;
alter table app.convite_usuario force row level security;
revoke all on app.convite_usuario from public, anon, authenticated;
-- A faixa de convites do painel procura pelo e-mail de quem entrou, em toda página.
create index convite_usuario_email on app.convite_usuario (email);

-- Quem gerencia é o diretor com vínculo próprio no cliente ativo, em aal2. A janela de suporte com perfil de
-- diretor não conta: o suporte lê o cliente, não mexe em quem tem acesso a ele. Devolve o cliente.
create function app.diretor_do_cliente() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_ator uuid := app.usuario_atual();
  v_tenant uuid;
begin
  if v_ator is null then
    raise exception 'Entre no painel.' using errcode = 'PT401';
  end if;
  if not app.sessao_com_segundo_fator() then
    raise exception 'Confirme o segundo fator.' using errcode = '42501', hint = 'segundo_fator';
  end if;
  v_tenant := app.tenant_atual();
  if v_tenant is null or not exists (
    select 1 from app.usuario_tenant ut
    where ut.user_id = v_ator and ut.tenant_id = v_tenant and ut.perfil = 'diretor'
  ) then
    raise exception 'Só o diretor do cliente gerencia usuários.' using errcode = '42501', hint = 'perfil';
  end if;
  return v_tenant;
end $$;
revoke execute on function app.diretor_do_cliente() from public, anon, authenticated;

-- Trava por cliente para duas mudanças ao mesmo tempo não deixarem o cliente sem diretor nem passarem do limite do
-- plano. O aceite do convite usa a mesma chave. A conferência de quem chama roda de novo depois da trava.
create function app.travar_usuarios(p_tenant uuid) returns void
language sql security definer set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('usuarios_cliente:' || p_tenant::text, 0))
$$;
revoke execute on function app.travar_usuarios(uuid) from public, anon, authenticated;

create function app.travar_usuarios_cliente() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid := app.tenant_atual();
begin
  if v_tenant is not null then
    perform app.travar_usuarios(v_tenant);
  end if;
  return app.diretor_do_cliente();
end $$;
revoke execute on function app.travar_usuarios_cliente() from public, anon, authenticated;

-- Pessoa com vínculo no cliente, ou a mesma recusa para pessoa de outro cliente e pessoa que não existe.
create function app.perfil_no_cliente(p_tenant uuid, p_usuario uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v_perfil text;
begin
  select ut.perfil into v_perfil from app.usuario_tenant ut where ut.tenant_id = p_tenant and ut.user_id = p_usuario;
  if v_perfil is null then
    raise exception 'Pessoa fora deste cliente.' using errcode = '42501', hint = 'pessoa';
  end if;
  return v_perfil;
end $$;
revoke execute on function app.perfil_no_cliente(uuid, uuid) from public, anon, authenticated;

-- Outro diretor ativo além da pessoa que vai deixar de ser diretor ou ser bloqueada.
create function app.sobra_diretor(p_tenant uuid, p_usuario uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from app.usuario_tenant ut
    join app.usuario u on u.id = ut.user_id and u.situacao = 'ativo'
    where ut.tenant_id = p_tenant and ut.perfil = 'diretor' and ut.user_id <> p_usuario
  )
$$;
revoke execute on function app.sobra_diretor(uuid, uuid) from public, anon, authenticated;

-- Lista do cliente ativo: quem tem vínculo e os convites ainda sem resposta. Definer porque o e-mail e o último
-- acesso moram em auth.users. Convite não traz último acesso, para a lista não contar ao diretor nada da conta de
-- quem ainda não aceitou. Uma passada por usuario_tenant_tenant, outra por usuario_centro_custo_tenant e outra pela
-- chave do convite: O(u + o + c), poucas dezenas por cliente.
create function app.listar_usuarios_cliente()
returns table (
  user_id uuid, email text, perfil text, situacao text, ultimo_acesso timestamptz, criado_em timestamptz, obras uuid[]
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_tenant uuid := app.diretor_do_cliente();
begin
  return query
  with obras as (
    select ucc.user_id, array_agg(ucc.centro_custo_id order by ucc.centro_custo_id) as obras
    from app.usuario_centro_custo ucc
    where ucc.tenant_id = v_tenant
    group by ucc.user_id
  ), pessoas as (
    select ut.user_id, au.email::text as email, ut.perfil, u.situacao, au.last_sign_in_at as ultimo_acesso,
           ut.criado_em, coalesce(o.obras, '{}'::uuid[]) as obras
    from app.usuario_tenant ut
    join app.usuario u on u.id = ut.user_id
    join auth.users au on au.id = ut.user_id
    left join obras o on o.user_id = ut.user_id
    where ut.tenant_id = v_tenant
    union all
    select null::uuid, c.email, c.perfil, case when c.expira_em > now() then 'pendente' else 'vencido' end,
           null::timestamptz, c.criado_em, c.obras
    from app.convite_usuario c
    where c.tenant_id = v_tenant
  )
  select p.user_id, p.email, p.perfil, p.situacao, p.ultimo_acesso, p.criado_em, p.obras
  from pessoas p
  order by p.email, p.user_id;
end $$;
revoke execute on function app.listar_usuarios_cliente() from public, anon;
grant execute on function app.listar_usuarios_cliente() to authenticated;

-- Convite pelo e-mail, com perfil e obras. A resposta não depende de o e-mail ter conta, então quem chama a função
-- direto não descobre quem é cliente do APO. O painel grava o convite antes de pedir ao Auth o e-mail de criação
-- de senha, e nenhuma conta nasce de convite que esta função recusou. O limite do plano soma vínculos e convites
-- vivos, para o aceite não passar do teto sem aviso. Conta da equipe da plataforma é recusada no aceite.
create function app.convidar_usuario(p_email text, p_perfil text, p_obras uuid[] default '{}', p_ip inet default null)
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

-- Cancelar convite já respondido ou cancelado não dá erro nem deixa evento.
create function app.cancelar_convite(p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid := app.travar_usuarios_cliente();
begin
  delete from app.convite_usuario c where c.tenant_id = v_tenant and c.email = lower(btrim(coalesce(p_email, '')));
  if found then
    perform app.registrar_evento(v_tenant, 'convite_cancelado');
  end if;
end $$;
revoke execute on function app.cancelar_convite(text) from public, anon;
grant execute on function app.cancelar_convite(text) to authenticated;

-- Convites vivos para o e-mail confirmado de quem entrou, em cliente ativo. E-mail ainda sem confirmação não vê
-- nada: é o caso da conta que o convite do Auth acabou de criar e que ainda não abriu o link.
create function app.listar_meus_convites()
returns table (tenant_id uuid, razao_social text, perfil text, expira_em timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.tenant_id, t.razao_social, c.perfil, c.expira_em
  from auth.users au
  join app.convite_usuario c on c.email = lower(au.email::text) and c.expira_em > now()
  join app.tenant t on t.id = c.tenant_id and t.status = 'ativo'
  where au.id = app.usuario_atual() and au.email_confirmed_at is not null
  order by t.razao_social, c.tenant_id
$$;
revoke execute on function app.listar_meus_convites() from public, anon;
grant execute on function app.listar_meus_convites() to authenticated;

-- Aceite ou recusa de quem foi convidado. Roda sem o segundo fator: a pessoa ainda não tem o vínculo que o
-- exigiria, e o painel pede o cadastro do aplicativo na primeira tela depois do aceite.
create function app.responder_convite(p_tenant uuid, p_aceitar boolean, p_ip inet default null) returns void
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

-- O gatilho da 0048 registra o perfil antigo e o novo.
create function app.alterar_perfil_usuario(p_usuario uuid, p_perfil text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid := app.travar_usuarios_cliente();
  v_atual text;
begin
  if p_perfil is null or p_perfil not in ('diretor', 'financeiro', 'comercial', 'gerente_obra', 'leitura') then
    raise exception 'Perfil fora da lista.' using errcode = 'PT400', hint = 'perfil';
  end if;
  v_atual := app.perfil_no_cliente(v_tenant, p_usuario);
  if p_usuario = app.usuario_atual() then
    raise exception 'O diretor não muda o próprio perfil.' using errcode = 'PT409', hint = 'proprio';
  end if;
  if v_atual = p_perfil then
    return;
  end if;
  if v_atual = 'diretor' and not app.sobra_diretor(v_tenant, p_usuario) then
    raise exception 'Cliente ficaria sem diretor.' using errcode = 'PT409', hint = 'ultimo_diretor';
  end if;
  update app.usuario_tenant set perfil = p_perfil where tenant_id = v_tenant and user_id = p_usuario;
end $$;
revoke execute on function app.alterar_perfil_usuario(uuid, text) from public, anon;
grant execute on function app.alterar_perfil_usuario(uuid, text) to authenticated;

-- Liga ou desliga uma obra. Repetir o mesmo pedido não muda nada nem deixa evento duplicado.
create function app.liberar_obra_usuario(p_usuario uuid, p_centro_custo uuid, p_liberar boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid := app.diretor_do_cliente();
begin
  perform app.perfil_no_cliente(v_tenant, p_usuario);
  if p_centro_custo is null
     or not exists (select 1 from app.centro_custo cc where cc.id = p_centro_custo and cc.tenant_id = v_tenant) then
    raise exception 'Obra fora deste cliente.' using errcode = '42501', hint = 'obra';
  end if;
  if p_liberar is null then
    raise exception 'Faltou dizer se libera ou retira.' using errcode = 'PT400', hint = 'obra';
  end if;
  if p_liberar then
    insert into app.usuario_centro_custo (user_id, tenant_id, centro_custo_id)
    values (p_usuario, v_tenant, p_centro_custo)
    on conflict (user_id, centro_custo_id) do nothing;
  else
    delete from app.usuario_centro_custo
    where user_id = p_usuario and centro_custo_id = p_centro_custo and tenant_id = v_tenant;
  end if;
end $$;
revoke execute on function app.liberar_obra_usuario(uuid, uuid, boolean) from public, anon;
grant execute on function app.liberar_obra_usuario(uuid, uuid, boolean) to authenticated;

-- Bloqueio da conta. app.usuario.situacao vale para todos os clientes da pessoa, então o diretor só bloqueia
-- quem tem acesso apenas ao cliente dele; o resto fica com o suporte. Bloquear apaga as sessões do Auth (os
-- refresh tokens caem pela chave estrangeira) e marca banned_until, que faz o Auth recusar a próxima entrada. O
-- prazo de cem anos é o mesmo do ban_duration do Auth: 'infinity' quebraria a leitura da conta no servidor do
-- Auth. O access token já emitido ainda passa até vencer, mas tenant_atual() devolve nulo para conta bloqueada e
-- o RLS fecha todas as leituras na hora.
create function app.alterar_situacao_usuario(p_usuario uuid, p_situacao text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid := app.travar_usuarios_cliente();
  v_perfil text;
  v_atual text;
begin
  if p_situacao is null or p_situacao not in ('ativo', 'bloqueado') then
    raise exception 'Situação fora da lista.' using errcode = 'PT400', hint = 'situacao';
  end if;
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

-- Um evento por cliente da pessoa, como a senha trocada da 0054, para cada diretor ver na própria trilha.
create function app.auditar_situacao_usuario() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid;
begin
  for v_tenant in
    select ut.tenant_id from app.usuario_tenant ut where ut.user_id = new.id
    union all
    select null::uuid where not exists (select 1 from app.usuario_tenant ut where ut.user_id = new.id)
  loop
    perform app.registrar_evento(v_tenant,
      case new.situacao when 'bloqueado' then 'conta_bloqueada' else 'conta_reativada' end,
      new.id, jsonb_build_object('de', old.situacao, 'para', new.situacao));
  end loop;
  return new;
end $$;
revoke execute on function app.auditar_situacao_usuario() from public, anon, authenticated;
create trigger auditar_situacao_usuario
  after update of situacao on app.usuario
  for each row when (old.situacao is distinct from new.situacao)
  execute function app.auditar_situacao_usuario();
