-- Endereço de cada cliente no painel, passos 4 e 5 de docs/planejamento/subdominio-por-cliente.md: o nome que a
-- tela de entrar mostra, a troca de cliente pelo endereço, o subdomínio na lista do seletor e os reservados de
-- envio de e-mail. Quem decide acesso continua sendo o RLS pelo tenant_id do claim.

-- anon executa porque a tela de entrar mostra o nome antes do login. Devolve só a razão social, sem tenant_id;
-- endereço desconhecido, suspenso ou inativo dão o mesmo nulo. Quem acerta o subdomínio de um cliente ativo lê
-- a razão social dele: é a mesma informação que o DNS já publica, e nada além dela sai daqui. A busca cai no
-- índice único de app.tenant.subdominio.
create function public.nome_cliente_do_endereco(p_subdominio text) returns text
language sql stable security definer set search_path = '' as $$
  select t.razao_social
  from app.tenant t
  where t.subdominio = lower(p_subdominio) and t.status = 'ativo'
$$;
revoke execute on function public.nome_cliente_do_endereco(text) from public;
grant execute on function public.nome_cliente_do_endereco(text) to anon, authenticated;

-- Troca de cliente pelo endereço: o subdomínio vem do host da requisição e só vale se o usuário tiver vínculo
-- vivo com o cliente dele. Endereço que não existe e endereço de cliente sem vínculo levantam o mesmo erro de
-- app.escolher_tenant, para a resposta não dizer quais endereços existem. vinculos_vivos devolve no máximo uma
-- linha por tenant (0050) e o subdomínio é único, então a busca acha um tenant ou nenhum.
create function app.escolher_tenant_do_endereco(p_subdominio text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario uuid := app.usuario_atual();
  v_tenant uuid;
begin
  if v_usuario is null then
    raise exception 'Entre no painel para escolher o cliente.' using errcode = 'PT401';
  end if;
  select v.tenant_id into v_tenant
  from app.vinculos_vivos(v_usuario) v
  join app.tenant t on t.id = v.tenant_id
  where t.subdominio = lower(p_subdominio);
  if v_tenant is null then
    raise exception 'Cliente não encontrado ou sem acesso.' using errcode = 'PT403';
  end if;
  return app.escolher_tenant(v_tenant);
end $$;
revoke execute on function app.escolher_tenant_do_endereco(text) from public, anon;
grant execute on function app.escolher_tenant_do_endereco(text) to authenticated;

-- A lista do seletor ganha o subdomínio, para o menu levar ao endereço do outro cliente. Mudar as colunas de
-- retorno pede drop e create; o corpo, o dono e as permissões são os da 0047, com a coluna nova no fim.
drop function app.listar_clientes_usuario();
create function app.listar_clientes_usuario()
returns table (tenant_id uuid, razao_social text, perfil text, atual boolean, subdominio text)
language sql stable security definer set search_path = '' as $$
  select v.tenant_id, t.razao_social, v.perfil, coalesce(v.tenant_id = app.tenant_atual(), false), t.subdominio
  from app.vinculos_vivos(app.usuario_atual()) v
  join app.tenant t on t.id = v.tenant_id
  where app.segundo_fator_cumprido()
  order by t.razao_social, v.tenant_id
$$;
revoke execute on function app.listar_clientes_usuario() from public, anon;
grant execute on function app.listar_clientes_usuario() to authenticated;

-- Reservados da 0056 mais os nomes que os provedores de envio de e-mail pedem no DNS (retorno, rastreio de
-- clique e de abertura). 'em' já cai no mínimo de 3 caracteres do formato; fica na lista para continuar
-- recusado se o mínimo mudar.
alter table app.tenant
  drop constraint subdominio_reservado,
  add constraint subdominio_reservado check (subdominio not in (
    'www', 'app', 'api', 'admin', 'demo', 'status', 'suporte', 'ajuda', 'mail', 'email',
    'entrar', 'login', 'teste', 'staging', 'preview',
    'mta-sts', 'autodiscover', 'autoconfig', 'smtp', 'imap', 'pop', 'webmail', 'ftp', 'ns1', 'ns2',
    'apo', 'apotecs', 'painel', 'portal', 'auth', 'sso', 'conta', 'seguranca', 'support', 'help',
    'dev', 'test', 'prod', 'producao', 'homolog', 'cdn', 'static', 'docs', 'blog', 'sistema',
    'send', 'bounce', 'links', 'click', 'em'
  ));
