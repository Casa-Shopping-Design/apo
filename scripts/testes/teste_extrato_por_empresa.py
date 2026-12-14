"""Extrato lido empresa por empresa: a empresa do filtro vai para raw, o histórico continua de onde a cota parou e
o filtro que a API ignora não atribui movimento à empresa errada."""

import sys
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from api_falsa import ApiFalsa  # noqa: E402
from carregar_origem import (  # noqa: E402
    PLANO_SO_REST, Contexto, executar, hash_registro, ordenar_pela_marca, periodos_do_extrato,
)
from retomada_carga import Retomada  # noqa: E402
from teste_carregar_origem import HOJE, OPCOES, TENANT, Origem, RepositorioFalso, cliente_para  # noqa: E402

AMANHA = HOJE + timedelta(days=1)
EXTRATO = "accounts-statements"


class OrigemComEmpresas(Origem):
    def __init__(self, filtro_vale=True):
        super().__init__()
        self.filtro_vale = filtro_vale
        self.movimentos = {
            1: [{"id": 71, "value": 1000.0, "date": "2026-08-10", "type": "Income", "billId": 10},
                {"id": 72, "value": 300.0, "date": "2026-09-10", "type": "Expense"}],
            2: [{"id": 73, "value": 50.0, "date": "2026-09-11", "type": "Income"}],
        }

    def extrato(self, consulta):
        empresa = consulta.get("companyId")
        donos = [int(empresa)] if empresa and self.filtro_vale else list(self.movimentos)
        return [m for dono in donos for m in self.movimentos[dono]
                if consulta["startDate"] <= m["date"] <= consulta["endDate"]]

    def rest(self):
        return {**super().rest(), "companies": [{"id": 1, "name": "SPE A"}, {"id": 2, "name": "SPE B"}],
                EXTRATO: self.extrato}


def repositorio_so_rest():
    repo = RepositorioFalso()
    repo.modo = (True, datetime.now(timezone.utc))
    return repo


def rodar(origem, repo, hoje=HOJE, **ajustes):
    with ApiFalsa(rest=origem.rest(), bulk=origem.bulk()) as api:
        relatorio = executar(cliente_para(api, **ajustes), repo, TENANT, hoje, **OPCOES)
        return relatorio, api.chamadas("rest", EXTRATO)


def donos(repo):
    return {p["id"]: p.get("companyId") for p in repo.payloads(EXTRATO)}


class TesteExtratoPorEmpresa(unittest.TestCase):
    def test_cada_movimento_fica_com_a_empresa_do_filtro(self):
        origem, repo = OrigemComEmpresas(), repositorio_so_rest()
        relatorio, _ = rodar(origem, repo)
        self.assertEqual(relatorio.falhas, [])
        self.assertEqual(donos(repo), {71: 1, 72: 1, 73: 2})

    def test_segunda_noite_le_so_os_ultimos_dias_uma_vez_por_empresa(self):
        origem, repo = OrigemComEmpresas(), repositorio_so_rest()
        rodar(origem, repo)
        antes = repo.contagem()[EXTRATO]
        _, chamadas = rodar(origem, repo, hoje=AMANHA)
        self.assertEqual([c["consulta"]["companyId"] for c in chamadas], ["1", "2"])
        self.assertEqual({c["consulta"]["startDate"] for c in chamadas}, {(HOJE - timedelta(days=7)).isoformat()})
        self.assertEqual(repo.contagem()[EXTRATO], antes)

    def test_extrato_gravado_sem_empresa_e_relido_uma_vez_sem_duplicar(self):
        origem, repo = OrigemComEmpresas(), repositorio_so_rest()
        rodar(origem, repo)
        for (t, e, h), (chave, payload) in list(repo.raw.items()):
            if e == EXTRATO:
                del repo.raw[(t, e, h)]
                antigo = {campo: valor for campo, valor in payload.items() if campo != "companyId"}
                repo.raw[(t, e, hash_registro(antigo))] = (chave, antigo)
        _, chamadas = rodar(origem, repo, hoje=AMANHA)
        self.assertGreater(len(chamadas), 2)
        self.assertEqual(donos(repo), {71: 1, 72: 1, 73: 2})
        _, chamadas = rodar(origem, repo, hoje=AMANHA + timedelta(days=1))
        self.assertEqual(len(chamadas), 2)

    def test_filtro_ignorado_pela_api_grava_sem_empresa_e_avisa(self):
        origem, repo = OrigemComEmpresas(filtro_vale=False), repositorio_so_rest()
        relatorio, _ = rodar(origem, repo)
        self.assertEqual(relatorio.falhas, [])
        self.assertEqual(donos(repo), {71: None, 72: None, 73: None})
        self.assertEqual(len([a for a in relatorio.avisos if a.startswith(EXTRATO)]), 1)
        _, chamadas = rodar(origem, repo, hoje=AMANHA)
        self.assertEqual(len(chamadas), 2, "o histórico não é relido toda noite")

    def test_cota_no_meio_do_historico_continua_do_mes_seguinte(self):
        origem, repo = OrigemComEmpresas(), repositorio_so_rest()
        hoje, primeiras, dias = HOJE, [], 0
        while (TENANT, EXTRATO) not in repo.marcas and dias < 10:
            _, chamadas = rodar(origem, repo, hoje=hoje, cota_diaria_rest=25)
            primeiras += [c["consulta"]["startDate"] for c in chamadas]
            hoje, dias = hoje + timedelta(days=1), dias + 1
        self.assertGreater(dias, 1, "a cota precisa cortar o histórico para o teste valer")
        self.assertEqual(donos(repo), {71: 1, 72: 1, 73: 2})
        self.assertEqual(repo.marcas[(TENANT, EXTRATO)], HOJE, "o ciclo fecha com a marca do dia em que começou")
        self.assertLessEqual(max(primeiras.count(d) for d in primeiras), 3, "mês gravado não é lido de novo")

    def test_periodos_cobrem_a_janela_sem_buraco_nem_repeticao(self):
        ctx = Contexto(cliente=None, hoje=date(2026, 12, 14), obras=[])
        periodos = periodos_do_extrato(ctx, None, None)
        self.assertEqual((periodos[0][1], periodos[-1][2]), (date(2025, 11, 9), date(2026, 12, 14)))
        for (_, _, fim), (_, inicio, _) in zip(periodos, periodos[1:]):
            self.assertEqual(inicio, fim + timedelta(days=1))
        restantes = periodos_do_extrato(ctx, Retomada(date(2026, 12, 14), 202610), None)
        self.assertEqual([p[0] for p in restantes], [202611, 202612])

    def test_extrato_vem_antes_do_balancete_e_dos_titulos(self):
        marcas = {EXTRATO: HOJE, "trial-balance": HOJE}
        ordem = [t.endpoint for t in ordenar_pela_marca(PLANO_SO_REST, marcas)]
        self.assertLess(ordem.index(EXTRATO), ordem.index("trial-balance"))
        self.assertLess(ordem.index(EXTRATO), ordem.index("bills"))


if __name__ == "__main__":
    unittest.main()
