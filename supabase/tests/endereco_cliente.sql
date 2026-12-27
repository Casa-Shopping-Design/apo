-- Endereço do cliente (migration 0086): o nome que a tela de entrar mostra antes do login, a troca de cliente
-- pelo endereço, o subdomínio na lista do seletor e os reservados de envio de e-mail. Cria os próprios dados.
begin;
create extension if not exists pgtap with schema extensions;
select plan(34);

insert into app.tenant (id, razao_social, conta_origem, subdominio, status) values
  ('0e000000-0000-4000-8000-0000000086a0', 'Construtora Porta A', 'porta-a', 'pgtap-porta-a', 'ativo'),
  ('0e000000-0000-4000-8000-0000000086b0', 'Construtora Porta B', 'porta-b', 'pgtap-porta-b', 'ativo'),
  ('0e000000-0000-4000-8000-0000000086c0', 'Construtora Porta C', 'porta-c', 'pgtap-porta-c', 'ativo'),
  ('0e000000-0000-4000-8000-0000000086d0', 'Construtora Porta D', 'porta-d', 'pgtap-porta-d', 'suspenso'),
  ('0e000000-0000-4000-8000-0000000086e0', 'Construtora Porta E', 'porta-e', 'pgtap-porta-e', 'inativo'),
  ('0e000000-0000-4000-8000-0000000086f0', 'Construtora Porta F', 'porta-f', null, 'ativo');
insert into auth.users (id, email) values
  ('0a000000-0000-4000-8000-00000000c86c', 'consultor.porta@teste.invalid'),
  ('0a000000-0000-4000-8000-00000000d86f', 'diretor.porta.f@teste.invalid');
-- O consultor entrou primeiro em A, depois em B, e também tem vínculo com D, que está suspenso.
insert into app.usuario_tenant (user_id, tenant_id, perfil, criado_em) values
  ('0a000000-0000-4000-8000-00000000c86c', '0e000000-0000-4000-8000-0000000086a0', 'diretor', now() - interval '3 days'),
  ('0a000000-0000-4000-8000-00000000c86c', '0e000000-0000-4000-8000-0000000086b0', 'financeiro', now() - interval '2 days'),
  ('0a000000-0000-4000-8000-00000000c86c', '0e000000-0000-4000-8000-0000000086d0', 'diretor', now() - interval '1 day'),
  ('0a000000-0000-4000-8000-00000000d86f', '0e000000-0000-4000-8000-0000000086f0', 'diretor', now());

-- Tenta gravar o subdomínio em F e diz se o banco recusou pelo check.
create function pg_temp.recusado(p_subdominio text) returns boolean language plpgsql as $$
begin
  update app.tenant set subdominio = p_subdominio where id = '0e000000-0000-4000-8000-0000000086f0';
  return false;
exception when check_violation then
  return true;
end $$;

-- Estrutura e permissões
select ok(
  (select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
   where oid in ('public.nome_cliente_do_endereco(text)'::regprocedure,
                 'app.escolher_tenant_do_endereco(text)'::regprocedure,
                 'app.listar_clientes_usuario()'::regprocedure)),
  'as três funções rodam como dono com search_path vazio');
select is(pg_get_function_result('public.nome_cliente_do_endereco(text)'::regprocedure), 'text',
  'a função do nome devolve só um texto, sem tenant_id');
select ok(
  has_function_privilege('anon', 'public.nome_cliente_do_endereco(text)', 'execute')
    and has_function_privilege('authenticated', 'public.nome_cliente_do_endereco(text)', 'execute')
    and not has_function_privilege('public', 'public.nome_cliente_do_endereco(text)', 'execute'),
  'anônimo e usuário logado executam a função do nome; public, não');
select ok(
  has_function_privilege('authenticated', 'app.escolher_tenant_do_endereco(text)', 'execute')
    and not has_function_privilege('anon', 'app.escolher_tenant_do_endereco(text)', 'execute')
    and not has_function_privilege('public', 'app.escolher_tenant_do_endereco(text)', 'execute'),
  'só o usuário logado troca de cliente pelo endereço');
select ok(
  has_function_privilege('authenticated', 'app.listar_clientes_usuario()', 'execute')
    and not has_function_privilege('anon', 'app.listar_clientes_usuario()', 'execute')
    and not has_function_privilege('public', 'app.listar_clientes_usuario()', 'execute'),
  'a lista de clientes recriada segue só com o usuário logado');
select is_empty(
  $$select p.oid::regprocedure::text from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proowner = 'postgres'::regrole
      and has_function_privilege('anon', p.oid, 'execute')
      and p.proname not in ('ultima_carga', 'nome_cliente_do_endereco')$$,
  'em public, anônimo só executa a saúde da carga e o nome do cliente do endereço');

-- Anônimo: a tela de entrar antes do login
set local role anon;
select is(public.nome_cliente_do_endereco('pgtap-porta-a'), 'Construtora Porta A',
  'anônimo recebe o nome do cliente ativo');
select is(public.nome_cliente_do_endereco('PGTAP-Porta-A'), 'Construtora Porta A',
  'maiúscula no endereço não muda a resposta');
select is(public.nome_cliente_do_endereco('pgtap-porta-z'), null, 'endereço desconhecido devolve nulo');
select is(public.nome_cliente_do_endereco('pgtap-porta-d'), null, 'cliente suspenso devolve o mesmo nulo');
select is(public.nome_cliente_do_endereco('pgtap-porta-e'), null, 'cliente inativo devolve o mesmo nulo');
select is(public.nome_cliente_do_endereco(null), null, 'sem endereço não acha o cliente que ainda não tem subdomínio');
select is(public.nome_cliente_do_endereco(''), null, 'texto vazio devolve nulo');
select is(public.nome_cliente_do_endereco('pgtap-porta-%'), null, 'curinga não vale como busca');
select throws_ok($$select app.escolher_tenant_do_endereco('pgtap-porta-a')$$, '42501', null,
  'anônimo não troca de cliente pelo endereço');
select throws_ok('select subdominio from app.tenant', '42501', null, 'anônimo segue sem ler app.tenant');
reset role;

-- Usuário com dois vínculos troca pelo endereço
select set_config('request.jwt.claims',
  '{"sub": "0a000000-0000-4000-8000-00000000c86c", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select is(app.tenant_atual(), '0e000000-0000-4000-8000-0000000086a0', 'sem escolha, o consultor começa em A');
select results_eq(
  'select tenant_id::text, perfil, atual, subdominio from app.listar_clientes_usuario()',
  $$values ('0e000000-0000-4000-8000-0000000086a0', 'diretor', true, 'pgtap-porta-a'),
           ('0e000000-0000-4000-8000-0000000086b0', 'financeiro', false, 'pgtap-porta-b')$$,
  'a lista traz o subdomínio de cada cliente e deixa o suspenso de fora');
select is(app.escolher_tenant_do_endereco('pgtap-porta-b'), 'financeiro', 'entrar pelo endereço de B devolve o perfil em B');
select is(app.tenant_atual(), '0e000000-0000-4000-8000-0000000086b0', 'e B passa a ser o cliente ativo');
select is(app.escolher_tenant_do_endereco('PGTAP-PORTA-A'), 'diretor', 'o endereço em maiúscula troca do mesmo jeito');
select is(app.tenant_atual(), '0e000000-0000-4000-8000-0000000086a0', 'e A volta a ser o cliente ativo');

-- Sem vínculo, inexistente e suspenso: o mesmo erro, e a escolha não muda
select throws_ok($$select app.escolher_tenant_do_endereco('pgtap-porta-c')$$, 'PT403',
  'Cliente não encontrado ou sem acesso.', 'endereço de cliente sem vínculo é recusado');
select throws_ok($$select app.escolher_tenant_do_endereco('pgtap-porta-z')$$, 'PT403',
  'Cliente não encontrado ou sem acesso.', 'endereço que não existe recebe o mesmo erro');
select throws_ok($$select app.escolher_tenant_do_endereco('pgtap-porta-d')$$, 'PT403',
  'Cliente não encontrado ou sem acesso.', 'endereço de cliente suspenso com vínculo recebe o mesmo erro');
select throws_ok($$select app.escolher_tenant_do_endereco(null)$$, 'PT403',
  'Cliente não encontrado ou sem acesso.', 'sem endereço recebe o mesmo erro');
select is(app.tenant_atual(), '0e000000-0000-4000-8000-0000000086a0', 'tentativa recusada não muda o cliente ativo');
reset role;
select is(
  app.claims_jwt('{"user_id": "0a000000-0000-4000-8000-00000000c86c", "claims": {"app_metadata": {}}}'::jsonb)
    -> 'claims' -> 'app_metadata' ->> 'subdominio',
  'pgtap-porta-a',
  'o próximo JWT sai com o subdomínio do cliente escolhido pelo endereço');

-- Sessão sem usuário e cliente sem subdomínio
select set_config('request.jwt.claims', '{"role": "authenticated"}', true);
set local role authenticated;
select throws_ok($$select app.escolher_tenant_do_endereco('pgtap-porta-a')$$, 'PT401', null,
  'sem usuário na sessão pede login');
reset role;
select set_config('request.jwt.claims',
  '{"sub": "0a000000-0000-4000-8000-00000000d86f", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select results_eq(
  'select tenant_id::text, subdominio from app.listar_clientes_usuario()',
  $$values ('0e000000-0000-4000-8000-0000000086f0', null::text)$$,
  'cliente sem endereço aparece na lista com subdomínio nulo');
select throws_ok($$select app.escolher_tenant_do_endereco('pgtap-porta-a')$$, 'PT403',
  'Cliente não encontrado ou sem acesso.', 'diretor de F não entra pelo endereço de A');
reset role;

-- Reservados de envio de e-mail
select is(
  (select array_agg(r order by r) from unnest(array['send', 'bounce', 'links', 'click', 'em']) r
   where not pg_temp.recusado(r)),
  null::text[],
  'os nomes de envio de e-mail são todos recusados');
select ok(not pg_temp.recusado('sendas'), 'nome que só começa por um reservado continua aceito');
select is(
  (select pg_get_constraintdef(oid) ~ '''sistema''' from pg_constraint
   where conrelid = 'app.tenant'::regclass and conname = 'subdominio_reservado'),
  true,
  'a constraint recriada mantém os reservados da 0056');

select * from finish();
rollback;
