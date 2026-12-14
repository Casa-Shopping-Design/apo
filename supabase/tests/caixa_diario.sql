-- Caixa diário (migration 0082). Valores inventados.
--   Empresa 2: extrato de 20/07 a 03/10/2026. Agosto confere com o balancete, setembro difere em 7,00 e outubro não
--     tem lançamento contábil. O saldo parte de agosto.
--   Empresa 4: recebe uma transferência da 2 em setembro, sem balancete.
--   Empresa 5: só com movimento de estoque, que não é caixa.
begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

insert into app.tenant (id, razao_social) values
  ('0e000000-0000-4000-8000-0000000082a1', 'Construtora Caixa'),
  ('0e000000-0000-4000-8000-0000000082a2', 'Construtora Caixa vizinha');
insert into app.centro_custo (id, tenant_id, id_origem, nome, empresa_id) values
  ('0c000000-0000-4000-8000-0000000082a1', '0e000000-0000-4000-8000-0000000082a1', 2, 'Obra Lago', 2),
  ('0c000000-0000-4000-8000-0000000082a4', '0e000000-0000-4000-8000-0000000082a1', 4, 'Obra Serra', 4);
insert into auth.users (id, email) values
  ('0a000000-0000-4000-8000-0000000082d1', 'diretor.caixa@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000082b1', 'leitura.caixa@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000082c1', 'gerente.caixa@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000082d2', 'diretor.caixa.vizinho@teste.invalid');
insert into app.usuario_tenant (user_id, tenant_id, perfil) values
  ('0a000000-0000-4000-8000-0000000082d1', '0e000000-0000-4000-8000-0000000082a1', 'diretor'),
  ('0a000000-0000-4000-8000-0000000082b1', '0e000000-0000-4000-8000-0000000082a1', 'leitura'),
  ('0a000000-0000-4000-8000-0000000082c1', '0e000000-0000-4000-8000-0000000082a1', 'gerente_obra'),
  ('0a000000-0000-4000-8000-0000000082d2', '0e000000-0000-4000-8000-0000000082a2', 'diretor');
insert into app.usuario_centro_custo (user_id, tenant_id, centro_custo_id) values
  ('0a000000-0000-4000-8000-0000000082b1', '0e000000-0000-4000-8000-0000000082a1', '0c000000-0000-4000-8000-0000000082a1'),
  ('0a000000-0000-4000-8000-0000000082c1', '0e000000-0000-4000-8000-0000000082a1', '0c000000-0000-4000-8000-0000000082a1');

insert into raw.registro (tenant_id, endpoint, payload, hash_registro)
select t.id::uuid, 'companies', jsonb_build_object('id', n, 'name', 'Empresa ' || n), 'empresa-' || n
from (values ('0e000000-0000-4000-8000-0000000082a1', 2), ('0e000000-0000-4000-8000-0000000082a1', 4),
             ('0e000000-0000-4000-8000-0000000082a1', 5), ('0e000000-0000-4000-8000-0000000082a2', 2)) as t (id, n);

create temporary table movimento (id integer, empresa integer, dia text, tipo text, origem text, descricao text,
                                  valor numeric, conciliado text) on commit drop;
insert into movimento values
  (1, 2, '2026-07-20', 'Income', 'CR', 'Recebimento', 100, '2026-07-20'),
  (2, 2, '2026-08-03', 'Income', 'CR', 'Recebimento', 500, '2026-08-03'),
  (3, 2, '2026-08-03', 'Expense', 'CP', 'Pagamento', 120, '2026-08-04'),
  -- estorno: despesa negativa diminui a saída do dia
  (4, 2, '2026-08-05', 'Expense', 'CP', 'Estorno de baixa', -20, null),
  -- transferência entre contas da empresa 2: some no líquido e não conta como entrada nem saída
  (5, 2, '2026-08-05', 'Income', 'BC', 'Transferência', 300, '2026-08-05'),
  (6, 2, '2026-08-05', 'Expense', 'BC', 'Transferência', 300, '2026-08-05'),
  (7, 2, '2026-09-10', 'Expense', 'BC', 'Transferência entre empresas', 50, '2026-09-10'),
  (8, 4, '2026-09-10', 'Income', 'BC', 'Transferência entre empresas', 50, '2026-09-10'),
  (9, 2, '2026-09-15', 'Income', 'BC', 'Inicialização de Saldo', 7, null),
  (10, 2, '2026-10-03', 'Expense', 'CX', 'Pagamento', 30, null),
  (11, 5, '2026-09-01', 'Expense', 'GE', 'Realocação Estoque - entrada', 90, null),
  -- lido antes da leitura por empresa
  (12, null, '2026-08-03', 'Income', 'CR', 'Recebimento', 999, null);
insert into raw.registro (tenant_id, endpoint, payload, hash_registro, chave_origem)
select '0e000000-0000-4000-8000-0000000082a1', 'accounts-statements',
  jsonb_strip_nulls(jsonb_build_object('id', id, 'companyId', empresa, 'date', dia, 'type', tipo,
    'statementOrigin', origem, 'statementType', descricao, 'value', valor, 'reconciliationDate', conciliado)),
  'movimento-' || id, id::text
from movimento;
insert into raw.registro (tenant_id, endpoint, payload, hash_registro, chave_origem) values
  ('0e000000-0000-4000-8000-0000000082a2', 'accounts-statements',
   '{"id": 1, "companyId": 2, "date": "2026-08-03", "type": "Income", "statementOrigin": "CR", "value": 8000}',
   'movimento-vizinho', '1');

select staging.recarregar_contabil('0e000000-0000-4000-8000-0000000082a1');
select staging.recarregar_contabil('0e000000-0000-4000-8000-0000000082a2');
insert into staging.saldo_contabil_empresa_mensal
  (tenant_id, empresa_id, conta, competencia, saldo_anterior, debito, credito, saldo_final,
   saldo_anterior_sem_zeramento, debito_sem_zeramento, credito_sem_zeramento, saldo_final_sem_zeramento)
select e.tenant_id, e.id, s.conta, s.competencia::date, s.anterior, s.debito, s.credito, s.final,
  s.anterior, s.debito, s.credito, s.final
from app.empresa e
cross join (values
  ('1.1.1.02.0001', '2026-08-01', 1000, 800, 400, 1400), ('1.1.2.01.0001', '2026-08-01', 0, 5, 0, 5),
  ('1.1.1.02.0001', '2026-09-01', 1400, 0, 50, 1350), ('1.1.1.02.0001', '2026-10-01', 1350, 0, 0, 1350)
) as s (conta, competencia, anterior, debito, credito, final)
where e.tenant_id = '0e000000-0000-4000-8000-0000000082a1' and e.id_origem = 2;

select lives_ok($$select staging.recarregar_caixa_diario('0e000000-0000-4000-8000-0000000082a1')$$, 'a recarga roda');
select staging.recarregar_caixa_diario('0e000000-0000-4000-8000-0000000082a2');
create temporary table antes on commit drop as select * from staging.caixa_diario;
select staging.recarregar_caixa_diario('0e000000-0000-4000-8000-0000000082a1');
select set_eq('select * from staging.caixa_diario', 'select * from antes', 'rodar de novo não muda nem duplica nada');

select set_config('teste.e2', (select id::text from app.empresa
  where tenant_id = '0e000000-0000-4000-8000-0000000082a1' and id_origem = 2), true);
select set_config('teste.e4', (select id::text from app.empresa
  where tenant_id = '0e000000-0000-4000-8000-0000000082a1' and id_origem = 4), true);

create function pg_temp.entrar(p_usuario text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_usuario, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

reset role;
select pg_temp.entrar('0a000000-0000-4000-8000-0000000082d1');

select results_eq(
  $$select dia, entradas, saidas, transferencias, ajustes, variacao, movimentos, conciliados from marts.caixa_diario
    where empresa_id = current_setting('teste.e2')::uuid order by dia$$,
  $$values ('2026-07-20'::date, 100::numeric, 0::numeric, 0::numeric, 0::numeric, 100::numeric, 1, 1),
           ('2026-08-03', 500, 120, 0, 0, 380, 2, 2), ('2026-08-05', 0, -20, 0, 0, 20, 3, 2),
           ('2026-09-10', 0, 0, -50, 0, -50, 1, 1), ('2026-09-15', 0, 0, 0, 7, 7, 1, 0),
           ('2026-10-03', 0, 30, 0, 0, -30, 1, 0)$$,
  'estorno, transferência e inicialização caem cada um no seu lugar');
select is((select count(*) from marts.caixa_diario where dia = '2026-09-01'), 0::bigint, 'estoque não é caixa');
select is((select sum(entradas) from marts.caixa_diario where dia = '2026-08-03'), 500::numeric,
  'movimento sem empresa e movimento do vizinho ficam de fora');

select results_eq(
  $$select competencia, variacao_extrato, variacao_contabil, diferenca from marts.caixa_conferencia(current_setting('teste.e2')::uuid)$$,
  $$values ('2026-08-01'::date, 400::numeric, 400::numeric, 0::numeric), ('2026-09-01', -43, -50, 7),
           ('2026-10-01', -30, null, null)$$,
  'julho fica fora por ser o mês da abertura da janela, e outubro ainda não foi contabilizado');
select results_eq(
  $$select competencia, variacao_extrato, variacao_contabil, diferenca, empresas_sem_contabilidade from marts.caixa_conferencia(null)$$,
  $$values ('2026-08-01'::date, 400::numeric, 400::numeric, 0::numeric, 0), ('2026-09-01', -43, -50, 7, 1),
           ('2026-10-01', -30, null, null, 1)$$,
  'na soma, a empresa sem balancete sai dos dois lados e é contada');

select results_eq(
  $$select saldo_em, saldo, saldo_confere, primeiro_dia, ultimo_dia from marts.caixa_empresa where empresa_id = current_setting('teste.e2')::uuid$$,
  $$values ('2026-08-31'::date, 1400::numeric, true, '2026-07-20'::date, '2026-10-03'::date)$$,
  'o saldo parte do último mês que confere, e não do último contabilizado');
select is((select saldo from marts.caixa_empresa where empresa_id = current_setting('teste.e4')::uuid), null,
  'empresa sem balancete não tem saldo');

select is((select count(*) from marts.caixa_periodo(current_setting('teste.e2')::uuid, '2026-01-01', '2026-12-31')), 76::bigint,
  'um dia corrido por linha, só entre o primeiro e o último dia do extrato');
select results_eq(
  $$select dia, variacao, acumulado, saldo from marts.caixa_periodo(current_setting('teste.e2')::uuid, '2026-01-01', '2026-12-31')
    where movimentos > 0$$,
  $$values ('2026-07-20'::date, 100::numeric, 100::numeric, 1000::numeric), ('2026-08-03', 380, 480, 1380),
           ('2026-08-05', 20, 500, 1400), ('2026-09-10', -50, 450, 1350), ('2026-09-15', 7, 457, 1357),
           ('2026-10-03', -30, 427, 1327)$$,
  'o saldo anda para os dois lados a partir de 31/08');
select is((select saldo from marts.caixa_periodo(current_setting('teste.e2')::uuid, '2026-01-01', '2026-12-31') where dia = '2026-08-31'),
  1400::numeric, 'no dia de partida o saldo é o do balancete');
select results_eq(
  $$select dia, acumulado, saldo from marts.caixa_periodo(current_setting('teste.e2')::uuid, '2026-09-10', '2026-09-15') where movimentos > 0$$,
  $$values ('2026-09-10'::date, -50::numeric, 1350::numeric), ('2026-09-15', -43, 1357)$$,
  'o acumulado recomeça no período pedido e o saldo não');
select results_eq(
  $$select transferencias, variacao, saldo from marts.caixa_periodo(null, '2026-09-10', '2026-09-10')$$,
  $$values (0::numeric, 0::numeric, 1350::numeric)$$,
  'na soma a transferência entre empresas se anula, e o saldo é só de quem tem balancete');
select results_eq(
  $$select variacao, saldo from marts.caixa_periodo(current_setting('teste.e4')::uuid, '2026-09-10', '2026-09-10')$$,
  $$values (50::numeric, null::numeric)$$, 'sem balancete há variação e não há saldo');
select is((select count(*) from marts.caixa_periodo(null, '2026-12-01', '2026-12-31')), 0::bigint,
  'período depois do último dia lido vem vazio');
select is((select count(*) from marts.caixa_periodo(null, '2026-09-15', '2026-09-10')), 0::bigint, 'período invertido vem vazio');

reset role;
select pg_temp.entrar('0a000000-0000-4000-8000-0000000082d2');
select is((select sum(entradas) from marts.caixa_diario), 8000::numeric, 'o vizinho só vê o caixa dele');
select is((select count(*) from marts.caixa_periodo(current_setting('teste.e2')::uuid, '2026-01-01', '2026-12-31')), 0::bigint,
  'pedir a empresa de outro cliente devolve vazio');

reset role;
select pg_temp.entrar('0a000000-0000-4000-8000-0000000082b1');
select is((select count(distinct empresa_id) from marts.caixa_diario), 1::bigint, 'leitura vê só a empresa das obras dela');
select is((select variacao from marts.caixa_periodo(null, '2026-09-10', '2026-09-10')), -50::numeric,
  'na soma da leitura entra só a empresa que ela vê');

reset role;
select pg_temp.entrar('0a000000-0000-4000-8000-0000000082c1');
select is((select count(*) from marts.caixa_diario), 0::bigint, 'gerente de obra não vê o caixa');

select throws_ok($$insert into staging.caixa_diario select * from staging.caixa_diario$$, '42501', null, 'ninguém grava pela API');
select throws_ok($$select staging.recarregar_caixa_diario('0e000000-0000-4000-8000-0000000082a1')$$, '42501', null,
  'usuário não chama a recarga');

reset role;
select set_config('request.jwt.claims', '', true);
select ok(not has_table_privilege('anon', 'marts.caixa_diario', 'select') and not has_table_privilege('anon', 'marts.caixa_empresa', 'select')
  and not has_table_privilege('anon', 'marts.caixa_conferencia_empresa', 'select'), 'anon não lê as views');
select ok(not has_function_privilege('anon', 'marts.caixa_periodo(uuid, date, date)', 'execute')
  and not has_function_privilege('anon', 'marts.caixa_conferencia(uuid)', 'execute'), 'anon não chama as funções');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'staging.caixa_diario'::regclass),
  'RLS ligado e forçado');
select is((select count(*) from pg_class where relname in ('caixa_diario', 'caixa_empresa', 'caixa_conferencia_empresa')
  and relkind = 'v' and 'security_invoker=true' = any (reloptions)), 3::bigint, 'as views rodam com o RLS de quem consulta');
select is((select count(*) from pg_policies where schemaname = 'staging' and tablename = 'caixa_diario' and permissive = 'PERMISSIVE'),
  1::bigint, 'uma política permissiva só');
delete from app.tenant where id = '0e000000-0000-4000-8000-0000000082a1';
select is((select count(*) from staging.caixa_diario where tenant_id = '0e000000-0000-4000-8000-0000000082a1'), 0::bigint,
  'excluir o cliente leva o caixa junto');

select * from finish();
rollback;
