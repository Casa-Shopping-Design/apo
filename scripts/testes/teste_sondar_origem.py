import contextlib
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import sondar_origem  # noqa: E402
from api_falsa import ApiFalsa  # noqa: E402

EMPRESAS = {"companies": [{"id": 7, "name": "Empresa A"}], "units": [{"id": 1, "enterpriseId": 3}]}


def sondar(ambiente, argumentos, saida=None, brutos=None):
    """Roda a sondagem com o .env do teste e uma pasta temporária; devolve o relatório gravado.

    saida recebe o que a sondagem mostrou na tela e brutos, o texto de todo arquivo gravado na pasta.
    """
    with tempfile.TemporaryDirectory() as pasta, \
            mock.patch.dict(os.environ, ambiente, clear=True), \
            mock.patch.object(sondar_origem, "PASTA_BRUTOS", Path(pasta)), \
            mock.patch.object(sondar_origem, "RAIZ", Path(pasta)), \
            mock.patch.object(sondar_origem, "PAUSA", 0), \
            mock.patch.object(sondar_origem.time, "sleep", lambda _: None), \
            mock.patch.object(sys, "argv", ["sondar_origem.py", *argumentos]), \
            contextlib.redirect_stdout(saida if saida is not None else io.StringIO()):
        sondar_origem.main()
        if brutos is not None:
            brutos.extend(arquivo.read_text(encoding="utf-8") for arquivo in Path(pasta).rglob("*.json"))
        return json.loads((Path(pasta) / "_relatorio_sondagem.json").read_text(encoding="utf-8"))


class TesteSondagem(unittest.TestCase):
    def test_basic_usa_os_caminhos_da_v1(self):
        with ApiFalsa(rest=EMPRESAS) as api:
            relatorio = sondar({"ORIGEM_URL_BASE": api.url_base, "ORIGEM_AUTENTICACAO": "basic",
                                "ORIGEM_USUARIO": "usuario-teste", "ORIGEM_SENHA": "senha-teste"},
                               ["--so", "companies"])
            pedidos_token = api.chamadas(caminho="auth/token")
        self.assertEqual([(r["recurso"], r["formato"], r["status"]) for r in relatorio], [("companies", "v1", 200)])
        self.assertTrue(relatorio[0]["url"].endswith("/public/api/v1/companies"))
        self.assertEqual(pedidos_token, [])

    def test_basic_manda_bulk_para_o_prefixo_da_v1(self):
        with ApiFalsa(bulk={"income": [{"id": 1}]}) as api:
            relatorio = sondar({"ORIGEM_URL_BASE": api.url_base, "ORIGEM_AUTENTICACAO": "basic",
                                "ORIGEM_USUARIO": "usuario-teste", "ORIGEM_SENHA": "senha-teste"},
                               ["--so", "bulk-income"])
        self.assertTrue(relatorio[0]["url"].endswith("/public/api/bulk-data/v1/income"))
        self.assertEqual(relatorio[0]["status"], 200)

    def test_oauth_continua_na_v2(self):
        with ApiFalsa(rest=EMPRESAS) as api:
            relatorio = sondar({"ORIGEM_URL_BASE": api.url_base, "ORIGEM_AUTENTICACAO": "oauth",
                                "ORIGEM_TENANT": "casa", "ORIGEM_CLIENT_ID": "cliente-teste",
                                "ORIGEM_CLIENT_SECRET": "segredo-teste"}, ["--so", "companies"])
        self.assertEqual([(r["recurso"], r["formato"], r["status"]) for r in relatorio], [("companies", "v2", 200)])
        self.assertTrue(relatorio[0]["url"].endswith("/group/v2/companies"))

    def test_basic_sem_senha_para_antes_de_chamar(self):
        with self.assertRaises(SystemExit) as saida:
            sondar({"ORIGEM_URL_BASE": "https://api.teste.invalid/casa", "ORIGEM_AUTENTICACAO": "basic",
                    "ORIGEM_USUARIO": "u"}, [])
        self.assertIn("ORIGEM_SENHA", str(saida.exception))

    def test_senha_nao_vai_para_o_relatorio(self):
        with ApiFalsa(rest=EMPRESAS) as api:
            relatorio = sondar({"ORIGEM_URL_BASE": api.url_base, "ORIGEM_AUTENTICACAO": "basic",
                                "ORIGEM_USUARIO": "usuario-teste", "ORIGEM_SENHA": "senha-teste"},
                               ["--so", "companies"])
        self.assertNotIn("senha-teste", json.dumps(relatorio))

    def test_plano_extrato_chama_uma_vez_por_empresa_e_nao_toca_no_balancete(self):
        empresas = {"companies": [{"id": 7}, {"id": 9}], "accounts-statements": [{"id": 1}]}
        with ApiFalsa(rest=empresas) as api:
            relatorio = sondar({"ORIGEM_URL_BASE": api.url_base, "ORIGEM_AUTENTICACAO": "basic",
                                "ORIGEM_USUARIO": "usuario-teste", "ORIGEM_SENHA": "senha-teste"},
                               ["--plano", "extrato"])
        self.assertEqual([(r["recurso"], r["params"].get("companyId")) for r in relatorio],
                         [("companies", None), ("extrato-todas", None),
                          ("extrato-empresa-7", 7), ("extrato-empresa-9", 9)])

    def test_plano_contas_nao_grava_nem_mostra_numero_de_conta(self):
        contas = [{"companyId": 7, "accountNumber": "conta-sigilosa-a", "agencyNumber": "agencia-sigilosa", "bankNumber": "033",
                   "accountType": {"id": "B"}, "accountStatus": "ENABLED"},
                  {"companyId": 9, "accountNumber": "conta-sigilosa-b", "agencyNumber": "agencia-sigilosa", "bankNumber": "001",
                   "accountType": {"id": "C"}, "accountStatus": "DISABLED"}]
        saida, brutos = io.StringIO(), []
        with ApiFalsa(rest={"checking-accounts": contas, "accounts-statements": [{"id": 1}]}) as api:
            relatorio = sondar({"ORIGEM_URL_BASE": api.url_base, "ORIGEM_AUTENTICACAO": "basic",
                                "ORIGEM_USUARIO": "usuario-teste", "ORIGEM_SENHA": "senha-teste"},
                               ["--plano", "contas"], saida, brutos)
        self.assertEqual([r["recurso"] for r in relatorio], ["contas", "extrato-todas", "extrato-conta-1", "extrato-conta-2"])
        self.assertEqual(relatorio[2]["params"]["accountNumber"], "oculto")
        self.assertEqual(relatorio[2]["params"]["companyId"], 7)
        self.assertTrue(brutos)
        for texto in (saida.getvalue(), *brutos):
            self.assertNotIn("sigilosa", texto)
        self.assertIn("por banco: {'001': 1, '033': 1}", saida.getvalue())

    def test_plano_contas_sem_permissao_nao_chama_o_extrato(self):
        saida = io.StringIO()
        with ApiFalsa(rest={"accounts-statements": [{"id": 1}]},
                      rotas={"checking-accounts": lambda *_: (403, {"status": 403})}) as api:
            relatorio = sondar({"ORIGEM_URL_BASE": api.url_base, "ORIGEM_AUTENTICACAO": "basic",
                                "ORIGEM_USUARIO": "usuario-teste", "ORIGEM_SENHA": "senha-teste"},
                               ["--plano", "contas"], saida)
        self.assertEqual([(r["recurso"], r["status"]) for r in relatorio], [("contas", 403)])
        self.assertIn("liberar checking-accounts", saida.getvalue())
        self.assertNotIn("ignora", saida.getvalue())

    def test_plano_contas_respeita_o_teto_de_chamadas(self):
        contas = [{"companyId": 7, "accountNumber": f"conta-{letra}"} for letra in "abcd"]
        saida = io.StringIO()
        with ApiFalsa(rest={"checking-accounts": contas, "accounts-statements": [{"id": 1}]}) as api:
            relatorio = sondar({"ORIGEM_URL_BASE": api.url_base, "ORIGEM_AUTENTICACAO": "basic",
                                "ORIGEM_USUARIO": "usuario-teste", "ORIGEM_SENHA": "senha-teste"},
                               ["--plano", "contas", "--max-contas", "2"], saida)
        self.assertEqual(len([r for r in relatorio if r["recurso"].startswith("extrato-conta")]), 2)
        self.assertIn("a soma nao prova o filtro", saida.getvalue())

    def test_avaliacao_do_filtro_de_empresa(self):
        for total, por_empresa, esperado in ((10, [4, 6, 0], "filtra por empresa"), (10, [10, 10], "ignora"),
                                             (10, [4, 5], "nao bate"), (10, [10], "nao da para concluir"),
                                             (None, [4], "sem resposta"), (10, [4, None], "sem resposta"),
                                             (10, [], "sem resposta")):
            with self.subTest(total=total, por_empresa=por_empresa):
                self.assertIn(esperado, sondar_origem.avaliar_filtro_empresa(total, por_empresa))
        self.assertEqual(sondar_origem.avaliar_filtro_empresa(10, [3, 7], "conta"), "a API filtra por conta")

    def test_timeout_de_leitura_vira_status_zero_sem_derrubar(self):
        with mock.patch.object(sondar_origem.urllib.request, "urlopen", side_effect=TimeoutError) as abrir, \
                mock.patch.object(sondar_origem.time, "sleep", lambda _: None), \
                contextlib.redirect_stdout(io.StringIO()):
            status, texto, _ = sondar_origem.chamar("GET", "https://api.teste.invalid/casa", {})
        self.assertEqual(status, 0)
        self.assertIn("TimeoutError", texto)
        self.assertEqual(abrir.call_count, 3)


if __name__ == "__main__":
    unittest.main()
