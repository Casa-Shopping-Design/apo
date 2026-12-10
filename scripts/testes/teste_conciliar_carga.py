"""Conciliação da carga (conciliar_carga.py): resumo para o log público, código de saída e a chamada da função
do banco. Os casos de número ficam no pgTAP (supabase/tests/conciliacao_carga.sql), que roda a recarga de
verdade."""

import contextlib
import io
import json
import sys
import unittest
import unittest.mock
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import conciliar_carga  # noqa: E402

TENANT = "0e000000-0000-4000-8000-0000000079a1"

LINHAS_BANCO = [
    ("completude", "carga_incompleta", "incompleta"),
    ("origem_staging", "unidades", "divergente"),
    ("origem_staging", "titulos_pagar", "ok"),
    ("staging_painel", "a_pagar_aberto", "ok"),
]


class CursorFalso:
    def __init__(self, linhas):
        self.linhas = linhas
        self.chamadas = []

    def __enter__(self):
        return self

    def __exit__(self, *erro):
        return False

    def execute(self, sql, parametros):
        self.chamadas.append((sql, parametros))

    def fetchall(self):
        return self.linhas


class ConexaoFalsa:
    def __init__(self, linhas):
        self.cursor_falso = CursorFalso(linhas)

    def __enter__(self):
        return self

    def __exit__(self, *erro):
        return False

    def cursor(self):
        return self.cursor_falso


class TesteConciliarCarga(unittest.TestCase):
    def test_chama_a_funcao_com_tenant_e_pedido(self):
        conexao = ConexaoFalsa(LINHAS_BANCO)
        linhas = conciliar_carga.conciliar(conexao, TENANT, 8)
        sql, parametros = conexao.cursor_falso.chamadas[0]
        self.assertIn("app.conciliar_carga(%s, %s)", sql)
        self.assertEqual(parametros, (TENANT, 8))
        self.assertEqual(linhas[1], {"camada": "origem_staging", "verificacao": "unidades", "situacao": "divergente"})

    def test_resumo_conta_por_situacao_e_lista_so_as_divergentes(self):
        linhas = conciliar_carga.conciliar(ConexaoFalsa(LINHAS_BANCO), TENANT)
        self.assertEqual(
            conciliar_carga.resumir(linhas),
            {"ok": 2, "divergente": 1, "incompleta": 1, "divergentes": ["origem_staging:unidades"]},
        )

    def _rodar_main(self, argumentos, linhas):
        saida = io.StringIO()
        with unittest.mock.patch.dict("os.environ", {"DATABASE_URL": "postgresql://local/teste"}), \
             unittest.mock.patch("psycopg.connect", return_value=ConexaoFalsa(linhas)), \
             unittest.mock.patch("dotenv.load_dotenv"), \
             contextlib.redirect_stdout(saida):
            codigo = conciliar_carga.main(argumentos)
        return codigo, json.loads(saida.getvalue())

    def test_log_publico_sem_tenant_nem_valor(self):
        codigo, impresso = self._rodar_main(["--tenant", TENANT, "--pedido", "8"], LINHAS_BANCO)
        self.assertEqual(codigo, 0)
        self.assertEqual(impresso["pedido"], 8)
        self.assertNotIn(TENANT, json.dumps(impresso))

    def test_divergencia_so_falha_com_a_opcao(self):
        codigo, _ = self._rodar_main(["--tenant", TENANT, "--falhar-se-divergir"], LINHAS_BANCO)
        self.assertEqual(codigo, conciliar_carga.CODIGO_DIVERGENTE)
        sem_divergencia = [linha for linha in LINHAS_BANCO if linha[2] != "divergente"]
        codigo, _ = self._rodar_main(["--tenant", TENANT, "--falhar-se-divergir"], sem_divergencia)
        self.assertEqual(codigo, 0)

    def test_tenant_invalido_e_recusado(self):
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            conciliar_carga.ler_argumentos(["--tenant", "verg"])


if __name__ == "__main__":
    unittest.main()
