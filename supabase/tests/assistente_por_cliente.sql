-- Migration 0081: nome e imagem do assistente por cliente. Todo perfil do tenant lê, com segundo fator quando o
-- vínculo exige; só o diretor grava, pela função, e só aponta para imagem da própria pasta que já está no bucket.
-- O bucket é privado e as políticas de storage fecham a pasta de cada tenant.
begin;
create extension if not exists pgtap with schema extensions;
select plan(39);

insert into app.tenant (id, razao_social) values
  ('0e000000-0000-4000-8000-0000000081a1', 'Construtora Avatar'),
  ('0e000000-0000-4000-8000-0000000081a2', 'Construtora Vizinha');

insert into auth.users (id, email) values
  ('0a000000-0000-4000-8000-0000000081d1', 'diretor.avatar@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000081f1', 'financeiro.avatar@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000081e1', 'leitura.avatar@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000081d2', 'diretor.vizinha@teste.invalid');

insert into app.usuario_tenant (user_id, tenant_id, perfil) values
  ('0a000000-0000-4000-8000-0000000081d1', '0e000000-0000-4000-8000-0000000081a1', 'diretor'),
  ('0a000000-0000-4000-8000-0000000081f1', '0e000000-0000-4000-8000-0000000081a1', 'financeiro'),
  ('0a000000-0000-4000-8000-0000000081e1', '0e000000-0000-4000-8000-0000000081a1', 'leitura'),
  ('0a000000-0000-4000-8000-0000000081d2', '0e000000-0000-4000-8000-0000000081a2', 'diretor');

-- Objetos já enviados, como o painel faz antes de chamar a função. O vizinho já tem configuração própria.
insert into storage.objects (bucket_id, name) values
  ('assistente', '0e000000-0000-4000-8000-0000000081a1/avatar-1.png'),
  ('assistente', '0e000000-0000-4000-8000-0000000081a1/avatar-2.webp'),
  ('assistente', '0e000000-0000-4000-8000-0000000081a2/avatar-1.png');
insert into app.assistente_configuracao (tenant_id, nome, avatar_caminho) values
  ('0e000000-0000-4000-8000-0000000081a2', 'Ajudante', '0e000000-0000-4000-8000-0000000081a2/avatar-1.png');

-- Catálogo
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'app.assistente_configuracao'::regclass),
  'assistente_configuracao tem RLS ligado e forçado');
select is((select count(*) from pg_policies where schemaname = 'app' and tablename = 'assistente_configuracao' and permissive = 'PERMISSIVE'),
  1::bigint, 'uma só política permissiva, de leitura');
select ok(exists (select 1 from pg_policies where schemaname = 'app' and tablename = 'assistente_configuracao'
                  and policyname = 'segundo_fator' and permissive = 'RESTRICTIVE' and cmd = 'ALL'),
  'a restritiva do segundo fator cobre todas as ações');
select ok(
  not has_table_privilege('authenticated', 'app.assistente_configuracao', 'insert')
    and not has_table_privilege('authenticated', 'app.assistente_configuracao', 'update')
    and not has_table_privilege('authenticated', 'app.assistente_configuracao', 'delete')
    and not has_table_privilege('anon', 'app.assistente_configuracao', 'select'),
  'ninguém da API grava direto na tabela e anônimo não lê');
select ok(
  (select prosecdef and proconfig @> array['search_path=""'] from pg_proc
   where oid = 'app.gravar_assistente_configuracao(text, text, boolean)'::regprocedure),
  'a função de gravação é security definer com search_path vazio');
select ok(
  not has_function_privilege('anon', 'app.gravar_assistente_configuracao(text, text, boolean)', 'execute')
    and has_function_privilege('authenticated', 'app.gravar_assistente_configuracao(text, text, boolean)', 'execute'),
  'anônimo não executa a gravação; usuário logado chega à função, que confere o perfil');
select is(
  (select (public, file_size_limit, allowed_mime_types) from storage.buckets where id = 'assistente'),
  (false, 262144::bigint, array['image/png', 'image/webp', 'image/jpeg']::text[]),
  'bucket privado, de até 256 KB, só PNG, WebP e JPEG');
select is(
  (select array_agg(cmd order by cmd) from pg_policies
   where schemaname = 'storage' and tablename = 'objects' and policyname like 'assistente_%'),
  array['DELETE', 'INSERT', 'SELECT']::text[],
  'uma política de storage por ação no bucket do assistente');
select throws_ok(
  $$insert into app.assistente_configuracao (tenant_id, avatar_caminho)
    values ('0e000000-0000-4000-8000-0000000081a1', '0e000000-0000-4000-8000-0000000081a2/avatar-1.png')$$,
  '23514', null, 'a própria tabela recusa caminho na pasta de outro tenant');

-- Diretor do tenant, com segundo fator
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000081d1", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select is((select count(*) from app.assistente_configuracao), 0::bigint,
  'sem configuração própria, o diretor não vê a do vizinho');
select is(
  app.gravar_assistente_configuracao('  Clara  ', '0e000000-0000-4000-8000-0000000081a1/avatar-1.png', false),
  null, 'primeira gravação não tem imagem anterior');
select is(
  (select (nome, avatar_caminho, atualizado_por) from app.assistente_configuracao),
  ('Clara'::text, '0e000000-0000-4000-8000-0000000081a1/avatar-1.png'::text, '0a000000-0000-4000-8000-0000000081d1'::uuid),
  'nome sem os espaços das pontas, imagem e quem gravou');
select is(
  app.gravar_assistente_configuracao('Clara', '0e000000-0000-4000-8000-0000000081a1/avatar-2.webp', false),
  '0e000000-0000-4000-8000-0000000081a1/avatar-1.png', 'trocar a imagem devolve o caminho anterior');
select is(
  app.gravar_assistente_configuracao('Clara Nova', null, false),
  null, 'mudar só o nome mantém a imagem e não devolve caminho');
select is((select avatar_caminho from app.assistente_configuracao),
  '0e000000-0000-4000-8000-0000000081a1/avatar-2.webp', 'a imagem continua a mesma');
select lives_ok($$select app.gravar_assistente_configuracao(repeat('a', 40), null, false)$$,
  'nome de 40 caracteres entra');
select throws_ok($$select app.gravar_assistente_configuracao('   ', null, false)$$, '22023', null,
  'nome vazio é recusado');
select throws_ok($$select app.gravar_assistente_configuracao(repeat('a', 41), null, false)$$, '22023', null,
  'nome com 41 caracteres é recusado');
select throws_ok(
  $$select app.gravar_assistente_configuracao('Clara', '0e000000-0000-4000-8000-0000000081a2/avatar-1.png', false)$$,
  '22023', null, 'caminho na pasta de outro tenant é recusado');
select throws_ok(
  $$select app.gravar_assistente_configuracao('Clara', '0e000000-0000-4000-8000-0000000081a1/avatar-9.png', false)$$,
  '22023', null, 'caminho sem objeto no bucket é recusado');
select throws_ok(
  $$update app.assistente_configuracao set nome = 'Direto'$$, '42501', null,
  'gravar direto na tabela é recusado');
select is(
  (select count(*) from storage.objects where bucket_id = 'assistente'),
  2::bigint, 'no storage o diretor vê só a pasta do próprio tenant');
select lives_ok(
  $$insert into storage.objects (bucket_id, name) values ('assistente', '0e000000-0000-4000-8000-0000000081a1/avatar-3.jpg')$$,
  'diretor envia imagem para a pasta do próprio tenant');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('assistente', '0e000000-0000-4000-8000-0000000081a2/avatar-3.jpg')$$,
  '42501', null, 'diretor não envia para a pasta de outro tenant');
select is(
  app.gravar_assistente_configuracao('Clara', null, true),
  '0e000000-0000-4000-8000-0000000081a1/avatar-2.webp', 'remover a imagem devolve o caminho que saiu');

-- Diretor sem segundo fator
reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000081d1", "role": "authenticated", "aal": "aal1"}', true);
set local role authenticated;
select is((select count(*) from app.assistente_configuracao), 0::bigint, 'sem segundo fator não lê a configuração');
select throws_ok($$select app.gravar_assistente_configuracao('Clara', null, false)$$, '42501', null,
  'sem segundo fator não grava');
select is((select count(*) from storage.objects where bucket_id = 'assistente'), 0::bigint,
  'sem segundo fator não lê a imagem');

-- Financeiro: lê, não grava
reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000081f1", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select is((select nome from app.assistente_configuracao), 'Clara', 'financeiro lê o nome do assistente');
select throws_ok($$select app.gravar_assistente_configuracao('Outro', null, false)$$, '42501', null,
  'financeiro não grava');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('assistente', '0e000000-0000-4000-8000-0000000081a1/avatar-4.png')$$,
  '42501', null, 'financeiro não envia imagem');
select is((select count(*) from storage.objects where bucket_id = 'assistente'), 3::bigint,
  'financeiro lê as imagens do próprio tenant');

-- Leitura, sem exigência de segundo fator no vínculo
reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000081e1", "role": "authenticated", "aal": "aal1"}', true);
set local role authenticated;
select is((select nome from app.assistente_configuracao), 'Clara', 'perfil leitura também vê o assistente');

-- Diretor do vizinho
reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000081d2", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select results_eq($$select tenant_id, nome from app.assistente_configuracao$$,
  $$values ('0e000000-0000-4000-8000-0000000081a2'::uuid, 'Ajudante'::text)$$,
  'o vizinho lê só a própria configuração');
select is(
  (select count(*) from storage.objects where name like '0e000000-0000-4000-8000-0000000081a1/%'),
  0::bigint, 'o vizinho não lê objeto da pasta de outro tenant');
select is((select count(*) from storage.objects where bucket_id = 'assistente'), 1::bigint,
  'o vizinho lê a própria imagem');

-- Anônimo
reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;
select throws_ok($$select app.gravar_assistente_configuracao('Clara', null, false)$$, '42501', null,
  'anônimo não chama a gravação');

-- Exclusão do tenant
reset role;
update app.tenant set status = 'inativo' where id = '0e000000-0000-4000-8000-0000000081a1';
select lives_ok($$select app.excluir_tenant('0e000000-0000-4000-8000-0000000081a1')$$, 'exclusão do tenant com assistente configurado');
select is((select count(*) from app.assistente_configuracao where tenant_id = '0e000000-0000-4000-8000-0000000081a1'), 0::bigint,
  'a configuração some com o tenant');

select * from finish();
rollback;
