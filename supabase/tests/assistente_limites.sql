-- Limites da 0075: resultado acima de 256 KB recusado, pendente contando pelo teto por pergunta, pergunta
-- acima de 500 caracteres recusada por RPC direta, pendente antiga fechada pela reserva e marts.obra_nome
-- só com id e nome, dentro do RLS de quem consulta. As execuções ficam no fim, porque executar_consulta
-- deixa a transação só de leitura.
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

insert into app.tenant (id, razao_social) values
  ('0e000000-0000-4000-8000-0000000075a1', 'Construtora Limites A'),
  ('0e000000-0000-4000-8000-0000000075b1', 'Construtora Limites B');

insert into app.centro_custo (id, tenant_id, id_origem, nome) values
  ('0c000000-0000-4000-8000-0000000075a1', '0e000000-0000-4000-8000-0000000075a1', 7501, 'Residencial Aurora'),
  ('0c000000-0000-4000-8000-0000000075a2', '0e000000-0000-4000-8000-0000000075a1', 7502, 'Parque das Aguas'),
  ('0c000000-0000-4000-8000-0000000075b1', '0e000000-0000-4000-8000-0000000075b1', 7501, 'Obra de outro tenant');

insert into auth.users (id, email) values
  ('0a000000-0000-4000-8000-0000000075a1', 'gerente.limites.a@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000075b1', 'gerente.limites.b@teste.invalid');

insert into app.usuario_tenant (user_id, tenant_id, perfil) values
  ('0a000000-0000-4000-8000-0000000075a1', '0e000000-0000-4000-8000-0000000075a1', 'gerente_obra'),
  ('0a000000-0000-4000-8000-0000000075b1', '0e000000-0000-4000-8000-0000000075b1', 'gerente_obra');

insert into app.usuario_centro_custo (user_id, tenant_id, centro_custo_id) values
  ('0a000000-0000-4000-8000-0000000075a1', '0e000000-0000-4000-8000-0000000075a1', '0c000000-0000-4000-8000-0000000075a1'),
  ('0a000000-0000-4000-8000-0000000075a1', '0e000000-0000-4000-8000-0000000075a1', '0c000000-0000-4000-8000-0000000075a2'),
  ('0a000000-0000-4000-8000-0000000075b1', '0e000000-0000-4000-8000-0000000075b1', '0c000000-0000-4000-8000-0000000075b1');

delete from app.chave_assinatura_consulta;
insert into app.chave_assinatura_consulta (chave) values ('chave-local-do-teste-limites-00000000');
create function pg_temp.assinar(p_texto text) returns text language sql as $$
  select encode(extensions.hmac(p_texto, 'chave-local-do-teste-limites-00000000', 'sha256'), 'hex')
$$;
grant execute on function pg_temp.assinar(text) to authenticated;

-- Estrutura e permissões
select ok(
  (select prosecdef and proconfig @> array['search_path=""'] from pg_proc
   where oid = 'app.reservar_pergunta(uuid, text)'::regprocedure),
  'reservar_pergunta segue security definer com search_path vazio'
);
select ok(
  not has_function_privilege('anon', 'app.reservar_pergunta(uuid, text)', 'execute')
  and not has_function_privilege('anon', 'marts.executar_consulta(bigint, text, text)', 'execute')
  and has_function_privilege('authenticated', 'marts.executar_consulta(bigint, text, text)', 'execute'),
  'anônimo não reserva nem executa; logado executa'
);
select is(
  (select prosecdef from pg_proc where oid = 'marts.executar_consulta(bigint, text, text)'::regprocedure),
  false,
  'executar_consulta segue com o papel de quem chama'
);
select ok(
  (select reloptions @> array['security_invoker=true'] from pg_class where oid = 'marts.obra_nome'::regclass),
  'obra_nome é security_invoker'
);
select ok(
  not has_table_privilege('anon', 'marts.obra_nome', 'select')
  and has_table_privilege('authenticated', 'marts.obra_nome', 'select'),
  'obra_nome é lida só por quem está logado'
);
select is(
  (select array_agg(attname::text order by attnum) from pg_attribute
   where attrelid = 'marts.obra_nome'::regclass and attnum > 0 and not attisdropped),
  array['id', 'nome'],
  'obra_nome mostra só id e nome'
);

-- Pergunta acima de 500 caracteres
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000075a1", "role": "authenticated"}', true);
set local role authenticated;
select throws_ok(
  format($$select app.reservar_pergunta('00000000-0000-4000-8000-000000007501', %L)$$, repeat('x', 501)),
  '22023',
  'pergunta acima de 500 caracteres',
  'pergunta de 501 caracteres é recusada'
);
select lives_ok(
  format($$select set_config('teste.limite_500', app.reservar_pergunta('00000000-0000-4000-8000-000000007502', %L)::text, true)$$,
    repeat('x', 500)),
  'pergunta de 500 caracteres é reservada'
);

-- Vinte pendentes somam o teto diário (20 x US$ 0,25 = US$ 5): a vigésima primeira é recusada. Desde a 0088
-- só duas do usuário ficam abertas juntas, então as outras dezenove entram com três minutos: fora da janela de
-- pergunta em andamento e dentro dos dez minutos em que a reserva ainda não as fecha.
reset role;
insert into app.pergunta_assistente (user_id, tenant_id, id_requisicao, pergunta, resultado, criado_em)
select '0a000000-0000-4000-8000-0000000075a1', '0e000000-0000-4000-8000-0000000075a1', gen_random_uuid(),
       'Quanto entra no mês?', 'pendente', now() - interval '3 minutes'
from generate_series(1, 19);
select is(
  (select count(*) from app.pergunta_assistente
   where tenant_id = '0e000000-0000-4000-8000-0000000075a1' and resultado = 'pendente' and custo_estimado is null),
  20::bigint,
  'vinte reservas pendentes, todas sem custo'
);
set local role authenticated;
select throws_ok(
  $$select app.reservar_pergunta('00000000-0000-4000-8000-000000007503', 'Quanto sai no mês?')$$,
  'P0001',
  'teto',
  'vigésima primeira reserva com vinte pendentes levanta teto'
);

-- Pendente com mais de dez minutos é fechada como erro, no teto, pela reserva seguinte do tenant
reset role;
insert into app.pergunta_assistente (user_id, tenant_id, id_requisicao, pergunta, resultado, criado_em) values
  ('0a000000-0000-4000-8000-0000000075b1', '0e000000-0000-4000-8000-0000000075b1',
   '00000000-0000-4000-8000-000000007504', 'Pergunta de função que morreu', 'pendente', now() - interval '11 minutes'),
  ('0a000000-0000-4000-8000-0000000075b1', '0e000000-0000-4000-8000-0000000075b1',
   '00000000-0000-4000-8000-000000007505', 'Pergunta ainda em andamento', 'pendente', now() - interval '2 minutes');
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000075b1", "role": "authenticated"}', true);
set local role authenticated;
select lives_ok(
  $$select set_config('teste.limite_b', app.reservar_pergunta('00000000-0000-4000-8000-000000007506', 'Qual obra atrasou?')::text, true)$$,
  'reserva do tenant B passa com uma pendente antiga'
);
reset role;
select results_eq(
  $$select resultado, custo_estimado from app.pergunta_assistente
    where id_requisicao = '00000000-0000-4000-8000-000000007504'$$,
  $$values ('erro'::text, 0.25::numeric)$$,
  'pendente de onze minutos é fechada como erro com custo no teto'
);
select results_eq(
  $$select resultado, custo_estimado from app.pergunta_assistente
    where id_requisicao = '00000000-0000-4000-8000-000000007505'$$,
  $$values ('pendente'::text, null::numeric)$$,
  'pendente de dois minutos segue aberta'
);
select is(
  (select count(*) from app.pergunta_assistente
   where tenant_id = '0e000000-0000-4000-8000-0000000075a1' and resultado = 'erro'),
  0::bigint,
  'reserva do tenant B não mexe nas pendentes do tenant A'
);

-- marts.obra_nome dentro do RLS de quem consulta
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000075a1", "role": "authenticated"}', true);
set local role authenticated;
select results_eq(
  $$select nome from marts.obra_nome order by nome$$,
  $$values ('Parque das Aguas'::text), ('Residencial Aurora'::text)$$,
  'gerente do tenant A vê só as obras dele'
);
reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000075b1", "role": "authenticated"}', true);
set local role authenticated;
select results_eq(
  $$select id from marts.obra_nome$$,
  $$values ('0c000000-0000-4000-8000-0000000075b1'::uuid)$$,
  'gerente do tenant B vê só a obra dele'
);
reset role;
select set_config('request.jwt.claims', '{}', true);
set local role anon;
select throws_ok(
  $$select * from marts.obra_nome$$,
  '42501',
  null,
  'anônimo não lê obra_nome'
);

-- Resultado acima de 256 KB é recusado; abaixo passa. Cada execução roda num bloco desfeito, para a mesma
-- reserva servir às duas e a transação não ficar só de leitura.
reset role;
create function pg_temp.executar(p_sql text) returns jsonb language plpgsql as $$
declare
  linhas jsonb;
begin
  begin
    linhas := marts.executar_consulta(current_setting('teste.limite_b')::bigint, p_sql, pg_temp.assinar(p_sql));
    raise exception using errcode = 'P0099';
  exception when sqlstate 'P0099' then null;
  end;
  return linhas;
end;
$$;
grant execute on function pg_temp.executar(text) to authenticated;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000075b1", "role": "authenticated"}', true);
set local role authenticated;
select throws_ok(
  $$select pg_temp.executar('select repeat(''a'', 300000) as x from marts.obra_nome')$$,
  '54000',
  'resultado acima de 256 KB',
  'resultado de 300 KB é recusado'
);
select throws_ok(
  $$select pg_temp.executar('select string_agg(repeat(''a'', 1000), '''') as x from generate_series(1, 300)')$$,
  '54000',
  'resultado acima de 256 KB',
  'string_agg que passa de 256 KB também é recusado'
);
select is(
  pg_temp.executar('select nome from marts.obra_nome'),
  '[{"nome": "Obra de outro tenant"}]'::jsonb,
  'resultado pequeno passa, com o RLS de quem pergunta'
);
select is(
  length(pg_temp.executar('select repeat(''a'', 200000) as x from marts.obra_nome') -> 0 ->> 'x'),
  200000,
  'resultado de 200 KB passa'
);

select * from finish();
rollback;
