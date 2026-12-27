-- Migration 0087: origem do bloqueio da conta, janela de suporte de quem saiu da equipe e colunas de app.tenant
-- que o logado lê. Um cliente com diretora, gerente e financeiro; um operador ativo e uma pessoa de suporte com
-- janela aceita. Cria os próprios dados.
begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

insert into app.tenant (id, razao_social, cnpj, conta_origem) values
  ('0e000000-0000-4000-8000-0000000087a0', 'Construtora Endurecimento A', '00000000000187', 'endurecimento-a'),
  ('0e000000-0000-4000-8000-0000000087b0', 'Construtora Endurecimento B', '00000000000287', 'endurecimento-b');
insert into app.centro_custo (id, tenant_id, id_origem, nome) values
  ('0c000000-0000-4000-8000-0000000087a1', '0e000000-0000-4000-8000-0000000087a0', 8701, 'Obra Endurecimento A1');
insert into auth.users (id, email) values
  ('0a000000-0000-4000-8000-00000000d87a', 'diretora.endurecimento@teste.invalid'),
  ('0a000000-0000-4000-8000-00000000c87a', 'gerente.endurecimento@teste.invalid'),
  ('0a000000-0000-4000-8000-00000000f87a', 'financeiro.endurecimento@teste.invalid'),
  ('0a000000-0000-4000-8000-00000000a87a', 'operador.endurecimento@teste.invalid'),
  ('0a000000-0000-4000-8000-00000000587a', 'suporte.endurecimento@teste.invalid');
insert into app.usuario_tenant (user_id, tenant_id, perfil) values
  ('0a000000-0000-4000-8000-00000000d87a', '0e000000-0000-4000-8000-0000000087a0', 'diretor'),
  ('0a000000-0000-4000-8000-00000000c87a', '0e000000-0000-4000-8000-0000000087a0', 'gerente_obra'),
  ('0a000000-0000-4000-8000-00000000f87a', '0e000000-0000-4000-8000-0000000087a0', 'financeiro');
insert into app.operador_plataforma (user_id, papel) values
  ('0a000000-0000-4000-8000-00000000a87a', 'administrador'),
  ('0a000000-0000-4000-8000-00000000587a', 'suporte');
insert into app.acesso_suporte (tenant_id, user_id, motivo, horas, situacao, aceito_por, aceito_em, inicio, fim)
values ('0e000000-0000-4000-8000-0000000087a0', '0a000000-0000-4000-8000-00000000587a', 'Conferência da carga',
        2, 'aceito', '0a000000-0000-4000-8000-00000000d87a', now(), now(), now() + interval '2 hours');

-- Devolve o código e a dica da recusa, que é o que o painel lê para escolher a mensagem.
create function pg_temp.recusa(p_sql text) returns text language plpgsql as $$
declare
  v_dica text;
begin
  execute p_sql;
  return 'passou';
exception when others then
  get stacked diagnostics v_dica = pg_exception_hint;
  return sqlstate || ':' || v_dica;
end $$;
grant execute on function pg_temp.recusa(text) to authenticated;

-- Estrutura e permissões
select col_type_is('app', 'usuario', 'bloqueio_origem', 'text', 'app.usuario guarda a origem do bloqueio');
select throws_ok(
  $$update app.usuario set bloqueio_origem = 'suporte' where id = '0a000000-0000-4000-8000-00000000c87a'$$,
  '23514', null, 'origem fora da lista é recusada');
select ok(
  (select bool_and(p.prosecdef) and bool_and(p.proconfig @> array['search_path=""']) and count(*) = 2
   from pg_proc p
   where p.pronamespace = 'app'::regnamespace and p.proname in ('guardar_origem_bloqueio', 'vinculos_vivos')),
  'a função do gatilho e vinculos_vivos são definer com search_path vazio');
select ok(
  not has_function_privilege('public', 'app.guardar_origem_bloqueio()', 'execute')
    and not has_function_privilege('anon', 'app.guardar_origem_bloqueio()', 'execute')
    and not has_function_privilege('authenticated', 'app.guardar_origem_bloqueio()', 'execute')
    and not has_function_privilege('anon', 'app.vinculos_vivos(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'app.vinculos_vivos(uuid)', 'execute'),
  'nenhuma das duas fica ao alcance do logado nem do anônimo');
select has_trigger('app', 'usuario', 'guardar_origem_bloqueio', 'o gatilho da origem está em app.usuario');
select ok(
  not has_table_privilege('authenticated', 'app.usuario', 'update')
    and not has_table_privilege('authenticated', 'app.usuario', 'select'),
  'o logado segue sem ler nem alterar app.usuario direto');

-- Bloqueio feito pelo diretor: origem cliente, e o diretor desfaz
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000d87a", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select lives_ok($$select app.alterar_situacao_usuario('0a000000-0000-4000-8000-00000000c87a', 'bloqueado')$$,
  'a diretora bloqueia a gerente');
reset role;
select is((select bloqueio_origem from app.usuario where id = '0a000000-0000-4000-8000-00000000c87a'), 'cliente',
  'bloqueio feito pela diretora fica com origem cliente');
set local role authenticated;
select lives_ok($$select app.alterar_situacao_usuario('0a000000-0000-4000-8000-00000000c87a', 'ativo')$$,
  'a diretora desfaz o bloqueio que ela fez');
reset role;
select results_eq(
  $$select u.situacao, u.bloqueio_origem, au.banned_until
    from app.usuario u join auth.users au on au.id = u.id
    where u.id = '0a000000-0000-4000-8000-00000000c87a'$$,
  $$values ('ativo'::text, null::text, null::timestamptz)$$,
  'a reativação limpa a origem e o banned_until');

-- Bloqueio feito pelo suporte por SQL, sem usuário na sessão: origem plataforma, e o diretor não desfaz
select set_config('request.jwt.claims', '{}', true);
update app.usuario set situacao = 'bloqueado' where id = '0a000000-0000-4000-8000-00000000c87a';
update auth.users set banned_until = now() + interval '100 years' where id = '0a000000-0000-4000-8000-00000000c87a';
select is((select bloqueio_origem from app.usuario where id = '0a000000-0000-4000-8000-00000000c87a'), 'plataforma',
  'bloqueio sem usuário na sessão fica com origem plataforma');
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000d87a", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select is(
  pg_temp.recusa($$select app.alterar_situacao_usuario('0a000000-0000-4000-8000-00000000c87a', 'ativo')$$),
  '42501:bloqueio_plataforma',
  'a diretora não reativa conta bloqueada pela plataforma, e a recusa leva a dica que o painel traduz');
select is((select situacao from app.listar_usuarios_cliente() where email = 'gerente.endurecimento@teste.invalid'),
  'bloqueado', 'a conta segue bloqueada na lista da diretora');
reset role;
select ok(
  (select au.banned_until > now() + interval '50 years' from auth.users au where au.id = '0a000000-0000-4000-8000-00000000c87a'),
  'a recusa não mexe no banned_until');

-- Operador ativo conta como plataforma, tanto para desfazer quanto para bloquear. O update roda como dono,
-- como rodaria dentro de uma função definer chamada pelo operador.
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000a87a", "role": "authenticated", "aal": "aal2"}', true);
select lives_ok($$update app.usuario set situacao = 'ativo' where id = '0a000000-0000-4000-8000-00000000c87a'$$,
  'operador ativo desfaz o bloqueio da plataforma');
select is((select bloqueio_origem from app.usuario where id = '0a000000-0000-4000-8000-00000000c87a'), null,
  'e a origem volta a ficar vazia');
update app.usuario set situacao = 'bloqueado' where id = '0a000000-0000-4000-8000-00000000c87a';
select is((select bloqueio_origem from app.usuario where id = '0a000000-0000-4000-8000-00000000c87a'), 'plataforma',
  'bloqueio feito por operador ativo fica com origem plataforma');

-- Operador com a própria conta bloqueada deixa de contar como plataforma
select set_config('request.jwt.claims', '{}', true);
update app.usuario set situacao = 'bloqueado' where id = '0a000000-0000-4000-8000-00000000a87a';
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000a87a", "role": "authenticated", "aal": "aal2"}', true);
select is(
  pg_temp.recusa($$update app.usuario set situacao = 'ativo' where id = '0a000000-0000-4000-8000-00000000c87a'$$),
  '42501:bloqueio_plataforma',
  'operador bloqueado não desfaz bloqueio da plataforma');

-- Bloqueio anterior à migration não tem origem e segue com o diretor
select set_config('request.jwt.claims', '{}', true);
update app.usuario set bloqueio_origem = null where id = '0a000000-0000-4000-8000-00000000c87a';
update auth.users set banned_until = now() + interval '100 years' where id = '0a000000-0000-4000-8000-00000000c87a';
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000d87a", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select lives_ok($$select app.alterar_situacao_usuario('0a000000-0000-4000-8000-00000000c87a', 'ativo')$$,
  'a diretora reativa conta com bloqueio antigo, sem origem');
reset role;
select is((select banned_until from auth.users where id = '0a000000-0000-4000-8000-00000000c87a'), null,
  'e o banned_until é limpo');
select results_eq(
  $$select evento, count(*)::integer from app.evento_auditoria
    where tenant_id = '0e000000-0000-4000-8000-0000000087a0' and alvo_id = '0a000000-0000-4000-8000-00000000c87a'
      and evento in ('conta_bloqueada', 'conta_reativada')
    group by evento order by evento$$,
  $$values ('conta_bloqueada'::text, 3), ('conta_reativada', 3)$$,
  'a trilha segue recebendo um evento por mudança de situação');

-- Janela de suporte: vale enquanto a pessoa é operadora
select is(
  (select origem from app.vinculos_vivos('0a000000-0000-4000-8000-00000000587a')
   where tenant_id = '0e000000-0000-4000-8000-0000000087a0'),
  'suporte', 'operador com janela aceita tem o vínculo de suporte');
select set_config('request.jwt.claims',
  '{"sub": "0a000000-0000-4000-8000-00000000587a", "role": "authenticated", "aal": "aal2",
    "app_metadata": {"tenant_id": "0e000000-0000-4000-8000-0000000087a0"}}', true);
set local role authenticated;
select is(app.tenant_atual(), '0e000000-0000-4000-8000-0000000087a0', 'e entra no cliente pela janela');
select is((select count(*) from app.centro_custo), 1::bigint, 'lendo a obra do cliente');
reset role;
delete from app.operador_plataforma where user_id = '0a000000-0000-4000-8000-00000000587a';
select is(
  (select count(*) from app.vinculos_vivos('0a000000-0000-4000-8000-00000000587a')), 0::bigint,
  'fora de operador_plataforma a janela aceita deixa de valer');
set local role authenticated;
select is(app.tenant_atual(), null, 'quem saiu da equipe fica sem cliente, com o token e a janela ainda válidos');
select is((select count(*) from app.centro_custo), 0::bigint, 'e não lê mais obra nenhuma');
reset role;
select is(
  (select origem from app.vinculos_vivos('0a000000-0000-4000-8000-00000000d87a')
   where tenant_id = '0e000000-0000-4000-8000-0000000087a0'),
  'vinculo', 'o vínculo próprio da diretora segue igual');

-- Colunas de app.tenant
select ok(
  has_column_privilege('authenticated', 'app.tenant', 'id', 'select')
    and has_column_privilege('authenticated', 'app.tenant', 'razao_social', 'select')
    and has_column_privilege('authenticated', 'app.tenant', 'status', 'select')
    and has_column_privilege('authenticated', 'app.tenant', 'finalidade', 'select')
    and has_column_privilege('authenticated', 'app.tenant', 'subdominio', 'select'),
  'o logado lê id, razão social, status, finalidade e subdomínio');
select ok(
  not has_column_privilege('authenticated', 'app.tenant', 'cnpj', 'select')
    and not has_column_privilege('authenticated', 'app.tenant', 'conta_origem', 'select')
    and not has_column_privilege('authenticated', 'app.tenant', 'plano_codigo', 'select'),
  'o logado não lê cnpj, conta de origem nem plano');
select ok(
  not has_table_privilege('anon', 'app.tenant', 'select')
    and not has_any_column_privilege('anon', 'app.tenant', 'select'),
  'o anônimo segue sem ler app.tenant');
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-00000000f87a", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select results_eq(
  $$select id, razao_social, status, finalidade, subdominio from app.tenant$$,
  $$values ('0e000000-0000-4000-8000-0000000087a0'::uuid, 'Construtora Endurecimento A'::text, 'ativo'::text,
            'cliente'::text, null::text)$$,
  'o financeiro lê as colunas liberadas, só do próprio cliente');
select throws_ok($$select cnpj from app.tenant$$, '42501', null, 'cnpj é recusado');
select throws_ok($$select conta_origem from app.tenant$$, '42501', null, 'conta de origem é recusada');
select throws_ok($$select id from app.tenant where plano_codigo is not null$$, '42501', null,
  'plano é recusado também no filtro');
select throws_ok($$select * from app.tenant$$, '42501', null, 'select * é recusado');
-- limites_assistente lê plano_codigo como definer: a reserva não depende da coluna liberada.
select lives_ok(
  $$select app.reservar_pergunta('00000000-0000-4000-8000-000000008701', 'Quanto entra no mês?')$$,
  'função definer que usa o plano segue funcionando para o logado');
reset role;

select * from finish();
rollback;
