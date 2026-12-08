-- Tela de usuários do cliente (migration 0071): permissões das funções, lista do cliente ativo com convites,
-- convite pelo e-mail sem revelar se a conta existe, aceite e recusa por quem foi convidado, cancelamento, troca de
-- perfil, obra liberada e retirada, bloqueio e reativação com banned_until, recusas em aal1 e para outros perfis,
-- isolamento entre clientes e os eventos que ficam na trilha. Cria os próprios dados.
begin;
create extension if not exists pgtap with schema extensions;
select plan(82);

insert into app.tenant (id, razao_social, conta_origem) values
  ('0e000000-0000-4000-8000-0000000071a0', 'Construtora Usuários A', 'usuarios-a'),
  ('0e000000-0000-4000-8000-0000000071b0', 'Construtora Usuários B', 'usuarios-b');
insert into app.centro_custo (id, tenant_id, id_origem, nome) values
  ('0c000000-0000-4000-8000-0000000071a1', '0e000000-0000-4000-8000-0000000071a0', 7101, 'Obra A1'),
  ('0c000000-0000-4000-8000-0000000071a2', '0e000000-0000-4000-8000-0000000071a0', 7102, 'Obra A2'),
  ('0c000000-0000-4000-8000-0000000071b1', '0e000000-0000-4000-8000-0000000071b0', 7103, 'Obra B1');
insert into auth.users (id, email, encrypted_password, email_confirmed_at, last_sign_in_at) values
  ('0a000000-0000-4000-8000-00000000d71a', 'diretora.usuarios.a@teste.invalid', 'x', now(), now() - interval '1 hour'),
  ('0a000000-0000-4000-8000-00000000d71b', 'diretor2.usuarios.a@teste.invalid', 'x', now(), null),
  ('0a000000-0000-4000-8000-00000000c71a', 'gerente.usuarios.a@teste.invalid', 'x', now(), null),
  ('0a000000-0000-4000-8000-00000000e71a', 'consultor.usuarios@teste.invalid', 'x', now(), null),
  ('0a000000-0000-4000-8000-00000000d71c', 'diretor.usuarios.b@teste.invalid', 'x', now(), now() - interval '2 hours'),
  ('0a000000-0000-4000-8000-00000000f71a', 'novo.usuarios@teste.invalid', 'x', null, null),
  ('0a000000-0000-4000-8000-00000000a71a', 'operador.usuarios@teste.invalid', 'x', now(), null);
insert into app.usuario_tenant (user_id, tenant_id, perfil) values
  ('0a000000-0000-4000-8000-00000000d71a', '0e000000-0000-4000-8000-0000000071a0', 'diretor'),
  ('0a000000-0000-4000-8000-00000000d71b', '0e000000-0000-4000-8000-0000000071a0', 'diretor'),
  ('0a000000-0000-4000-8000-00000000c71a', '0e000000-0000-4000-8000-0000000071a0', 'gerente_obra'),
  ('0a000000-0000-4000-8000-00000000e71a', '0e000000-0000-4000-8000-0000000071a0', 'leitura'),
  ('0a000000-0000-4000-8000-00000000e71a', '0e000000-0000-4000-8000-0000000071b0', 'leitura'),
  ('0a000000-0000-4000-8000-00000000d71c', '0e000000-0000-4000-8000-0000000071b0', 'diretor');
insert into app.usuario_centro_custo (user_id, tenant_id, centro_custo_id) values
  ('0a000000-0000-4000-8000-00000000c71a', '0e000000-0000-4000-8000-0000000071a0', '0c000000-0000-4000-8000-0000000071a1');
insert into app.operador_plataforma (user_id, papel) values ('0a000000-0000-4000-8000-00000000a71a', 'suporte');
insert into auth.sessions (id, user_id, created_at, updated_at) values
  ('0d000000-0000-4000-8000-0000000071c1', '0a000000-0000-4000-8000-00000000c71a', now(), now());

-- Permissões
select ok(
  not has_function_privilege('anon', 'app.listar_usuarios_cliente()', 'execute')
    and not has_function_privilege('anon', 'app.convidar_usuario(text, text, uuid[], inet)', 'execute')
    and not has_function_privilege('anon', 'app.cancelar_convite(text)', 'execute')
    and not has_function_privilege('anon', 'app.listar_meus_convites()', 'execute')
    and not has_function_privilege('anon', 'app.responder_convite(uuid, boolean, inet)', 'execute')
    and not has_function_privilege('anon', 'app.alterar_perfil_usuario(uuid, text)', 'execute')
    and not has_function_privilege('anon', 'app.liberar_obra_usuario(uuid, uuid, boolean)', 'execute')
    and not has_function_privilege('anon', 'app.alterar_situacao_usuario(uuid, text)', 'execute'),
  'o anônimo não executa nenhuma função da tela de usuários');
select ok(
  has_function_privilege('authenticated', 'app.listar_usuarios_cliente()', 'execute')
    and has_function_privilege('authenticated', 'app.convidar_usuario(text, text, uuid[], inet)', 'execute')
    and has_function_privilege('authenticated', 'app.cancelar_convite(text)', 'execute')
    and has_function_privilege('authenticated', 'app.listar_meus_convites()', 'execute')
    and has_function_privilege('authenticated', 'app.responder_convite(uuid, boolean, inet)', 'execute')
    and has_function_privilege('authenticated', 'app.alterar_perfil_usuario(uuid, text)', 'execute')
    and has_function_privilege('authenticated', 'app.liberar_obra_usuario(uuid, uuid, boolean)', 'execute')
    and has_function_privilege('authenticated', 'app.alterar_situacao_usuario(uuid, text)', 'execute'),
  'o logado chama as oito funções e elas decidem');
select ok(
  not has_function_privilege('authenticated', 'app.diretor_do_cliente()', 'execute')
    and not has_function_privilege('authenticated', 'app.travar_usuarios(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'app.travar_usuarios_cliente()', 'execute')
    and not has_function_privilege('authenticated', 'app.perfil_no_cliente(uuid, uuid)', 'execute')
    and not has_function_privilege('authenticated', 'app.sobra_diretor(uuid, uuid)', 'execute')
    and not has_function_privilege('authenticated', 'app.auditar_situacao_usuario()', 'execute'),
  'as funções internas e a do gatilho ficam fora do alcance do logado');
select ok(
  (select bool_and(p.prosecdef) and bool_and(p.proconfig @> array['search_path=""']) and count(*) = 14
   from pg_proc p
   where p.pronamespace = 'app'::regnamespace
     and p.proname in ('diretor_do_cliente', 'travar_usuarios', 'travar_usuarios_cliente', 'perfil_no_cliente',
                       'sobra_diretor', 'listar_usuarios_cliente', 'convidar_usuario', 'cancelar_convite',
                       'listar_meus_convites', 'responder_convite', 'alterar_perfil_usuario', 'liberar_obra_usuario',
                       'alterar_situacao_usuario', 'auditar_situacao_usuario')),
  'todas são definer com search_path vazio');
select ok(not exists (select 1 from pg_proc where pronamespace = 'app'::regnamespace and proname = 'vincular_usuario'),
  'não existe função que vincula conta sem aceite');
select ok(
  (select relrowsecurity and relforcerowsecurity from pg_class where oid = 'app.convite_usuario'::regclass)
    and not has_table_privilege('authenticated', 'app.convite_usuario', 'select')
    and not has_table_privilege('anon', 'app.convite_usuario', 'select'),
  'convite_usuario tem RLS forçado e ninguém lê direto');
select ok(
  exists (select 1 from pg_indexes where schemaname = 'app' and indexname = 'usuario_centro_custo_tenant')
    and exists (select 1 from pg_indexes where schemaname = 'app' and indexname = 'convite_usuario_email'),
  'a lista e a faixa de convites têm índice');

-- Diretora de A em aal2
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000d71a", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;

select results_eq(
  $$select email, perfil, situacao from app.listar_usuarios_cliente()$$,
  $$values ('consultor.usuarios@teste.invalid'::text, 'leitura'::text, 'ativo'::text),
           ('diretor2.usuarios.a@teste.invalid', 'diretor', 'ativo'),
           ('diretora.usuarios.a@teste.invalid', 'diretor', 'ativo'),
           ('gerente.usuarios.a@teste.invalid', 'gerente_obra', 'ativo')$$,
  'a lista traz só as pessoas do cliente ativo, em ordem de e-mail');
select is(
  (select obras from app.listar_usuarios_cliente() where email = 'gerente.usuarios.a@teste.invalid'),
  array['0c000000-0000-4000-8000-0000000071a1'::uuid],
  'a lista traz as obras liberadas da pessoa');
select ok(
  (select ultimo_acesso is not null from app.listar_usuarios_cliente() where email = 'diretora.usuarios.a@teste.invalid'),
  'a lista traz o último acesso');

-- Convite pelo e-mail
select lives_ok($$select app.convidar_usuario('ninguem.usuarios@teste.invalid', 'leitura')$$,
  'e-mail sem conta no APO é convidado sem erro');
select lives_ok($$select app.convidar_usuario('diretor.usuarios.b@teste.invalid', 'leitura')$$,
  'e-mail com conta em outro cliente recebe a mesma resposta');
select throws_ok($$select app.convidar_usuario('novo.usuarios@teste.invalid', 'administrador')$$, 'PT400', NULL,
  'perfil fora da lista é recusado');
select throws_ok($$select app.convidar_usuario('isto não é e-mail', 'leitura')$$, 'PT400', NULL,
  'e-mail fora do formato é recusado');
select throws_ok(
  $$select app.convidar_usuario('novo.usuarios@teste.invalid', 'gerente_obra', array['0c000000-0000-4000-8000-0000000071b1'::uuid])$$,
  '42501', NULL, 'obra de outro cliente é recusada');
select throws_ok($$select app.convidar_usuario('Consultor.Usuarios@teste.invalid', 'diretor')$$, 'PT409', NULL,
  'quem já tem acesso a este cliente não recebe convite');
select lives_ok(
  $$select app.convidar_usuario('  Novo.Usuarios@teste.invalid ', 'gerente_obra',
    array['0c000000-0000-4000-8000-0000000071a1'::uuid, '0c000000-0000-4000-8000-0000000071a1'::uuid], '203.0.113.71')$$,
  'o e-mail é normalizado e a obra repetida conta uma vez');
select lives_ok($$select app.convidar_usuario('operador.usuarios@teste.invalid', 'leitura')$$,
  'o convite não consulta a equipe da plataforma; a recusa fica no aceite');
select results_eq(
  $$select user_id, email, perfil, situacao, ultimo_acesso, obras from app.listar_usuarios_cliente() where user_id is null$$,
  $$values (null::uuid, 'diretor.usuarios.b@teste.invalid'::text, 'leitura'::text, 'pendente'::text, null::timestamptz, '{}'::uuid[]),
           (null, 'ninguem.usuarios@teste.invalid', 'leitura', 'pendente', null, '{}'),
           (null, 'novo.usuarios@teste.invalid', 'gerente_obra', 'pendente', null, array['0c000000-0000-4000-8000-0000000071a1'::uuid]),
           (null, 'operador.usuarios@teste.invalid', 'leitura', 'pendente', null, '{}')$$,
  'convites aparecem pendentes, sem conta e sem último acesso, mesmo para quem já entrou no APO');
select is((select count(*)::integer from app.listar_usuarios_cliente() where user_id is not null), 4,
  'nenhum convite virou vínculo');
select lives_ok($$select app.convidar_usuario('ninguem.usuarios@teste.invalid', 'comercial')$$,
  'convidar de novo renova o convite');
select is((select perfil from app.listar_usuarios_cliente() where email = 'ninguem.usuarios@teste.invalid'), 'comercial',
  'o convite renovado fica com o perfil novo, numa linha só');
select lives_ok($$select app.cancelar_convite('Ninguem.Usuarios@teste.invalid')$$, 'a diretora cancela um convite');
select lives_ok($$select app.cancelar_convite('ninguem.usuarios@teste.invalid')$$, 'cancelar de novo não dá erro');
select is((select count(*)::integer from app.listar_usuarios_cliente() where email = 'ninguem.usuarios@teste.invalid'), 0,
  'o convite cancelado sai da lista');

-- Perfil
select lives_ok($$select app.alterar_perfil_usuario('0a000000-0000-4000-8000-00000000c71a', 'leitura')$$,
  'a diretora troca o perfil da gerente');
select is((select perfil from app.listar_usuarios_cliente() where email = 'gerente.usuarios.a@teste.invalid'), 'leitura',
  'o perfil novo aparece na lista');
select throws_ok($$select app.alterar_perfil_usuario('0a000000-0000-4000-8000-00000000d71a', 'leitura')$$, 'PT409', NULL,
  'a diretora não rebaixa a si mesma');
select throws_ok($$select app.alterar_perfil_usuario('0a000000-0000-4000-8000-00000000d71c', 'leitura')$$, '42501', NULL,
  'pessoa de outro cliente recebe a mesma recusa de pessoa inexistente');
select throws_ok($$select app.alterar_perfil_usuario('0a000000-0000-4000-8000-00000000ffff', 'leitura')$$, '42501', NULL,
  'pessoa inexistente é recusada');
select throws_ok($$select app.alterar_perfil_usuario('0a000000-0000-4000-8000-00000000c71a', 'dono')$$, 'PT400', NULL,
  'perfil fora da lista na troca é recusado');

-- Obras
select lives_ok($$select app.liberar_obra_usuario('0a000000-0000-4000-8000-00000000c71a', '0c000000-0000-4000-8000-0000000071a2', true)$$,
  'a diretora libera a segunda obra');
select lives_ok($$select app.liberar_obra_usuario('0a000000-0000-4000-8000-00000000c71a', '0c000000-0000-4000-8000-0000000071a2', true)$$,
  'liberar de novo não dá erro');
select is((select obras from app.listar_usuarios_cliente() where email = 'gerente.usuarios.a@teste.invalid'),
  array['0c000000-0000-4000-8000-0000000071a1'::uuid, '0c000000-0000-4000-8000-0000000071a2'::uuid],
  'as duas obras aparecem');
select lives_ok($$select app.liberar_obra_usuario('0a000000-0000-4000-8000-00000000c71a', '0c000000-0000-4000-8000-0000000071a1', false)$$,
  'a diretora retira a primeira obra');
select is((select obras from app.listar_usuarios_cliente() where email = 'gerente.usuarios.a@teste.invalid'),
  array['0c000000-0000-4000-8000-0000000071a2'::uuid], 'sobra só a segunda');
select throws_ok($$select app.liberar_obra_usuario('0a000000-0000-4000-8000-00000000c71a', '0c000000-0000-4000-8000-0000000071b1', true)$$,
  '42501', NULL, 'obra de outro cliente não é liberada');
select throws_ok($$select app.liberar_obra_usuario('0a000000-0000-4000-8000-00000000d71c', '0c000000-0000-4000-8000-0000000071a1', true)$$,
  '42501', NULL, 'obra não é liberada para pessoa de outro cliente');

-- Bloqueio
select lives_ok($$select app.alterar_situacao_usuario('0a000000-0000-4000-8000-00000000c71a', 'bloqueado')$$,
  'a diretora bloqueia a gerente');
select is((select situacao from app.listar_usuarios_cliente() where email = 'gerente.usuarios.a@teste.invalid'), 'bloqueado',
  'a situação muda na lista');
select throws_ok($$select app.alterar_situacao_usuario('0a000000-0000-4000-8000-00000000d71a', 'bloqueado')$$, 'PT409', NULL,
  'a diretora não bloqueia a si mesma');
select throws_ok($$select app.alterar_situacao_usuario('0a000000-0000-4000-8000-00000000e71a', 'bloqueado')$$, 'PT409', NULL,
  'quem tem acesso a outro cliente não é bloqueado pelo diretor de um só');
select throws_ok($$select app.alterar_situacao_usuario('0a000000-0000-4000-8000-00000000d71c', 'bloqueado')$$, '42501', NULL,
  'diretor de outro cliente não é bloqueado');
select throws_ok($$select app.alterar_situacao_usuario('0a000000-0000-4000-8000-00000000c71a', 'suspenso')$$, 'PT400', NULL,
  'situação fora da lista é recusada');

-- Rebaixar o outro diretor deixa a diretora como única; ela não pode sair por conta própria
select lives_ok($$select app.alterar_perfil_usuario('0a000000-0000-4000-8000-00000000d71b', 'financeiro')$$,
  'a diretora rebaixa o outro diretor enquanto ela continua');

reset role;
select ok(not exists (select 1 from auth.sessions where user_id = '0a000000-0000-4000-8000-00000000c71a'),
  'bloquear apaga as sessões da pessoa no Auth');
select ok((select banned_until > now() + interval '50 years' from auth.users where id = '0a000000-0000-4000-8000-00000000c71a'),
  'bloquear marca banned_until, e o Auth recusa a próxima entrada');
select is(
  (select app.sobra_diretor('0e000000-0000-4000-8000-0000000071a0', '0a000000-0000-4000-8000-00000000d71a')), false,
  'sem a diretora o cliente ficaria sem diretor');
select results_eq(
  $$select evento, ator_id, alvo_id, detalhes, ip from app.evento_auditoria
    where tenant_id = '0e000000-0000-4000-8000-0000000071a0' and evento = 'convite' and ip is not null$$,
  $$values ('convite'::text, '0a000000-0000-4000-8000-00000000d71a'::uuid, null::uuid,
            '{"perfil": "gerente_obra", "obras": 1}'::jsonb, '203.0.113.71'::inet)$$,
  'o convite fica na trilha com a diretora e o IP, sem apontar conta');
select is(
  (select count(*)::integer from app.evento_auditoria
   where tenant_id = '0e000000-0000-4000-8000-0000000071a0' and evento = 'convite_cancelado'),
  1, 'só o cancelamento que apagou um convite fica na trilha');
select results_eq(
  $$select evento, detalhes from app.evento_auditoria
    where tenant_id = '0e000000-0000-4000-8000-0000000071a0' and alvo_id = '0a000000-0000-4000-8000-00000000c71a'
      and ator_id = '0a000000-0000-4000-8000-00000000d71a'
      and evento in ('perfil_alterado', 'obra_vinculada', 'obra_desvinculada', 'conta_bloqueada')
    order by id$$,
  $$values ('perfil_alterado'::text, '{"de": "gerente_obra", "para": "leitura"}'::jsonb),
           ('obra_vinculada', '{"centro_custo_id": "0c000000-0000-4000-8000-0000000071a2"}'),
           ('obra_desvinculada', '{"centro_custo_id": "0c000000-0000-4000-8000-0000000071a1"}'),
           ('conta_bloqueada', '{"de": "ativo", "para": "bloqueado"}')$$,
  'perfil, obras e bloqueio ficam na trilha, um evento por mudança');

-- Gerente bloqueada perde o cliente na hora, mesmo com o token ainda válido
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000c71a", "role": "authenticated", "aal": "aal1"}', true);
set local role authenticated;
select is(app.tenant_atual(), null, 'conta bloqueada fica sem cliente ativo');
reset role;

-- Reativação
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000d71a", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select lives_ok($$select app.alterar_situacao_usuario('0a000000-0000-4000-8000-00000000c71a', 'ativo')$$,
  'a diretora reativa a gerente');
reset role;
select is((select banned_until from auth.users where id = '0a000000-0000-4000-8000-00000000c71a'), null,
  'reativar limpa banned_until');
select is(
  (select count(*)::integer from app.evento_auditoria
   where alvo_id = '0a000000-0000-4000-8000-00000000c71a' and evento = 'conta_reativada'
     and tenant_id = '0e000000-0000-4000-8000-0000000071a0'),
  1, 'a reativação fica na trilha');

-- Conta criada pelo convite do Auth, antes de abrir o link: e-mail sem confirmação não vê nem aceita convite
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000f71a", "role": "authenticated", "aal": "aal1"}', true);
set local role authenticated;
select is((select count(*)::integer from app.listar_meus_convites()), 0, 'e-mail sem confirmação não vê convite');
select throws_ok($$select app.responder_convite('0e000000-0000-4000-8000-0000000071a0', true)$$, 'PT404', NULL,
  'e-mail sem confirmação não aceita convite');
reset role;
update auth.users set email_confirmed_at = now() where id = '0a000000-0000-4000-8000-00000000f71a';

-- A mesma pessoa depois de criar a senha
set local role authenticated;
select results_eq(
  $$select tenant_id, razao_social, perfil from app.listar_meus_convites()$$,
  $$values ('0e000000-0000-4000-8000-0000000071a0'::uuid, 'Construtora Usuários A'::text, 'gerente_obra'::text)$$,
  'com o e-mail confirmado ela vê o convite de A');
select throws_ok($$select app.responder_convite('0e000000-0000-4000-8000-0000000071b0', true)$$, 'PT404', NULL,
  'convite de outro cliente, que não existe, é recusado');
select lives_ok($$select app.responder_convite('0e000000-0000-4000-8000-0000000071a0', true, '203.0.113.72')$$,
  'ela aceita o convite');
select is((select count(*)::integer from app.listar_meus_convites()), 0, 'o convite aceito sai da faixa');
reset role;
select is(app.tenant_padrao('0a000000-0000-4000-8000-00000000f71a'), '0e000000-0000-4000-8000-0000000071a0'::uuid,
  'o cliente novo vira o cliente dela');
select results_eq(
  $$select ut.perfil, array(select ucc.centro_custo_id from app.usuario_centro_custo ucc
                            where ucc.user_id = ut.user_id and ucc.tenant_id = ut.tenant_id)
    from app.usuario_tenant ut
    where ut.user_id = '0a000000-0000-4000-8000-00000000f71a' and ut.tenant_id = '0e000000-0000-4000-8000-0000000071a0'$$,
  $$values ('gerente_obra'::text, array['0c000000-0000-4000-8000-0000000071a1'::uuid])$$,
  'o aceite cria o vínculo com o perfil e a obra do convite');
select results_eq(
  $$select ator_id, alvo_id, ip from app.evento_auditoria
    where tenant_id = '0e000000-0000-4000-8000-0000000071a0' and evento = 'convite_aceito'$$,
  $$values ('0a000000-0000-4000-8000-00000000f71a'::uuid, '0a000000-0000-4000-8000-00000000f71a'::uuid, '203.0.113.72'::inet)$$,
  'o aceite fica na trilha do cliente com quem aceitou');

-- Diretor de B, que já tem conta, recusa o convite de A
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000d71c", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select is((select count(*)::integer from app.listar_meus_convites()), 1, 'o diretor de B vê o convite de A');
select lives_ok($$select app.responder_convite('0e000000-0000-4000-8000-0000000071a0', false)$$, 'ele recusa');
select throws_ok($$select app.responder_convite('0e000000-0000-4000-8000-0000000071a0', true)$$, 'PT404', NULL,
  'convite recusado não volta a ser aceito');
select results_eq(
  $$select email from app.listar_usuarios_cliente()$$,
  $$values ('consultor.usuarios@teste.invalid'::text), ('diretor.usuarios.b@teste.invalid')$$,
  'o diretor de B vê só as pessoas de B, sem os convites de A');
select lives_ok($$select app.cancelar_convite('operador.usuarios@teste.invalid')$$,
  'o diretor de B tenta cancelar um convite de A');
select throws_ok($$select app.alterar_perfil_usuario('0a000000-0000-4000-8000-00000000c71a', 'diretor')$$, '42501', NULL,
  'o diretor de B não muda o perfil de quem é só de A');
select throws_ok($$select app.liberar_obra_usuario('0a000000-0000-4000-8000-00000000e71a', '0c000000-0000-4000-8000-0000000071a1', true)$$,
  '42501', NULL, 'o diretor de B não libera obra de A nem para quem também está em B');
reset role;
select ok(exists (select 1 from app.convite_usuario where email = 'operador.usuarios@teste.invalid'),
  'o convite de A continua depois da tentativa do diretor de B');
select ok(not exists (select 1 from app.usuario_tenant
                      where user_id = '0a000000-0000-4000-8000-00000000d71c' and tenant_id = '0e000000-0000-4000-8000-0000000071a0'),
  'a recusa não cria vínculo');

-- Conta da equipe da plataforma não aceita; convite vencido some da faixa e aparece vencido para a diretora
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000a71a", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select throws_ok($$select app.responder_convite('0e000000-0000-4000-8000-0000000071a0', true)$$, 'PT409', NULL,
  'a equipe da plataforma não aceita convite');
reset role;
update app.convite_usuario set expira_em = now() - interval '1 day' where email = 'operador.usuarios@teste.invalid';
set local role authenticated;
select is((select count(*)::integer from app.listar_meus_convites()), 0, 'convite vencido sai da faixa');
reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000d71a", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select is((select situacao from app.listar_usuarios_cliente() where email = 'operador.usuarios@teste.invalid'), 'vencido',
  'a diretora vê o convite como vencido');
reset role;

-- Diretora só com a senha
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000d71a", "role": "authenticated", "aal": "aal1"}', true);
set local role authenticated;
select throws_ok($$select * from app.listar_usuarios_cliente()$$, '42501', NULL, 'em aal1 a lista é recusada');
select throws_ok($$select app.convidar_usuario('outro.usuarios@teste.invalid', 'leitura')$$, '42501', NULL,
  'em aal1 o convite é recusado');
select throws_ok($$select app.alterar_situacao_usuario('0a000000-0000-4000-8000-00000000c71a', 'bloqueado')$$, '42501', NULL,
  'em aal1 o bloqueio é recusado');
reset role;

-- Financeiro em aal2 (o diretor rebaixado) não gerencia
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000d71b", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select throws_ok($$select * from app.listar_usuarios_cliente()$$, '42501', NULL, 'financeiro não abre a lista');
select throws_ok($$select app.convidar_usuario('outro.usuarios@teste.invalid', 'leitura')$$, '42501', NULL,
  'financeiro não convida');
reset role;

-- Teto da 0076: o 21º convite do cliente na mesma hora é recusado, com o aviso de limite de envio
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000d71a", "role": "authenticated", "aal": "aal2"}', true);
insert into app.evento_auditoria (tenant_id, evento, ator_papel)
select '0e000000-0000-4000-8000-0000000071a0', 'convite', 'usuario'
from generate_series(1, greatest(0, 20 - (select count(*)::integer from app.evento_auditoria
  where tenant_id = '0e000000-0000-4000-8000-0000000071a0' and evento = 'convite' and registrado_em > now() - interval '1 hour')));
set local role authenticated;
select throws_ok($$select app.convidar_usuario('teto.usuarios@teste.invalid', 'leitura')$$, 'PT429', NULL,
  'o 21º convite na mesma hora é recusado');
reset role;

select * from finish();
rollback;
