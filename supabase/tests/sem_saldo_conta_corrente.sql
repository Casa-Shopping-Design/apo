-- Saldo de conta corrente fora do banco (migration 0068, decisão 0026). Num banco que já tinha a carga antiga,
-- a 0068 apagou os registros; num banco novo a contagem também é zero.
begin;
create extension if not exists pgtap with schema extensions;
select plan(2);

select is(
  (select count(*) from raw.registro where endpoint = 'accounts-balances'),
  0::bigint,
  'nenhum saldo de conta corrente em raw'
);
select is(
  (select count(*) from app.marca_carga where endpoint = 'accounts-balances'),
  0::bigint,
  'nenhuma marca de carga para saldo de conta corrente'
);

select * from finish();
rollback;
