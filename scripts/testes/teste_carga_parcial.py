"""Carga que não fecha num dia: o que ficou pendente (0073), a falha de rede que não desfaz a fatia, o dia de São
Paulo, o 429 que não para, a lista que termina antes do count, a janela fixa no ciclo, a lista de títulos lida uma
vez por ciclo, o título sem mudança que não gasta detalhe, o cadastro poupado com ciclo aberto e o fim do pedido
que parou só na cota (0077)."""

import copy
import logging
import os
import sys
import unittest
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import carregar_origem  # noqa: E402
from api_falsa import CORPO_CORTADO, ApiFalsa  # noqa: E402
from carregar_origem import (  # noqa: E402
    ESVAZIAR, LISTA_CICLO, LoteTarefa, Relatorio, RepositorioBanco, Tarefa, hoje_origem, parou_so_pela_cota,
    resumo_parcial,
)
from cliente_origem import CotaEsgotada, ErroOrigem  # noqa: E402
from configuracao_origem import SemConfiguracao, ler_configuracao  # noqa: E402
from retomada_carga import FIM_DE_FATIA, Retomada  # noqa: E402
from teste_carga_so_rest import repositorio_so_rest  # noqa: E402
from teste_carregar_origem import HOJE, OPCOES, Origem, RepositorioFalso, banco_local, cliente_para  # noqa: E402
from teste_retomada_receber_balancete import RECEBER, ROTA_RECEBER, OrigemReceberBalancete, cota_ate  # noqa: E402
from teste_retomada_receber_balancete import rodar as rodar_receber  # noqa: E402
from teste_retomada_titulos import (  # noqa: E402
    PARCELAS, PRIMEIRO_TITULO, TENANT, OrigemTitulos, cota_para, rodar, sub_chamadas, titulos,
)

for nome in ("cliente_origem", "carregar_origem", "pedido_carga", "registro_requisicoes"):
    logging.getLogger(nome).addHandler(logging.NullHandler())
    logging.getLogger(nome).propagate = False

RAIZ = Path(__file__).resolve().parent.parent.parent
AMANHA = HOJE + timedelta(days=1)
ORCAMENTO = "building-cost-estimations/items"
BALANCETE = "trial-balance"


def pendencias(repo, tenant=TENANT):
    return {e: v for (t, e), v in repo.pendencias.items() if t == tenant}


class TesteDiaDeSaoPaulo(unittest.TestCase):
    def test_duas_da_manha_em_utc_ainda_e_o_dia_anterior_em_sao_paulo(self):
        self.assertEqual(hoje_origem(datetime(2026, 12, 8, 2, 0, tzinfo=timezone.utc)), date(2026, 12, 7))
        self.assertEqual(hoje_origem(datetime(2026, 12, 8, 3, 0, tzinfo=timezone.utc)), date(2026, 12, 8))

    def test_a_marca_gravada_e_o_dia_de_sao_paulo(self):
        """Carga das 23:00 de SP (02:00 UTC do dia seguinte): a marca fica no dia de SP, e a noite seguinte pede
        desde a véspera dele."""
        origem, repo = OrigemTitulos(2), repositorio_so_rest()
        dia = hoje_origem(datetime(2026, 9, 29, 2, 0, tzinfo=timezone.utc))
        rodar(origem, repo, hoje=dia)
        self.assertEqual(repo.marcas[(TENANT, "bills")], date(2026, 9, 28))
        _, api = rodar(origem, repo, hoje=date(2026, 9, 29))
        self.assertEqual(api.chamadas("rest", "bills/by-change-date")[0]["consulta"]["startDate"], "2026-09-27")


class TestePendencia(unittest.TestCase):
    def test_cota_dentro_do_receber_grava_ela_e_as_de_tras(self):
        origem, repo = OrigemReceberBalancete(8), repositorio_so_rest()
        relatorio, _ = rodar_receber(origem, repo, cota=cota_ate(origem, repo, HOJE, ROTA_RECEBER, 3))
        self.assertTrue(relatorio.cota_esgotada)
        self.assertEqual(pendencias(repo, "0e000000-0000-4000-8000-0000000000ba"),
                         {RECEBER: (3, 8), ORCAMENTO: (None, None)},
                         "o balancete mensal vem antes do receber e fecha antes da cota")
        self.assertTrue(parou_so_pela_cota(relatorio))
        self.assertEqual(resumo_parcial(relatorio),
                         f"carga parcial pela cota diária; {RECEBER}: faltam 5 de 8; mais 1 tarefa(s) por fazer; "
                         "continua no pedido de amanhã")

        relatorio, _ = rodar_receber(origem, repo, hoje=AMANHA)
        self.assertEqual(relatorio.falhas, [])
        self.assertEqual(pendencias(repo, "0e000000-0000-4000-8000-0000000000ba"), {},
                         "execução que conclui tudo deixa o tenant sem pendência")

    def test_cota_antes_dos_titulos_mantem_o_andamento_do_ciclo(self):
        origem, repo = OrigemTitulos(6), repositorio_so_rest()
        rodar(origem, repo, cota=cota_para(origem, repo, HOJE, 5))
        self.assertEqual(pendencias(repo)["bills"], (2, 6))
        rodar(origem, repo, hoje=AMANHA, cota=1)
        self.assertEqual(pendencias(repo)["bills"], (2, 6), "a lista guardada dá lidos e total sem chamar a API")

    def test_falha_real_conta_como_pendencia_mas_nao_como_parada_so_pela_cota(self):
        relatorio = Relatorio(cota_esgotada=True, falhas=[("bills", "cota diária"), ("units", "403 em units")])
        self.assertFalse(parou_so_pela_cota(relatorio))


class TesteRedeNoMeioDaFatia(unittest.TestCase):
    def test_corpo_cortado_no_quarto_titulo_fecha_a_fatia_com_tres(self):
        origem, repo = OrigemTitulos(6), repositorio_so_rest()
        cortado = {f"bills/{PRIMEIRO_TITULO + 3}/installments": lambda *_: (200, CORPO_CORTADO)}
        relatorio, _ = rodar(origem, repo, rotas=cortado)
        self.assertEqual(repo.chaves(PARCELAS), titulos(1, 3))
        self.assertEqual(repo.retomadas[(TENANT, "bills")], Retomada(HOJE, PRIMEIRO_TITULO + 2))
        self.assertIn(("bills", f"0 em bills/{PRIMEIRO_TITULO + 3}/installments (sem resposta depois de 1 tentativas)"),
                      relatorio.falhas)
        self.assertEqual(pendencias(repo)["bills"], (3, 6))

    def test_corte_passageiro_e_repetido_e_o_titulo_entra(self):
        origem, repo = OrigemTitulos(2), repositorio_so_rest()
        vezes = []

        def uma_vez_cortado(metodo, consulta, corpo, autorizacao):
            vezes.append(1)
            if len(vezes) == 1:
                return 200, CORPO_CORTADO
            return 200, {"resultSetMetadata": {"count": 1}, "results": [{"installmentNumber": 1, "amount": 1.0}]}

        with ApiFalsa(rest=origem.rest(), rotas={f"bills/{PRIMEIRO_TITULO}/installments": uma_vez_cortado}) as api:
            relatorio = carregar_origem.executar(cliente_para(api, tentativas=2), repo, TENANT, HOJE, **OPCOES)
        self.assertNotIn("bills", [endpoint for endpoint, _ in relatorio.falhas])
        self.assertEqual(repo.chaves(PARCELAS), titulos(1, 2))

    def test_html_do_gateway_vira_erro_da_origem_sem_o_corpo(self):
        with ApiFalsa(rotas={"units": lambda *_: (200, b"<html>gateway fora</html>")}) as api:
            with self.assertRaises(ErroOrigem) as erro:
                list(cliente_para(api, tentativas=1).listar("units"))
        self.assertEqual(str(erro.exception), "200 em units (resposta não é JSON)")


class Teste429Persistente(unittest.TestCase):
    def test_429_em_todas_as_tentativas_sem_retry_after_e_cota(self):
        with ApiFalsa(rest={"units": [{"id": 1}]}, falhas_429={"units": 10}, retry_after=None) as api:
            with self.assertRaises(CotaEsgotada) as erro:
                list(cliente_para(api, tentativas=3).listar("units"))
            self.assertEqual(len(api.chamadas("rest", "units")), 3)
        self.assertEqual(erro.exception.status, 429)

    def test_429_passageiro_segue(self):
        with ApiFalsa(rest={"units": [{"id": 1}]}, falhas_429={"units": 1}, retry_after=None) as api:
            self.assertEqual(list(cliente_para(api, tentativas=3).listar("units")), [[{"id": 1}]])


def pagina_de_unidades(offset, quantidade, total):
    return {"resultSetMetadata": {"count": total, "offset": offset, "limit": 200},
            "results": [{"id": offset + n + 1, "enterpriseId": 101} for n in range(quantidade)]}


class TesteListaQueParaAntesDoCount(unittest.TestCase):
    def listar(self, segunda_pagina):
        def unidades(metodo, consulta, corpo, autorizacao):
            if int(consulta["offset"]) == 0:
                return 200, pagina_de_unidades(0, 200, 450)
            return segunda_pagina
        with ApiFalsa(rotas={"units": unidades}) as api:
            return list(cliente_para(api, tentativas=1).listar("units"))

    def test_404_da_api_na_segunda_pagina_e_erro(self):
        with self.assertRaisesRegex(ErroOrigem, "lista parou em 200 de 450"):
            self.listar((404, {"status": 404, "developerMessage": "sem dados"}))

    def test_pagina_curta_antes_do_count_e_erro(self):
        with self.assertRaisesRegex(ErroOrigem, "lista parou em 300 de 450"):
            self.listar((200, pagina_de_unidades(200, 100, 450)))

    def test_cadastro_completo_nao_apaga_o_que_nao_veio(self):
        origem, repo = Origem(), RepositorioFalso()
        with ApiFalsa(rest=origem.rest(), bulk=origem.bulk()) as api:
            carregar_origem.executar(cliente_para(api), repo, TENANT, HOJE, **OPCOES)
        antes = repo.payloads("units")

        def unidades(metodo, consulta, corpo, autorizacao):
            if int(consulta["offset"]) == 0:
                return 200, pagina_de_unidades(0, 200, 450)
            return 404, {"status": 404, "developerMessage": "sem dados"}
        with ApiFalsa(rest=origem.rest(), bulk=origem.bulk(), rotas={"units": unidades}) as api:
            relatorio = carregar_origem.executar(cliente_para(api), repo, TENANT, AMANHA, **OPCOES)
        self.assertIn(("units", "0 em units (lista parou em 200 de 450 registros)"), relatorio.falhas)
        self.assertEqual(repo.payloads("units"), antes)


class OrigemComBorda(OrigemTitulos):
    """O primeiro título foi emitido no primeiro dia da janela de 400 dias contada de HOJE; a lista filtra pela
    emissão como a API."""

    def rest(self):
        rotas = super().rest()
        cabecalhos = rotas["bills"]
        for cabecalho in cabecalhos[-1:]:
            cabecalho["issueDate"] = (HOJE - timedelta(days=400)).isoformat()
        rotas["bills"] = lambda consulta: [c for c in cabecalhos if c["issueDate"] >= consulta["startDate"]]
        return rotas


class TesteJanelaDoCiclo(unittest.TestCase):
    def setUp(self):
        self.origem, self.repo = OrigemComBorda(6), repositorio_so_rest()
        rodar(self.origem, self.repo, cota=cota_para(self.origem, self.repo, HOJE, 5))
        self.assertEqual(self.repo.chaves(PARCELAS), titulos(1, 2))

    def test_lista_guardada_no_ciclo_nao_e_pedida_de_novo_e_sai_no_fim(self):
        self.assertEqual(len(self.repo.chaves(LISTA_CICLO)), 6)
        relatorio, api = rodar(self.origem, self.repo, hoje=AMANHA)
        self.assertEqual(relatorio.falhas, [])
        self.assertEqual(api.chamadas("rest", "bills"), [], "a lista do ciclo vem de raw")
        self.assertEqual(self.repo.chaves("bills"), titulos(1, 6), "o título da borda tem cabeçalho no fim do ciclo")
        self.assertEqual(self.repo.chaves(LISTA_CICLO), [])
        self.assertNotIn("bills", pendencias(self.repo))

    def test_sem_lista_guardada_a_janela_conta_do_inicio_do_ciclo(self):
        for chave in [k for k in self.repo.raw if k[1] == LISTA_CICLO]:
            del self.repo.raw[chave]
        relatorio, api = rodar(self.origem, self.repo, hoje=AMANHA)
        self.assertEqual(relatorio.falhas, [])
        self.assertEqual(api.chamadas("rest", "bills")[0]["consulta"]["startDate"],
                         (HOJE - timedelta(days=400)).isoformat())
        self.assertEqual(self.repo.chaves("bills"), titulos(1, 6))


class OrigemComAlteracao(OrigemTitulos):
    def __init__(self, quantidade):
        super().__init__(quantidade)
        self.alterado_em = {i: "2026-09-01 10:00:00" for i in self.ids}

    def rest(self):
        rotas = super().rest()
        cabecalhos = {c["id"]: c for c in rotas["bills"]}
        for id_titulo, cabecalho in cabecalhos.items():
            cabecalho["changedDate"] = self.alterado_em[id_titulo]
        rotas["bills/by-change-date"] = lambda consulta: [cabecalhos[i] for i in sorted(self.alterados)]
        return rotas


class TesteTituloSemMudanca(unittest.TestCase):
    def test_cabecalho_igual_ao_de_raw_nao_pede_detalhe(self):
        origem, repo = OrigemComAlteracao(3), repositorio_so_rest()
        rodar(origem, repo)
        origem.alterados = {PRIMEIRO_TITULO + 1}
        _, api = rodar(origem, repo, hoje=AMANHA)
        self.assertEqual(sub_chamadas(api, "installments"), [], "lido na véspera e sem mudança no cabeçalho")

        origem.alterado_em[PRIMEIRO_TITULO + 1] = "2026-09-29 15:00:00"
        origem.valor_parcela = 250.0
        _, api = rodar(origem, repo, hoje=AMANHA + timedelta(days=1))
        self.assertEqual(sub_chamadas(api, "installments"), [PRIMEIRO_TITULO + 1])
        self.assertEqual(sorted(p["amount"] for p in repo.payloads(PARCELAS)), [100.0, 100.0, 250.0])

    def test_sem_changed_date_o_titulo_e_lido(self):
        origem, repo = OrigemTitulos(2), repositorio_so_rest()
        rodar(origem, repo)
        origem.alterados = {PRIMEIRO_TITULO}
        _, api = rodar(origem, repo, hoje=AMANHA)
        self.assertEqual(sub_chamadas(api, "installments"), [PRIMEIRO_TITULO])


class TesteCadastroComCicloAberto(unittest.TestCase):
    CADASTROS = ("enterprises", "units", "indexers", "price-tables", "companies", "building-projects/progress-logs")

    def chamadas_de_cadastro(self, api):
        return [c for c in self.CADASTROS if api.chamadas("rest", c)]

    def test_ciclo_aberto_poupa_cadastro_lido_ontem_e_fechado_volta_a_ler(self):
        origem, repo = OrigemTitulos(6), repositorio_so_rest()
        rodar(origem, repo, cota=cota_para(origem, repo, HOJE, 5))
        relatorio, api = rodar(origem, repo, hoje=AMANHA)
        self.assertEqual(self.chamadas_de_cadastro(api), [])
        self.assertTrue(api.chamadas("rest", "sales-contracts"), "contrato alterado continua sendo pedido")
        self.assertEqual(relatorio.falhas, [])
        self.assertNotIn("units", pendencias(repo), "cadastro poupado não é pendência")

        _, api = rodar(origem, repo, hoje=AMANHA + timedelta(days=1))
        self.assertEqual(self.chamadas_de_cadastro(api), list(self.CADASTROS))

    def test_ciclo_aberto_rele_cadastro_de_dois_dias(self):
        origem, repo = OrigemTitulos(6), repositorio_so_rest()
        rodar(origem, repo, cota=cota_para(origem, repo, HOJE, 5))
        _, api = rodar(origem, repo, hoje=HOJE + timedelta(days=2))
        self.assertIn("units", self.chamadas_de_cadastro(api))


class TesteLogPublico(unittest.TestCase):
    def test_sem_configuracao_nao_imprime_o_tenant(self):
        conexao = mock.MagicMock()
        conexao.cursor.return_value.__enter__.return_value.fetchone.return_value = None
        with self.assertRaises(SemConfiguracao) as erro:
            ler_configuracao(conexao, TENANT)
        self.assertNotIn(TENANT, str(erro.exception))

    def test_nome_do_job_nao_leva_o_environment_do_cliente(self):
        fluxo = (RAIZ / ".github" / "workflows" / "carga_controlada.yml").read_text(encoding="utf-8")
        self.assertIn("name: Carga pedido ${{ matrix.pedido }}", fluxo)
        self.assertNotIn("name: Carga ${{ matrix.ambiente }}", fluxo)


class TesteFilaDaCarga(unittest.TestCase):
    def test_job_novo_do_tenant_cancela_a_espera_velha(self):
        fluxo = (RAIZ / ".github" / "workflows" / "carga_controlada.yml").read_text(encoding="utf-8")
        self.assertIn("group: carga-${{ matrix.tenant }}\n      cancel-in-progress: true", fluxo)


def repositorio_usado(executar):
    return executar.repositorio_classe.call_args.args[0]


def dependencias_instaladas():
    try:
        import dotenv  # noqa: F401
        import psycopg  # noqa: F401
    except ImportError:
        return False
    return True


@unittest.skipUnless(dependencias_instaladas(), "psycopg e python-dotenv não instalados")
class TesteFimDoProcesso(unittest.TestCase):
    """main() com banco e API trocados por dublês: conexões, fim do pedido e código de saída."""

    def rodar_main(self, relatorio):
        conexoes = [mock.MagicMock(name="dados"), mock.MagicMock(name="pedido")]
        for conexao in conexoes:
            conexao.__enter__.return_value = conexao
        configuracao = mock.Mock(limites={"cota_diaria_rest": 100, "cota_diaria_bulk": 10}, opcoes={})
        argumentos = ["carregar_origem.py", "--tenant", TENANT, "--pedido", "7"]
        with mock.patch("psycopg.connect", side_effect=conexoes), \
                mock.patch("dotenv.load_dotenv"), \
                mock.patch.dict(os.environ, {"DATABASE_URL": "postgresql://localhost/teste"}), \
                mock.patch.object(sys, "argv", argumentos), \
                mock.patch.object(carregar_origem.ConfiguracaoOrigem, "de_ambiente",
                                  return_value=carregar_origem.ConfiguracaoOrigem(url_base="https://origem.invalid/x")), \
                mock.patch.object(carregar_origem, "conferir_conta_do_tenant"), \
                mock.patch.object(carregar_origem, "configuracao_do_tenant", return_value=configuracao), \
                mock.patch.object(carregar_origem, "RepositorioComRegistro") as repositorio, \
                mock.patch.object(carregar_origem, "AcompanhamentoPedido") as acompanhamento, \
                mock.patch.object(carregar_origem, "RegistroRequisicoes") as registro, \
                mock.patch.object(carregar_origem, "executar", return_value=relatorio) as executar, \
                mock.patch("builtins.print"):
            repositorio.return_value.consumo_do_dia.return_value = {}
            registro.return_value.gravadas, registro.return_value.descartadas = 0, 0
            codigo = 0
            try:
                carregar_origem.main()
            except SystemExit as saida:
                codigo = saida.code
            executar.repositorio_classe = repositorio
        return codigo, conexoes, acompanhamento, registro, executar

    def test_cota_sozinha_fecha_o_pedido_como_parcial_e_sai_com_zero(self):
        relatorio = Relatorio(cota_esgotada=True, falhas=[("bills", "cota diária")],
                              pendencias=[("bills", 458, 4612), (RECEBER, None, None)])
        codigo, conexoes, acompanhamento, registro, executar = self.rodar_main(relatorio)
        self.assertEqual(codigo, 0)
        acompanhamento.return_value.concluir_parcial.assert_called_once_with(
            "carga parcial pela cota diária; bills: faltam 4154 de 4612; mais 1 tarefa(s) por fazer; "
            "continua no pedido de amanhã")
        acompanhamento.return_value.concluir.assert_not_called()
        self.assertIs(acompanhamento.call_args.args[0], conexoes[1], "o pedido anda na segunda conexão")
        self.assertIs(registro.call_args.args[0], conexoes[1], "o registro de requisições também")
        self.assertIs(repositorio_usado(executar), conexoes[0], "os dados ficam na primeira")
        self.assertEqual(executar.call_args.args[3], hoje_origem())

    def test_falha_real_continua_saindo_com_erro(self):
        relatorio = Relatorio(cota_esgotada=True, falhas=[("bills", "cota diária"), ("units", "403 em units")])
        codigo, _, acompanhamento, _, _ = self.rodar_main(relatorio)
        self.assertEqual(codigo, 1)
        acompanhamento.return_value.concluir.assert_called_once_with("cota diária esgotada")


@unittest.skipUnless(banco_local(), "DATABASE_URL local não definida")
class TesteBancoLocalPendencia(unittest.TestCase):
    """RepositorioBanco contra o Supabase local, tudo numa transação desfeita no fim. A 0073 entra na mesma
    transação quando o banco local ainda não a tem."""

    def setUp(self):
        import psycopg
        self.conexao = psycopg.connect(banco_local())
        if self.conexao.execute("select to_regclass('app.carga_pendencia')").fetchone()[0] is None:
            for nome in ("0072_conferencia_financeiro.sql", "0073_carga_parcial_conferencia.sql"):
                self.conexao.execute((RAIZ / "supabase" / "migrations" / nome).read_text(encoding="utf-8"))
        self.tenant = str(uuid.uuid4())
        self.conexao.execute("insert into app.tenant (id, razao_social) values (%s, 'Teste pendência')", (self.tenant,))
        self.repo = RepositorioBanco(self.conexao)

    def tearDown(self):
        self.conexao.rollback()
        self.conexao.close()

    def linhas(self):
        return self.conexao.execute("select endpoint, lidos, total from app.carga_pendencia where tenant_id = %s "
                                    "order by endpoint", (self.tenant,)).fetchall()

    def test_regrava_as_linhas_do_tenant_e_esvazia_quando_conclui(self):
        pendentes = [("bills", 458, 4612), (RECEBER, None, None)]
        self.repo.gravar_pendencias(self.tenant, pendentes)
        self.repo.gravar_pendencias(self.tenant, pendentes)
        self.assertEqual(self.linhas(), [("bills", 458, 4612), (RECEBER, None, None)])
        self.repo.gravar_pendencias(self.tenant, [("bills", 500, 4612)])
        self.assertEqual(self.linhas(), [("bills", 500, 4612)])
        self.repo.gravar_pendencias(self.tenant, [])
        self.assertEqual(self.linhas(), [])

    def test_lista_do_ciclo_e_hashes_dos_titulos(self):
        cabecalhos = [{"id": 11, "changedDate": "2026-09-01 10:00:00"}, {"id": 12}]
        fonte = ([(LISTA_CICLO, c) for c in cabecalhos] + [("bills", c) for c in cabecalhos]
                 + [("bills/installments", {"billId": 11, "amount": 1.0})])
        self.repo.gravar_tarefa(self.tenant, LoteTarefa(Tarefa("bills", "titulos_rest", "bills"), iter(fonte)), HOJE)
        self.assertEqual(self.repo.ler_lista_ciclo(self.tenant),
                         {11: {"id": 11, "changedDate": "2026-09-01 10:00:00"}, 12: {"id": 12}})
        hashes, com_parcelas = self.repo.ler_titulos_em_raw(self.tenant)
        self.assertEqual(set(hashes), {"11", "12"})
        self.assertEqual(com_parcelas, {11})

        # Fora do teste cada fatia confirma e o on commit drop leva a tabela temporária; aqui a transação segue aberta.
        self.conexao.execute("drop table carga_atual")
        fim = [(ESVAZIAR, LISTA_CICLO), (FIM_DE_FATIA, None)]
        self.repo.gravar_tarefa(self.tenant, LoteTarefa(Tarefa("bills", "titulos_rest", "bills"), iter(fim)), HOJE)
        self.assertEqual(self.repo.ler_lista_ciclo(self.tenant), {})


if __name__ == "__main__":
    unittest.main()


SEM_PERMISSAO = lambda *_: (403, {"status": 403, "clientMessage": "acesso negado"})  # noqa: E731


class TesteRecursoNaoLiberado(unittest.TestCase):
    """Mapa imobiliário e medições sem permissão no ERP viram aviso: o pedido não falha por eles e a agenda não
    os pede de novo todo dia como pendência."""

    def test_403_no_mapa_e_nas_medicoes_vira_aviso_sem_pendencia(self):
        origem, repo = OrigemTitulos(2), repositorio_so_rest()
        rotas = {"real-estate-map": SEM_PERMISSAO, "building-projects/progress-logs": SEM_PERMISSAO}
        relatorio, _ = rodar(origem, repo, rotas=rotas)
        self.assertEqual(relatorio.falhas, [])
        self.assertEqual([a.split(":")[0] for a in relatorio.avisos if "sem permissão" in a],
                         ["real-estate-map", "building-projects/progress-logs/items"])
        self.assertNotIn("real-estate-map", pendencias(repo))
        self.assertNotIn("building-projects/progress-logs/items", pendencias(repo))

    def test_403_em_tarefa_que_sustenta_a_conferencia_continua_falha(self):
        origem, repo = OrigemTitulos(2), repositorio_so_rest()
        relatorio, _ = rodar(origem, repo, rotas={"accounts-statements": SEM_PERMISSAO})
        self.assertEqual([e for e, _ in relatorio.falhas], ["accounts-statements"])
        self.assertIn("accounts-statements", pendencias(repo))

    def test_400_no_mapa_continua_falha(self):
        origem, repo = OrigemTitulos(2), repositorio_so_rest()
        mal_formada = lambda *_: (400, {"status": 400, "clientMessage": "requisicao mal formada"})  # noqa: E731
        relatorio, _ = rodar(origem, repo, rotas={"real-estate-map": mal_formada})
        self.assertEqual([e for e, _ in relatorio.falhas], ["real-estate-map"])
