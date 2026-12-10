-- Migration 0079 com casos conhecidos: o raw de uma base pequena passa pela recarga do staging e a conciliação
-- confere em sete verificações da API para o banco e quatro do banco para a folha. A unidade de empreendimento
-- sem obra aparece como divergência da API para o banco; o recebimento apagado do staging aparece nas duas
-- camadas; tenant com Bulk fica sem a camada da API. Só diretor e financeiro do tenant leem, com segundo fator.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

insert into app.tenant (id, razao_social) values
  ('0e000000-0000-4000-8000-0000000079a1', 'Construtora Concilia'),
  ('0e000000-0000-4000-8000-0000000079a2', 'Construtora Vizinha'),
  ('0e000000-0000-4000-8000-0000000079a3', 'Construtora com Bulk');

insert into app.centro_custo (id, tenant_id, id_origem, nome) values
  ('0c000000-0000-4000-8000-0000000079a1', '0e000000-0000-4000-8000-0000000079a1', 791, 'Obra Lago');

insert into auth.users (id, email) values
  ('0a000000-0000-4000-8000-0000000079d1', 'diretor.concilia@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000079f1', 'financeiro.concilia@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000079c1', 'gerente.concilia@teste.invalid'),
  ('0a000000-0000-4000-8000-0000000079d2', 'diretor.vizinha@teste.invalid');

insert into app.usuario_tenant (user_id, tenant_id, perfil) values
  ('0a000000-0000-4000-8000-0000000079d1', '0e000000-0000-4000-8000-0000000079a1', 'diretor'),
  ('0a000000-0000-4000-8000-0000000079f1', '0e000000-0000-4000-8000-0000000079a1', 'financeiro'),
  ('0a000000-0000-4000-8000-0000000079c1', '0e000000-0000-4000-8000-0000000079a1', 'gerente_obra'),
  ('0a000000-0000-4000-8000-0000000079d2', '0e000000-0000-4000-8000-0000000079a2', 'diretor');

insert into app.usuario_centro_custo (user_id, tenant_id, centro_custo_id) values
  ('0a000000-0000-4000-8000-0000000079c1', '0e000000-0000-4000-8000-0000000079a1', '0c000000-0000-4000-8000-0000000079a1');

-- Duas unidades, uma de empreendimento sem obra no APO. Um contrato com duas parcelas a receber (300 e 200) e
-- 100 recebidos na primeira. Um título de 120 rateado inteiro na obra, com 50 pagos.
insert into raw.registro (tenant_id, endpoint, payload, hash_registro)
select '0e000000-0000-4000-8000-0000000079a1', endpoint, payload::jsonb, md5(endpoint || payload)
from (values
  ('units', '{"id": 1, "enterpriseId": 791, "name": "Apto 101"}'),
  ('units', '{"id": 2, "enterpriseId": 999, "name": "Apto 201"}'),
  ('sales-contracts', '{"id": 10, "enterpriseId": 791, "receivableBillId": 500, "situation": "Emitido", "value": 1000, "contractDate": "2026-01-15"}'),
  ('receivable-bills/installments', '{"receivableBillId": 500, "installmentId": 1, "dueDate": "2999-01-10", "balanceDue": 300}'),
  ('receivable-bills/installments', '{"receivableBillId": 500, "installmentId": 2, "dueDate": "2999-02-10", "balanceDue": 200}'),
  ('accounts-statements', '{"id": 9001, "billId": 500, "installmentNumber": 1, "date": "2026-10-01", "value": 100, "type": "Income"}'),
  ('accounts-statements', '{"id": 9002, "billId": 700, "installmentNumber": 1, "date": "2026-10-02", "value": -50, "type": "Expense"}'),
  ('bills', '{"id": 700, "totalInvoiceAmount": 120, "issueDate": "2026-09-01"}'),
  ('bills/installments', '{"billId": 700, "installmentNumber": 1, "dueDate": "2999-03-10", "amount": 120, "situation": "Parcialmente paga"}'),
  ('bills/buildings-cost', '{"billId": 700, "buildingId": 791, "percentage": 100}')
) as bruto(endpoint, payload);

insert into raw.registro (tenant_id, endpoint, payload, hash_registro) values
  ('0e000000-0000-4000-8000-0000000079a3', 'outcome', '{"id": 1}', 'bulk-1');

insert into app.carga_pendencia (tenant_id, endpoint, lidos, total) values
  ('0e000000-0000-4000-8000-0000000079a1', 'bills', 937, 4921);

select staging.recarregar('0e000000-0000-4000-8000-0000000079a1');
select staging.recarregar_financeiro_rest('0e000000-0000-4000-8000-0000000079a1');

-- Catálogo
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'app.conciliacao_carga'::regclass),
  'conciliacao_carga tem RLS ligado e forçado');
select is((select count(*) from pg_policies where schemaname = 'app' and tablename = 'conciliacao_carga' and permissive = 'PERMISSIVE'),
  1::bigint, 'uma só política permissiva, de leitura');
select ok(
  not has_table_privilege('authenticated', 'app.conciliacao_carga', 'insert')
    and not has_table_privilege('anon', 'app.conciliacao_carga', 'select'),
  'ninguém da API grava a conciliação e anônimo não lê');
select ok(
  not has_function_privilege('authenticated', 'app.conciliar_carga(uuid, bigint)', 'execute')
    and not has_function_privilege('anon', 'app.conciliar_carga(uuid, bigint)', 'execute')
    and not has_function_privilege('authenticated', 'staging.totais_origem(uuid)', 'execute'),
  'só o dono do banco concilia');
select ok(
  (select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
   where oid in ('app.conciliar_carga(uuid, bigint)'::regprocedure, 'staging.totais_origem(uuid)'::regprocedure)),
  'as duas funções donas fixam search_path vazio');
select is((select reloptions[1] from pg_class where oid = 'marts.conciliacao_ultima'::regclass),
  'security_invoker=true', 'a view da última conciliação lê com o RLS de quem consulta');

-- Conciliação do tenant pequeno
create temporary table primeira as
select * from app.conciliar_carga('0e000000-0000-4000-8000-0000000079a1', null);

select results_eq(
  $$select verificacao, esperado, obtido, situacao from primeira where camada = 'origem_staging' order by verificacao$$,
  $$values ('a_receber'::text, 500::numeric, 500::numeric, 'ok'::text),
           ('contratos', 1, 1, 'ok'),
           ('pago', 50, 50, 'ok'),
           ('recebido', 100, 100, 'ok'),
           ('titulos_pagar', 1, 1, 'ok'),
           ('titulos_pagar_valor', 120, 120, 'ok'),
           ('unidades', 2, 1, 'divergente')$$,
  'da API para o banco: a unidade sem obra é a única divergência'
);
select results_eq(
  $$select verificacao, esperado, obtido, situacao from primeira where camada = 'staging_painel' order by verificacao$$,
  $$values ('a_pagar_aberto'::text, 70::numeric, 70::numeric, 'ok'::text),
           ('a_receber_aberto', 500, 500, 'ok'),
           ('recebido', 100, 100, 'ok'),
           ('unidades', 1, 1, 'ok')$$,
  'do banco para a folha: tudo confere'
);
select results_eq(
  $$select detalhe, esperado, obtido, situacao from primeira where camada = 'completude'$$,
  $$values ('bills'::text, 4921::numeric, 937::numeric, 'incompleta'::text)$$,
  'a carga parada na cota aparece como incompleta, com lidos e total'
);
select is((select diferenca from primeira where camada = 'origem_staging' and verificacao = 'unidades'), -1::numeric,
  'a diferença é o banco menos a API');
select is((select count(distinct verificado_em) from primeira), 1::bigint, 'uma conciliação, um momento');

-- Recebimento apagado do staging: a recarga teria perdido 100 reais.
delete from staging.recebimento where tenant_id = '0e000000-0000-4000-8000-0000000079a1';
create temporary table segunda as
select * from app.conciliar_carga('0e000000-0000-4000-8000-0000000079a1', null);

select results_eq(
  $$select camada, esperado, obtido, situacao from segunda where verificacao = 'recebido' order by camada$$,
  $$values ('origem_staging'::text, 100::numeric, 0::numeric, 'divergente'::text),
           ('staging_painel', 0, 0, 'ok')$$,
  'recebimento perdido diverge da API para o banco, e a folha segue o banco'
);
select ok((select min(verificado_em) from segunda) > (select max(verificado_em) from primeira),
  'a segunda conciliação na mesma transação tem momento próprio');

-- Tenant com Bulk: só completude e folha.
select is(
  (select count(*) from app.conciliar_carga('0e000000-0000-4000-8000-0000000079a3', null) where camada = 'origem_staging'),
  0::bigint, 'tenant com Bulk fica sem a camada da API');
select throws_ok($$select app.conciliar_carga('0e000000-0000-4000-8000-0000000079ff', null)$$, 'P0001', null,
  'tenant inexistente é recusado');

-- Diretor do tenant, com segundo fator
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000079d1", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select is((select count(*) from marts.conciliacao_ultima where verificacao = 'recebido' and situacao = 'divergente'), 1::bigint,
  'a folha mostra só a última conciliação');
select is((select count(distinct tenant_id) from app.conciliacao_carga), 1::bigint, 'diretor lê só o próprio tenant');
select throws_ok($$select app.conciliar_carga('0e000000-0000-4000-8000-0000000079a1', null)$$, '42501', null,
  'diretor não dispara a conciliação');

-- Sem segundo fator
reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000079d1", "role": "authenticated", "aal": "aal1"}', true);
set local role authenticated;
select is((select count(*) from marts.conciliacao_ultima), 0::bigint, 'sem segundo fator não lê');

-- Financeiro
reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000079f1", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select ok((select count(*) from marts.conciliacao_ultima) > 0, 'financeiro lê a conciliação');

-- Gerente de obra
reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000079c1", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select is((select count(*) from marts.conciliacao_ultima), 0::bigint, 'gerente não lê');

-- Diretor do vizinho
reset role;
select set_config('request.jwt.claims', '{"sub": "0a000000-0000-4000-8000-0000000079d2", "role": "authenticated", "aal": "aal2"}', true);
set local role authenticated;
select is((select count(*) from app.conciliacao_carga), 0::bigint, 'vizinho não lê a conciliação do outro');

-- Exclusão do tenant
reset role;
select set_config('request.jwt.claims', '', true);
update app.tenant set status = 'inativo' where id = '0e000000-0000-4000-8000-0000000079a1';
select lives_ok($$select app.excluir_tenant('0e000000-0000-4000-8000-0000000079a1')$$, 'exclusão do tenant com conciliação');
select is((select count(*) from app.conciliacao_carga where tenant_id = '0e000000-0000-4000-8000-0000000079a1'), 0::bigint,
  'a conciliação some com o tenant');

select * from finish();
rollback;
