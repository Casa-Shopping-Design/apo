-- Migration 0088: a reserva recusa a terceira pergunta aberta do usuário e a sétima do cliente, com o mesmo
-- P0001 'limite' do limite por hora. Pendente com mais de dois minutos não conta como aberta. Cliente A com
-- quatro gerentes, cliente B com um, e uma pessoa com vínculo em B e em C. Cria os próprios dados.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

insert into app.tenant (id, razao_social) values
  ('0e000000-0000-4000-8000-0000000088a0', 'Construtora Simultâneas A'),
  ('0e000000-0000-4000-8000-0000000088b0', 'Construtora Simultâneas B'),
  ('0e000000-0000-4000-8000-0000000088c0', 'Construtora Simultâneas C');
insert into auth.users (id, email) values
  ('0a000000-0000-4000-8000-0000000088a1', 'gerente1.simultaneas.a@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000088a2', 'gerente2.simultaneas.a@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000088a3', 'gerente3.simultaneas.a@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000088a4', 'gerente4.simultaneas.a@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000088b1', 'gerente.simultaneas.b@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000088e1', 'consultora.simultaneas@teste.invalid');
insert into app.usuario_tenant (user_id, tenant_id, perfil) values
  ('0a000000-0000-4000-8000-0000000088a1', '0e000000-0000-4000-8000-0000000088a0', 'gerente_obra'),
  ('0a000000-0000-4000-8000-0000000088a2', '0e000000-0000-4000-8000-0000000088a0', 'gerente_obra'),
  ('0a000000-0000-4000-8000-0000000088a3', '0e000000-0000-4000-8000-0000000088a0', 'gerente_obra'),
  ('0a000000-0000-4000-8000-0000000088a4', '0e000000-0000-4000-8000-0000000088a0', 'gerente_obra'),
  ('0a000000-0000-4000-8000-0000000088b1', '0e000000-0000-4000-8000-0000000088b0', 'gerente_obra'),
  ('0a000000-0000-4000-8000-0000000088e1', '0e000000-0000-4000-8000-0000000088b0', 'leitura'),
  ('0a000000-0000-4000-8000-0000000088e1', '0e000000-0000-4000-8000-0000000088c0', 'leitura');

select ok(
  (select prosecdef and proconfig @> array['search_path=""'] from pg_proc
   where oid = 'app.reservar_pergunta(uuid, text)'::regprocedure),
  'reservar_pergunta segue security definer com search_path vazio');
select ok(
  not has_function_privilege('anon', 'app.reservar_pergunta(uuid, text)', 'execute')
    and has_function_privilege('authenticated', 'app.reservar_pergunta(uuid, text)', 'execute'),
  'anônimo não reserva; logado reserva');

-- Por usuário: duas abertas passam, a terceira é recusada e não grava nada
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000088a1", "role": "authenticated"}', true);
set local role authenticated;
select lives_ok(
  $$select set_config('teste.primeira', app.reservar_pergunta(gen_random_uuid(), 'Quanto entra no mês?')::text, true)$$,
  'primeira pergunta aberta do usuário passa');
select lives_ok(
  $$select app.reservar_pergunta(gen_random_uuid(), 'Quanto sai no mês?')$$,
  'segunda pergunta aberta do usuário passa');
select throws_ok(
  $$select app.reservar_pergunta(gen_random_uuid(), 'Qual obra atrasou?')$$,
  'P0001', 'limite', 'terceira pergunta aberta do usuário é recusada com a mensagem limite');
reset role;
select is(
  (select count(*) from app.pergunta_assistente where user_id = '0a000000-0000-4000-8000-0000000088a1'),
  2::bigint, 'a recusa não grava reserva');

-- Concluir uma abre vaga
set local role authenticated;
select lives_ok(
  format($$select app.concluir_pergunta(%s, null, null, 'erro', null, null, null, null, null)$$,
    current_setting('teste.primeira')),
  'o usuário conclui a primeira');
select lives_ok(
  $$select app.reservar_pergunta(gen_random_uuid(), 'Qual obra atrasou?')$$,
  'com uma concluída, a terceira passa');

-- Pendente com mais de dois minutos não conta como aberta, e continua pendente
reset role;
update app.pergunta_assistente set criado_em = now() - interval '3 minutes'
where user_id = '0a000000-0000-4000-8000-0000000088a1' and resultado = 'pendente';
set local role authenticated;
select lives_ok(
  $$select app.reservar_pergunta(gen_random_uuid(), 'Quantas unidades em estoque?')$$,
  'com duas pendentes de três minutos, a reserva passa');
reset role;
select is(
  (select count(*) from app.pergunta_assistente
   where user_id = '0a000000-0000-4000-8000-0000000088a1' and resultado = 'pendente'),
  3::bigint, 'as pendentes de três minutos seguem pendentes; quem fecha é a regra dos dez minutos');
set local role authenticated;
select lives_ok(
  $$select app.reservar_pergunta(gen_random_uuid(), 'Qual o VSO do mês?')$$,
  'o usuário volta a ter duas abertas');

-- Por cliente: seis abertas passam, a sétima é recusada para quem não tem nenhuma
reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000088a2", "role": "authenticated"}', true);
set local role authenticated;
select lives_ok(
  $$select app.reservar_pergunta(gen_random_uuid(), 'Quanto entra no mês?') from generate_series(1, 2)$$,
  'segundo gerente abre duas');
reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000088a3", "role": "authenticated"}', true);
set local role authenticated;
select lives_ok(
  $$select set_config('teste.do_terceiro', app.reservar_pergunta(gen_random_uuid(), 'Quanto sai no mês?')::text, true)$$,
  'terceiro gerente abre a quinta do cliente');
select lives_ok(
  $$select app.reservar_pergunta(gen_random_uuid(), 'Qual obra atrasou?')$$,
  'e a sexta');
reset role;
select is(
  (select count(*) from app.pergunta_assistente
   where tenant_id = '0e000000-0000-4000-8000-0000000088a0' and resultado = 'pendente'
     and criado_em >= now() - interval '2 minutes'),
  6::bigint, 'o cliente A tem seis perguntas abertas');
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000088a4", "role": "authenticated"}', true);
set local role authenticated;
select throws_ok(
  $$select app.reservar_pergunta(gen_random_uuid(), 'Quantas unidades em estoque?')$$,
  'P0001', 'limite', 'sétima pergunta aberta do cliente é recusada, mesmo para quem não tem nenhuma');
reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000088b1", "role": "authenticated"}', true);
set local role authenticated;
select lives_ok(
  $$select app.reservar_pergunta(gen_random_uuid(), 'Quanto entra no mês?')$$,
  'o cliente B não é afetado pelas abertas do cliente A');
reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000088a3", "role": "authenticated"}', true);
set local role authenticated;
select lives_ok(
  format($$select app.concluir_pergunta(%s, null, null, 'erro', null, null, null, null, null)$$,
    current_setting('teste.do_terceiro')),
  'terceiro gerente conclui uma');
reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000088a4", "role": "authenticated"}', true);
set local role authenticated;
select lives_ok(
  $$select app.reservar_pergunta(gen_random_uuid(), 'Quantas unidades em estoque?')$$,
  'com uma concluída, o cliente A volta a ter vaga');

-- O usuário é contado em todos os clientes dele
reset role;
select set_config('request.jwt.claims',
  '{"sub": "0a000000-0000-4000-8000-0000000088e1", "role": "authenticated", "aal": "aal2",
    "app_metadata": {"tenant_id": "0e000000-0000-4000-8000-0000000088b0"}}', true);
set local role authenticated;
select lives_ok(
  $$select app.reservar_pergunta(gen_random_uuid(), 'Quanto entra no mês?')$$,
  'pessoa com dois clientes abre uma pergunta no B');
reset role;
select set_config('request.jwt.claims',
  '{"sub": "0a000000-0000-4000-8000-0000000088e1", "role": "authenticated", "aal": "aal2",
    "app_metadata": {"tenant_id": "0e000000-0000-4000-8000-0000000088c0"}}', true);
set local role authenticated;
select lives_ok(
  $$select app.reservar_pergunta(gen_random_uuid(), 'Quanto sai no mês?')$$,
  'e outra no C');
select throws_ok(
  $$select app.reservar_pergunta(gen_random_uuid(), 'Qual obra atrasou?')$$,
  'P0001', 'limite', 'a terceira é recusada no C, com uma só aberta lá: a conta é por pessoa');
reset role;

select * from finish();
rollback;
