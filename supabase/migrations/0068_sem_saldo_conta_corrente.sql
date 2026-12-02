-- O accountNumber de accounts-balances é número de conta corrente, com dígito verificador (decisão 0026). A carga
-- deixou de ler o endpoint e nenhuma view usava o que estava gravado, então raw perde os registros e a marca
-- incremental. O histórico de execuções fica, porque não guarda conta nem saldo.
-- Roda uma vez, numa varredura de raw.registro.
delete from raw.registro where endpoint = 'accounts-balances';
delete from app.marca_carga where endpoint = 'accounts-balances';
