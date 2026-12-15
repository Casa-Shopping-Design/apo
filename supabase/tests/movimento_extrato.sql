-- Movimento do extrato e pendências de conciliação (migration 0083). Valores inventados; as datas contam de hoje
-- em São Paulo, porque a idade da pendência depende do dia em que o teste roda.
--   Empresa 2: cinco movimentos, dois sem conciliação (3 e 40 dias), um estorno e uma transferência.
--   Empresa 4: uma pendência de 120 dias. Empresa 5: só estoque, que não é caixa.
begin;
create extension if not exists pgtap with schema extensions;
select plan(23);

select set_config('teste.hoje', ((now() at time zone 'America/Sao_Paulo')::date)::text, true);

insert into app.tenant (id, razao_social) values
  ('0e000000-0000-4000-8000-0000000083a1', 'Construtora Extrato'),
  ('0e000000-0000-4000-8000-0000000083a2', 'Construtora Extrato vizinha');
insert into app.centro_custo (id, tenant_id, id_origem, nome, empresa_id) values
  ('0c000000-0000-4000-8000-0000000083a1', '0e000000-0000-4000-8000-0000000083a1', 2, 'Obra Lago', 2),
  ('0c000000-0000-4000-8000-0000000083a4', '0e000000-0000-4000-8000-0000000083a1', 4, 'Obra Serra', 4);
insert into auth.users (id, email) values
  ('0a000000-0000-4000-8000-0000000083d1', 'diretor.extrato@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000083b1', 'leitura.extrato@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000083c1', 'gerente.extrato@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000083d2', 'diretor.extrato.vizinho@teste.invalid');
insert into app.usuario_tenant (user_id, tenant_id, perfil) values
  ('0a000000-0000-4000-8000-0000000083d1', '0e000000-0000-4000-8000-0000000083a1', 'diretor'),
  ('0a000000-0000-4000-8000-0000000083b1', '0e000000-0000-4000-8000-0000000083a1', 'leitura'),
  ('0a000000-0000-4000-8000-0000000083c1', '0e000000-0000-4000-8000-0000000083a1', 'gerente_obra'),
  ('0a000000-0000-4000-8000-0000000083d2', '0e000000-0000-4000-8000-0000000083a2', 'diretor');
insert into app.usuario_centro_custo (user_id, tenant_id, centro_custo_id) values
  ('0a000000-0000-4000-8000-0000000083b1', '0e000000-0000-4000-8000-0000000083a1', '0c000000-0000-4000-8000-0000000083a1'),
  ('0a000000-0000-4000-8000-0000000083c1', '0e000000-0000-4000-8000-0000000083a1', '0c000000-0000-4000-8000-0000000083a1');

insert into raw.registro (tenant_id, endpoint, payload, hash_registro)
select t.id::uuid, 'companies', jsonb_build_object('id', n, 'name', 'Empresa ' || n), 'empresa-' || n
from (values ('0e000000-0000-4000-8000-0000000083a1', 2), ('0e000000-0000-4000-8000-0000000083a1', 4),
             ('0e000000-0000-4000-8000-0000000083a1', 5), ('0e000000-0000-4000-8000-0000000083a2', 2)) as t (id, n);

create temporary table movimento (id integer, empresa integer, dias_atras integer, tipo text, origem text,
                                  descricao text, valor numeric, conciliado boolean, titulo integer, parcela integer)
  on commit drop;
insert into movimento values
  (1, 2, 100, 'Income', 'CR', 'Recebimento', 500, true, 71, 3),
  (2, 2, 40, 'Expense', 'CP', 'Pagamento', 120, false, 88, 1),
  (3, 2, 3, 'Expense', 'CP', 'Estorno de baixa', -20, false, 88, 1),
  (4, 2, 3, 'Expense', 'BC', 'Transferência', 300, true, null, null),
  (5, 2, 3, 'Income', 'BC', 'Inicialização de Saldo', 7, true, null, null),
  (6, 4, 120, 'Income', 'CR', 'Recebimento', 50, false, null, null),
  (7, 5, 3, 'Expense', 'GE', 'Realocação Estoque - entrada', 90, false, null, null),
  (8, null, 3, 'Income', 'CR', 'Recebimento', 999, false, null, null);
insert into raw.registro (tenant_id, endpoint, payload, hash_registro, chave_origem)
select '0e000000-0000-4000-8000-0000000083a1', 'accounts-statements',
  jsonb_strip_nulls(jsonb_build_object('id', id, 'companyId', empresa,
    'date', (current_setting('teste.hoje')::date - dias_atras)::text, 'type', tipo, 'statementOrigin', origem,
    'statementType', descricao, 'value', valor, 'billId', titulo, 'installmentNumber', parcela,
    'reconciliationDate', case when conciliado then (current_setting('teste.hoje')::date - dias_atras)::text end)),
  'movimento-' || id, id::text
from movimento;
insert into raw.registro (tenant_id, endpoint, payload, hash_registro, chave_origem) values
  ('0e000000-0000-4000-8000-0000000083a2', 'accounts-statements',
   jsonb_build_object('id', 1, 'companyId', 2, 'date', (current_setting('teste.hoje')::date - 5)::text,
     'type', 'Income', 'statementOrigin', 'CR', 'value', 8000),
   'movimento-vizinho', '1');

select staging.recarregar_contabil('0e000000-0000-4000-8000-0000000083a1');
select staging.recarregar_contabil('0e000000-0000-4000-8000-0000000083a2');

select lives_ok($$select staging.recarregar_caixa_diario('0e000000-0000-4000-8000-0000000083a1')$$, 'a recarga roda');
select staging.recarregar_caixa_diario('0e000000-0000-4000-8000-0000000083a2');
create temporary table antes on commit drop as select * from staging.movimento_extrato;
select staging.recarregar_caixa_diario('0e000000-0000-4000-8000-0000000083a1');
select set_eq('select * from staging.movimento_extrato', 'select * from antes', 'rodar de novo não muda nem duplica nada');

select results_eq(
  $$select id_origem, categoria, conciliado, id_titulo, parcela from staging.movimento_extrato
    where tenant_id = '0e000000-0000-4000-8000-0000000083a1' order by id_origem$$,
  $$values (1::bigint, 'movimento', true, 71::bigint, 3), (2, 'movimento', false, 88, 1), (3, 'movimento', false, 88, 1),
           (4, 'transferencia', true, null, null), (5, 'ajuste', true, null, null), (6, 'movimento', false, null, null)$$,
  'cada movimento com a categoria, a conciliação e o título; estoque e movimento sem empresa ficam de fora');
select is((select conciliado_em from staging.movimento_extrato where tenant_id = '0e000000-0000-4000-8000-0000000083a1'
  and id_origem = 1), current_setting('teste.hoje')::date - 100, 'a data de conciliação vem da origem');
select results_eq(
  $$select dia, entradas, saidas, transferencias, ajustes, movimentos, conciliados from staging.caixa_diario
    where tenant_id = '0e000000-0000-4000-8000-0000000083a1' and dia = current_setting('teste.hoje')::date - 3$$,
  $$values (current_setting('teste.hoje')::date - 3, 0::numeric, -20::numeric, -300::numeric, 7::numeric, 3, 2)$$,
  'o caixa do dia sai da mesma leitura, com estorno, transferência e ajuste cada um no seu lugar');

select set_config('teste.e2', (select id::text from app.empresa
  where tenant_id = '0e000000-0000-4000-8000-0000000083a1' and id_origem = 2), true);
select set_config('teste.e4', (select id::text from app.empresa
  where tenant_id = '0e000000-0000-4000-8000-0000000083a1' and id_origem = 4), true);

create function pg_temp.entrar(p_usuario text, p_aal text default 'aal2') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_usuario, 'role', 'authenticated', 'aal', p_aal)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

reset role;
select pg_temp.entrar('0a000000-0000-4000-8000-0000000083d1');

select results_eq(
  $$select id_origem, efeito, idade_dias, operacao, origem from marts.extrato_pendente order by id_origem$$,
  $$values (2::bigint, -120::numeric, 40, 'Pagamento', 'CP'), (3, 20, 3, 'Estorno de baixa', 'CP'),
           (6, 50, 120, 'Recebimento', 'CR')$$,
  'a lista traz só o que não tem data de conciliação, com o sinal do caixa e a idade em dias');
select results_eq(
  $$select movimentos_90_dias, conciliados_90_dias, pendentes, pendentes_ate_7_dias, pendentes_8_a_30_dias,
      pendentes_31_a_90_dias, pendentes_acima_90_dias, pendente_entradas, pendente_saidas
    from marts.extrato_conciliacao_empresa where empresa_id = current_setting('teste.e2')::uuid$$,
  $$values (4, 2, 2, 1, 0, 1, 0, 20::numeric, -120::numeric)$$,
  'o resumo da empresa conta os 90 dias e separa as pendências por idade');
select results_eq(
  $$select pendentes, pendentes_acima_90_dias, pendente_mais_antigo, ultimo_dia
    from marts.extrato_conciliacao_empresa where empresa_id = current_setting('teste.e4')::uuid$$,
  $$values (1, 1, current_setting('teste.hoje')::date - 120, current_setting('teste.hoje')::date - 120)$$,
  'pendência antiga cai na faixa acima de 90 dias');
select is((select count(*) from marts.extrato_conciliacao_empresa), 2::bigint, 'empresa só com estoque não aparece');

reset role;
select pg_temp.entrar('0a000000-0000-4000-8000-0000000083d1', 'aal1');
select is((select count(*) from marts.extrato_pendente), 0::bigint, 'sem o segundo fator a lista vem vazia');

reset role;
select pg_temp.entrar('0a000000-0000-4000-8000-0000000083d2');
select results_eq($$select efeito from marts.extrato_pendente$$, $$values (8000::numeric)$$,
  'o vizinho só vê a pendência dele');
select is((select count(*) from staging.movimento_extrato where empresa_id = current_setting('teste.e2')::uuid), 0::bigint,
  'nem pela tabela o vizinho chega ao movimento de outro cliente');

reset role;
select pg_temp.entrar('0a000000-0000-4000-8000-0000000083b1');
select is((select count(distinct empresa_id) from marts.extrato_pendente), 1::bigint,
  'leitura vê só a empresa das obras dela');

reset role;
select pg_temp.entrar('0a000000-0000-4000-8000-0000000083c1');
select is((select count(*) from marts.extrato_pendente), 0::bigint, 'gerente de obra não vê o extrato');
select throws_ok($$insert into staging.movimento_extrato select * from staging.movimento_extrato$$, '42501', null,
  'ninguém grava pela API');

reset role;
select set_config('request.jwt.claims', '', true);
select ok(not has_table_privilege('anon', 'marts.extrato_pendente', 'select')
  and not has_table_privilege('anon', 'marts.extrato_conciliacao_empresa', 'select')
  and not has_table_privilege('anon', 'staging.movimento_extrato', 'select'), 'anon não lê nada');
select ok(not has_table_privilege('authenticated', 'staging.movimento_extrato', 'insert')
  and not has_table_privilege('authenticated', 'staging.movimento_extrato', 'update')
  and not has_table_privilege('authenticated', 'staging.movimento_extrato', 'delete'), 'usuário só lê a tabela');
select ok(not has_function_privilege('authenticated', 'staging.recarregar_caixa_diario(uuid)', 'execute'),
  'usuário não chama a recarga');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'staging.movimento_extrato'::regclass),
  'RLS ligado e forçado');
select is((select count(*) from pg_class where relname in ('extrato_pendente', 'extrato_conciliacao_empresa')
  and relkind = 'v' and 'security_invoker=true' = any (reloptions)), 2::bigint, 'as views rodam com o RLS de quem consulta');
select is((select count(*) from pg_policies where schemaname = 'staging' and tablename = 'movimento_extrato'
  and permissive = 'PERMISSIVE'), 1::bigint, 'uma política permissiva só');
select ok(exists (select from pg_indexes where schemaname = 'staging' and tablename = 'movimento_extrato'
  and indexdef like '%(tenant_id, empresa_id, dia)%' and indexdef like '%WHERE (NOT conciliado)%'),
  'a lista sem conciliação cai em índice');
delete from app.tenant where id = '0e000000-0000-4000-8000-0000000083a1';
select is((select count(*) from staging.movimento_extrato where tenant_id = '0e000000-0000-4000-8000-0000000083a1'),
  0::bigint, 'excluir o cliente leva o extrato junto');

select * from finish();
rollback;
