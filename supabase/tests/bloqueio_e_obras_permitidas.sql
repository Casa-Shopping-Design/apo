-- Migration 0078: conta bloqueada não age pelas funções que conferiam o vínculo ou o operador direto, e
-- obras_permitidas lê a sessão uma vez sem mudar o conjunto. Tenant A com três obras em duas empresas e uma
-- holding sem obra; tenant B com uma obra. Diretor, financeiro, gerente com duas obras e leitura com uma em A;
-- um suporte com janela aceita em A e um administrador da plataforma.
begin;
create extension if not exists pgtap with schema extensions;
select plan(46);

insert into app.tenant (id, razao_social, conta_origem, status) values
  ('0e000000-0000-4000-8000-0000000078a0', 'Construtora Bloqueio A', 'conta-bloqueio-a', 'ativo'),
  ('0e000000-0000-4000-8000-0000000078b0', 'Construtora Bloqueio B', 'conta-bloqueio-b', 'ativo');
insert into app.origem_configuracao (tenant_id, teto_pedidos_manuais_dia, cota_diaria_rest) values
  ('0e000000-0000-4000-8000-0000000078a0', 6, 100),
  ('0e000000-0000-4000-8000-0000000078b0', 6, 100);
insert into app.empresa (id, tenant_id, id_origem, nome) values
  ('0b000000-0000-4000-8000-0000000078e1', '0e000000-0000-4000-8000-0000000078a0', 7801, 'Empresa Bloqueio A1'),
  ('0b000000-0000-4000-8000-0000000078e2', '0e000000-0000-4000-8000-0000000078a0', 7802, 'Empresa Bloqueio A2'),
  ('0b000000-0000-4000-8000-0000000078e3', '0e000000-0000-4000-8000-0000000078a0', 7803, 'Holding Bloqueio A'),
  ('0b000000-0000-4000-8000-0000000078f1', '0e000000-0000-4000-8000-0000000078b0', 7801, 'Empresa Bloqueio B1');
insert into app.centro_custo (id, tenant_id, id_origem, nome, empresa_id) values
  ('0c000000-0000-4000-8000-0000000078a1', '0e000000-0000-4000-8000-0000000078a0', 7811, 'Obra Bloqueio A1', 7801),
  ('0c000000-0000-4000-8000-0000000078a2', '0e000000-0000-4000-8000-0000000078a0', 7812, 'Obra Bloqueio A2', 7801),
  ('0c000000-0000-4000-8000-0000000078a3', '0e000000-0000-4000-8000-0000000078a0', 7813, 'Obra Bloqueio A3', 7802),
  ('0c000000-0000-4000-8000-0000000078b1', '0e000000-0000-4000-8000-0000000078b0', 7811, 'Obra Bloqueio B1', 7801);

insert into auth.users (id, email) values
  ('0a000000-0000-4000-8000-00000000d78a', 'diretor.bloqueio.a@teste.invalid'),
  ('0a000000-0000-4000-8000-00000000f78a', 'financeiro.bloqueio.a@teste.invalid'),
  ('0a000000-0000-4000-8000-00000000c78a', 'gerente.bloqueio.a@teste.invalid'),
  ('0a000000-0000-4000-8000-00000000e78a', 'leitura.bloqueio.a@teste.invalid'),
  ('0a000000-0000-4000-8000-00000000d78b', 'diretor.bloqueio.b@teste.invalid'),
  ('0a000000-0000-4000-8000-00000000578a', 'suporte.bloqueio@teste.invalid'),
  ('0a000000-0000-4000-8000-00000000a78a', 'administrador.bloqueio@teste.invalid');
insert into app.usuario_tenant (user_id, tenant_id, perfil) values
  ('0a000000-0000-4000-8000-00000000d78a', '0e000000-0000-4000-8000-0000000078a0', 'diretor'),
  ('0a000000-0000-4000-8000-00000000f78a', '0e000000-0000-4000-8000-0000000078a0', 'financeiro'),
  ('0a000000-0000-4000-8000-00000000c78a', '0e000000-0000-4000-8000-0000000078a0', 'gerente_obra'),
  ('0a000000-0000-4000-8000-00000000e78a', '0e000000-0000-4000-8000-0000000078a0', 'leitura'),
  ('0a000000-0000-4000-8000-00000000d78b', '0e000000-0000-4000-8000-0000000078b0', 'diretor');
insert into app.usuario_centro_custo (user_id, tenant_id, centro_custo_id) values
  ('0a000000-0000-4000-8000-00000000c78a', '0e000000-0000-4000-8000-0000000078a0', '0c000000-0000-4000-8000-0000000078a1'),
  ('0a000000-0000-4000-8000-00000000c78a', '0e000000-0000-4000-8000-0000000078a0', '0c000000-0000-4000-8000-0000000078a2'),
  ('0a000000-0000-4000-8000-00000000e78a', '0e000000-0000-4000-8000-0000000078a0', '0c000000-0000-4000-8000-0000000078a3');
insert into app.operador_plataforma (user_id, papel) values
  ('0a000000-0000-4000-8000-00000000578a', 'suporte'),
  ('0a000000-0000-4000-8000-00000000a78a', 'administrador');
insert into app.acesso_suporte (tenant_id, user_id, motivo, horas, situacao, aceito_por, aceito_em, inicio, fim)
values ('0e000000-0000-4000-8000-0000000078a0', '0a000000-0000-4000-8000-00000000578a', 'Conferência da carga',
        2, 'aceito', '0a000000-0000-4000-8000-00000000d78a', now(), now(), now() + interval '2 hours');
select set_config('teste.janela',
  (select id::text from app.acesso_suporte where user_id = '0a000000-0000-4000-8000-00000000578a'), true);

-- As definições da 0048 e da 0036, para comparar o conjunto de antes com o de agora em cada perfil.
create function pg_temp.obras_permitidas_antes() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select cc.id
  from app.centro_custo cc
  where cc.tenant_id = app.tenant_atual()
    and (
      app.perfil_atual() in ('diretor', 'financeiro')
      or exists (
        select 1 from app.usuario_centro_custo ucc
        where ucc.user_id = app.usuario_atual() and ucc.centro_custo_id = cc.id
      )
      or exists (
        select 1 from app.vinculos_vivos(app.usuario_atual()) v
        where v.tenant_id = cc.tenant_id and v.origem = 'suporte'
      )
    )
$$;
create function pg_temp.empresas_permitidas_antes() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select e.id
  from app.empresa e
  where e.tenant_id = app.tenant_atual()
    and (
      app.perfil_atual() in ('diretor', 'financeiro')
      or (
        app.perfil_atual() = 'leitura'
        and exists (
          select 1 from app.centro_custo cc
          where cc.tenant_id = e.tenant_id and cc.empresa_id = e.id_origem
        )
        and not exists (
          select 1 from app.centro_custo cc
          where cc.tenant_id = e.tenant_id and cc.empresa_id = e.id_origem
            and cc.id not in (select pg_temp.obras_permitidas_antes())
        )
      )
    )
$$;

-- Estrutura
select ok(
  (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = 'app.operador_ativo(uuid)'::regprocedure)
    and not has_function_privilege('authenticated', 'app.operador_ativo(uuid)', 'execute')
    and not has_function_privilege('anon', 'app.operador_ativo(uuid)', 'execute'),
  'operador_ativo roda como dono, com search_path vazio, e ninguém da aplicação chama');
select ok(
  (select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
   where oid in ('app.e_operador()'::regprocedure, 'app.papel_operador()'::regprocedure,
                 'app.listar_clientes_operador()'::regprocedure, 'app.pedir_carga(uuid)'::regprocedure,
                 'app.cancelar_pedido(bigint)'::regprocedure, 'app.pedir_acesso_suporte(uuid, text, integer)'::regprocedure,
                 'app.encerrar_acesso_suporte(bigint)'::regprocedure, 'app.obras_permitidas()'::regprocedure,
                 'app.empresas_permitidas()'::regprocedure))
    and has_function_privilege('authenticated', 'app.e_operador()', 'execute')
    and has_function_privilege('authenticated', 'app.pedir_carga(uuid)', 'execute')
    and has_function_privilege('authenticated', 'app.obras_permitidas()', 'execute')
    and not has_function_privilege('anon', 'app.pedir_carga(uuid)', 'execute')
    and not has_function_privilege('anon', 'app.obras_permitidas()', 'execute'),
  'as funções redefinidas mantêm security definer, search_path vazio e os grants');

-- Regressão: o filtro por obra não chama função de sessão por linha.
select ok(
  (select prosrc !~ 'perfil_atual' from pg_proc where oid = 'app.obras_permitidas()'::regprocedure),
  'obras_permitidas não chama perfil_atual');
select is(
  (select count(*)::integer from pg_proc p, regexp_matches(p.prosrc, 'app\.(tenant_atual|usuario_atual|vinculos_vivos)\(', 'g')
   where p.oid = 'app.obras_permitidas()'::regprocedure),
  3,
  'obras_permitidas lê tenant, usuário e vínculo uma vez cada, fora do filtro por obra');
select is(
  (select count(*)::integer from pg_proc p, regexp_matches(p.prosrc, 'app\.(tenant_atual|perfil_atual)\(', 'g')
   where p.oid = 'app.empresas_permitidas()'::regprocedure),
  2,
  'empresas_permitidas lê tenant e perfil uma vez cada');

-- Obras e empresas: o mesmo conjunto de antes em cada perfil
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000d78a", "role": "authenticated", "aal": "aal2", "app_metadata": {"tenant_id": "0e000000-0000-4000-8000-0000000078a0"}}', true);
select set_eq('select * from app.obras_permitidas()',
  array['0c000000-0000-4000-8000-0000000078a1', '0c000000-0000-4000-8000-0000000078a2', '0c000000-0000-4000-8000-0000000078a3']::uuid[],
  'diretor vê as três obras do tenant');
select set_eq('select * from app.obras_permitidas()', 'select * from pg_temp.obras_permitidas_antes()',
  'diretor: mesmo conjunto de obras de antes');
select set_eq('select * from app.empresas_permitidas()', 'select * from pg_temp.empresas_permitidas_antes()',
  'diretor: mesmo conjunto de empresas de antes');

select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000f78a", "role": "authenticated", "aal": "aal2", "app_metadata": {"tenant_id": "0e000000-0000-4000-8000-0000000078a0"}}', true);
select set_eq('select * from app.obras_permitidas()',
  array['0c000000-0000-4000-8000-0000000078a1', '0c000000-0000-4000-8000-0000000078a2', '0c000000-0000-4000-8000-0000000078a3']::uuid[],
  'financeiro vê as três obras do tenant');
select set_eq('select * from app.obras_permitidas()', 'select * from pg_temp.obras_permitidas_antes()',
  'financeiro: mesmo conjunto de obras de antes');

select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000c78a", "role": "authenticated", "aal": "aal1", "app_metadata": {"tenant_id": "0e000000-0000-4000-8000-0000000078a0"}}', true);
select set_eq('select * from app.obras_permitidas()',
  array['0c000000-0000-4000-8000-0000000078a1', '0c000000-0000-4000-8000-0000000078a2']::uuid[],
  'gerente vê só as duas obras liberadas');
select set_eq('select * from app.obras_permitidas()', 'select * from pg_temp.obras_permitidas_antes()',
  'gerente: mesmo conjunto de obras de antes');
select is_empty('select * from app.empresas_permitidas()', 'gerente não vê empresa');

select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000e78a", "role": "authenticated", "aal": "aal1", "app_metadata": {"tenant_id": "0e000000-0000-4000-8000-0000000078a0"}}', true);
select set_eq('select * from app.obras_permitidas()', array['0c000000-0000-4000-8000-0000000078a3']::uuid[],
  'leitura vê só a obra liberada');
select set_eq('select * from app.obras_permitidas()', 'select * from pg_temp.obras_permitidas_antes()',
  'leitura: mesmo conjunto de obras de antes');
select set_eq('select * from app.empresas_permitidas()', array['0b000000-0000-4000-8000-0000000078e2']::uuid[],
  'leitura vê só a empresa cujas obras são todas dela');
select set_eq('select * from app.empresas_permitidas()', 'select * from pg_temp.empresas_permitidas_antes()',
  'leitura: mesmo conjunto de empresas de antes');

select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000578a", "role": "authenticated", "aal": "aal2", "app_metadata": {"tenant_id": "0e000000-0000-4000-8000-0000000078a0"}}', true);
select set_eq('select * from app.obras_permitidas()',
  array['0c000000-0000-4000-8000-0000000078a1', '0c000000-0000-4000-8000-0000000078a2', '0c000000-0000-4000-8000-0000000078a3']::uuid[],
  'janela de suporte vê as três obras do tenant');
select set_eq('select * from app.obras_permitidas()', 'select * from pg_temp.obras_permitidas_antes()',
  'janela de suporte: mesmo conjunto de obras de antes');
select set_eq('select * from app.empresas_permitidas()', 'select * from pg_temp.empresas_permitidas_antes()',
  'janela de suporte: mesmo conjunto de empresas de antes, sem a holding');

select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000d78b", "role": "authenticated", "aal": "aal2", "app_metadata": {"tenant_id": "0e000000-0000-4000-8000-0000000078a0"}}', true);
select is_empty('select * from app.obras_permitidas()', 'claim de outro tenant não abre obra nenhuma');

select set_config('request.jwt.claims', '{"role": "anon"}', true);
select is_empty('select * from app.obras_permitidas()', 'sem sessão não há obra');

-- Financeiro: pede enquanto ativo, para de pedir e de cancelar quando bloqueado
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000d78a", "role": "authenticated", "aal": "aal2", "app_metadata": {"tenant_id": "0e000000-0000-4000-8000-0000000078a0"}}', true);
set local role authenticated;
select set_config('teste.pedido', app.pedir_carga('0e000000-0000-4000-8000-0000000078a0')::text, true);
reset role;

select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000f78a", "role": "authenticated", "aal": "aal2", "app_metadata": {"tenant_id": "0e000000-0000-4000-8000-0000000078a0"}}', true);
set local role authenticated;
select is(app.pedir_carga('0e000000-0000-4000-8000-0000000078a0')::text, current_setting('teste.pedido'),
  'financeiro ativo pede carga e recebe o pedido aberto');
reset role;

update app.usuario set situacao = 'bloqueado' where id = '0a000000-0000-4000-8000-00000000f78a';

set local role authenticated;
select is(app.tenant_atual(), null, 'financeiro bloqueado fica sem tenant atual');
select throws_ok($$select app.pedir_carga('0e000000-0000-4000-8000-0000000078a0')$$, 'PT403', null,
  'financeiro bloqueado com token aal2 válido não pede carga');
select throws_ok(format($$select app.cancelar_pedido(%s)$$, current_setting('teste.pedido')), 'PT403', null,
  'financeiro bloqueado não cancela o pedido do cliente');
select is((select count(*)::integer from app.carga_pedido), 0, 'financeiro bloqueado não lê pedido');
reset role;
select is((select count(*)::integer from app.carga_pedido where tenant_id = '0e000000-0000-4000-8000-0000000078a0'), 1,
  'continua um pedido só no tenant');
select is((select situacao from app.carga_pedido where id = current_setting('teste.pedido')::bigint), 'pendente',
  'o pedido segue na fila');

-- Administrador da plataforma: operador enquanto ativo, nada depois do bloqueio
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000a78a", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select ok(app.e_operador(), 'administrador ativo é operador');
select is(app.papel_operador(), 'administrador', 'papel do administrador ativo');
select ok((select count(*) from app.carga_pedido where tenant_id = '0e000000-0000-4000-8000-0000000078a0') = 1,
  'administrador ativo lê o pedido');
select ok((select count(*) from app.listar_clientes_operador()) >= 2, 'administrador ativo lista os clientes');
reset role;

update app.usuario set situacao = 'bloqueado' where id = '0a000000-0000-4000-8000-00000000a78a';

set local role authenticated;
select ok(not app.e_operador(), 'operador bloqueado deixa de ser operador');
select is(app.papel_operador(), null, 'operador bloqueado fica sem papel');
select is((select count(*)::integer from app.carga_pedido), 0, 'operador bloqueado não lê app.carga_pedido');
select is((select count(*)::integer from app.evento_auditoria), 0, 'operador bloqueado não lê a auditoria');
select is((select count(*)::integer from app.listar_clientes_operador()), 0, 'operador bloqueado não lista clientes');
select throws_ok($$select app.pedir_carga('0e000000-0000-4000-8000-0000000078b0')$$, 'PT403', null,
  'operador bloqueado não pede carga');
select throws_ok(format($$select app.cancelar_pedido(%s)$$, current_setting('teste.pedido')), 'PT403', null,
  'operador bloqueado não cancela pedido');
select throws_ok($$select app.pedir_acesso_suporte('0e000000-0000-4000-8000-0000000078b0', 'Conferência da carga', 2)$$,
  'PT403', null, 'operador bloqueado não pede janela de suporte');
select throws_ok(
  format($$select app.encerrar_acesso_suporte(%s)$$, current_setting('teste.janela')),
  'PT403', null, 'administrador bloqueado não encerra janela de outro');
reset role;

-- Suporte com janela aberta: bloqueado, perde as obras e não mexe na janela
update app.usuario set situacao = 'bloqueado' where id = '0a000000-0000-4000-8000-00000000578a';
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000578a", "role": "authenticated", "aal": "aal2", "app_metadata": {"tenant_id": "0e000000-0000-4000-8000-0000000078a0"}}', true);
select is_empty('select * from app.obras_permitidas()', 'suporte bloqueado perde as obras da janela');
set local role authenticated;
select throws_ok(
  format($$select app.encerrar_acesso_suporte(%s)$$, current_setting('teste.janela')),
  'PT403', null, 'suporte bloqueado não encerra a própria janela');
reset role;

-- Diretor ativo segue cancelando, e o diretor reativa o financeiro, que volta a pedir
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000d78a", "role": "authenticated", "aal": "aal2", "app_metadata": {"tenant_id": "0e000000-0000-4000-8000-0000000078a0"}}', true);
set local role authenticated;
select lives_ok(format($$select app.cancelar_pedido(%s)$$, current_setting('teste.pedido')), 'diretor ativo cancela o pedido');
reset role;
update app.usuario set situacao = 'ativo' where id = '0a000000-0000-4000-8000-00000000f78a';
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000f78a", "role": "authenticated", "aal": "aal2", "app_metadata": {"tenant_id": "0e000000-0000-4000-8000-0000000078a0"}}', true);
set local role authenticated;
select lives_ok($$select app.pedir_carga('0e000000-0000-4000-8000-0000000078a0')$$, 'financeiro reativado volta a pedir carga');
reset role;

select * from finish();
rollback;
