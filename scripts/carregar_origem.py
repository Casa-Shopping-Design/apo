"""Carga incremental do ERP de origem para raw.registro, por tenant (decisão 0005).

Primeira carga de cada endpoint pega a janela inicial; as seguintes pedem só o que mudou desde a
marca em app.marca_carga. Cada tarefa grava numa transação, e a marca avança dentro dela. Registro
passa pela lista de campos permitidos antes de virar hash e payload, então dado pessoal não chega
ao banco. No fim recarrega o staging do tenant.

Títulos a pagar, parcelas a receber, extrato e balancete gravam em fatias. Quando a cota acaba, o que foi lido fica em
raw, a execução seguinte lê só o que falta e a marca só avança no fim do ciclo (ADR 0025). No fim de cada execução
app.carga_pendencia (0073) fica com as tarefas que não terminaram; a agenda (0077) cria o pedido do dia seguinte
enquanto houver pendência, e o pedido que parou só na cota fecha como concluído, com saída 0.

Antes do plano, os IDs avisados pelo webhook (app.evento_origem) são reconsultados na API e os
eventos saem da fila na mesma transação que grava o que veio. Fila vazia não muda nada.

A credencial e a URL do ERP vêm do ambiente; o resto da configuração vem de app.origem_configuracao
do tenant (cadastrar_cliente.py). Depois de empreendimentos, unidades e contratos, app.sincronizar_centros_custo
cria ou atualiza as obras em app.centro_custo, antes de qualquer tarefa que peça dado por obra.

Com --pedido, a carga marca início, etapa, progresso e fim do pedido em app.carga_pedido, e cada chamada à
API deixa uma linha em app.requisicao_registro, gravada em lote no fim de cada tarefa. O teto desta execução é
o menor entre a cota configurada e o que resta no dia (ADR 0023). Sem --pedido, só o registro de chamadas muda.

Uso:
    python scripts/carregar_origem.py
    python scripts/carregar_origem.py --tenant <uuid>
    python scripts/carregar_origem.py --tenant <uuid> --pedido <id>
"""

import argparse
import hashlib
import json
import logging
import os
import sys
import urllib.parse
from collections import Counter
from dataclasses import dataclass, field, replace
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent))

from campos_permitidos import EndpointSemLista, filtrar  # noqa: E402
from cliente_origem import (  # noqa: E402
    TAMANHO_PAGINA, BulkIndisponivel, ClienteOrigem, ConfiguracaoOrigem, CotaEsgotada, ErroOrigem,
)
from configuracao_origem import (  # noqa: E402
    CHAVE_SOBRESCRITA, INICIO_CONTABIL_PADRAO, SemConfiguracao, ler_configuracao, sobrescrever_pelo_ambiente,
)
from configuracao_origem import opcoes_de_ambiente as opcoes_so_do_ambiente  # noqa: E402
from pedido_carga import AcompanhamentoPedido, SemAcompanhamento  # noqa: E402
from registro_execucao import RegistroExecucao  # noqa: E402
from registro_requisicoes import RegistroRequisicoes, cota_restante  # noqa: E402
from retomada_carga import (  # noqa: E402
    DIAS_REVERIFICAR_SUB_RECURSO, FIM_DE_FATIA, VAZIOS_PARA_SUSPENDER, Retomada, SondagemSubRecurso, SubRecurso,
    em_fatias,
)

log = logging.getLogger("carregar_origem")

RAIZ = Path(__file__).resolve().parent.parent
TAMANHO_LOTE = 1000
TITULOS_POR_CHAMADA = 100
DATA_MINIMA = "2000-01-01"
# Uma transação a cada tantos títulos: a queda no meio perde no máximo uma fatia, cerca de 100 chamadas de cota.
TITULOS_POR_FATIA = 50
RATEIO_OBRA = "bills/buildings-cost"
# A cota do ERP e a agenda contam o dia de São Paulo; o runner do Actions roda em UTC.
FUSO_ORIGEM = ZoneInfo("America/Sao_Paulo")
# A consulta por alteração volta um dia antes da marca: a hora da alteração no ERP não entra na marca, que é data.
DIAS_SOBREPOSICAO = 1
# Cópia da lista de títulos do ciclo em raw, que o staging não lê: a execução seguinte do ciclo não paga a lista de
# novo (24 chamadas para 4.612 títulos). Sai de raw na transação que fecha o ciclo.
LISTA_CICLO = "bills/lista-ciclo"
# Com um ciclo longo aberto, cadastro e medição lidos hoje ou ontem não são relidos: a cota vai para o ciclo.
DIAS_RELEITURA_COM_CICLO = 2
ESTRATEGIAS_POUPADAS_NO_CICLO = ("cadastro", "medicoes_obra")


def hoje_origem(agora=None):
    """Dia corrente em São Paulo. Às 22:00 de SP o date.today() do runner já é o dia seguinte."""
    return (agora or datetime.now(timezone.utc)).astimezone(FUSO_ORIGEM).date()


def inicio_incremental(marca):
    return (marca - timedelta(days=DIAS_SOBREPOSICAO)).isoformat()


@dataclass(frozen=True)
class Tarefa:
    """Uma unidade de carga: endpoint gravado em raw, estratégia de busca e recurso da API.

    `completa` diz que a estratégia traz o conjunto inteiro; no fim, o que não veio sai de raw.
    `intervalo_dias` espaça a releitura de quem não tem filtro de alteração na API; aviso do webhook antecipa.
    """
    endpoint: str
    estrategia: str
    recurso: str
    completa: bool = False
    intervalo_dias: int = 0


# Campos que identificam o registro na origem. `grupo` quer dizer que a chave repete entre linhas
# (todas as parcelas de um título) e o conjunto inteiro da chave é trocado de uma vez.
@dataclass(frozen=True)
class Chave:
    campos: tuple
    grupo: bool = False


CHAVES = {
    "cost-centers": Chave(("id",)),
    "enterprises": Chave(("id",)),
    "units": Chave(("id",)),
    "indexers": Chave(("id", "lastValue.date")),
    "price-tables": Chave(("id", "version")),
    "sales": Chave(("id",)),
    "sales-contracts": Chave(("id",)),
    "income": Chave(("billId", "installmentId")),
    "outcome": Chave(("billId", "installmentId")),
    "building-cost-estimation-items": Chave(("id",)),
    "bills": Chave(("id",)),
    LISTA_CICLO: Chave(("id",)),
    "bills/installments": Chave(("billId",), grupo=True),
    "bills/buildings-cost": Chave(("billId",), grupo=True),
    "accounts-statements": Chave(("id",)),
    "receivable-bills/installments": Chave(("receivableBillId",), grupo=True),
    "building-cost-estimations/items": Chave(("buildingId", "buildingUnitId"), grupo=True),
    "defaulters-receivable-bills": Chave(("receivableBillId",)),
    "real-estate-map": Chave(("enterpriseData.enterpriseId", "enterpriseData.monthYear")),
    "accountancy/accountCostCenterBalance": Chave(("costCenterId", "accountId", "monthYear")),
    "building-projects/progress-logs/items": Chave(("buildingId", "measurementNumber", "buildingUnitId"), grupo=True),
    "defaulters-receivable-bills/by-aging": Chave(("receivableBillId",)),
    "companies": Chave(("id",)),
    "trial-balance": Chave(("companyId", "account", "initialPeriod", "desconsiderClosingBalance")),
    "trial-balance-acumulado": Chave(("companyId", "account", "finalPeriod")),
}

# Planos como dados: acrescentar endpoint é acrescentar uma Tarefa (e a estratégia, se for nova).
PLANO_COMUM = (
    Tarefa("cost-centers", "cadastro", "cost-centers", completa=True),
    Tarefa("enterprises", "cadastro", "enterprises", completa=True),
    Tarefa("units", "cadastro", "units", completa=True),
    Tarefa("indexers", "cadastro", "indexers"),
    Tarefa("price-tables", "cadastro", "price-tables", completa=True),
    Tarefa("sales-contracts", "contratos_alterados", "sales-contracts"),
    # Logo depois das obras: o acumulado custa uma chamada por empresa e não pode esperar o histórico de
    # títulos e parcelas, que com cota curta leva dias (decisão 0027). Sem companies a recarga descarta o balancete.
    Tarefa("companies", "cadastro", "companies", completa=True),
    Tarefa("trial-balance-acumulado", "balancete_acumulado", "trial-balance"),
    Tarefa("real-estate-map", "mapa_imobiliario", "real-estate-map"),
    Tarefa("building-projects/progress-logs/items", "medicoes_obra", "building-projects/progress-logs"),
)

# O histórico mensal fica fora do plano comum para entrar na ordem pela marca: a primeira carga dele é longa e,
# na frente fixa, uma cota curta travaria o resto.
PLANO_CONTABIL = (
    Tarefa("trial-balance", "balancete_mensal", "trial-balance"),
)

PLANO_BULK = PLANO_COMUM + (
    Tarefa("sales", "vendas_por_obra", "sales"),
    Tarefa("income", "receber_alterados", "income"),
    Tarefa("outcome", "pagar_alterados", "outcome"),
    Tarefa("building-cost-estimation-items", "bulk_completo", "building-cost-estimation-items", completa=True),
    Tarefa("defaulters-receivable-bills/by-aging", "inadimplencia_por_faixa",
           "defaulters-receivable-bills/by-aging", completa=True),
) + PLANO_CONTABIL

# O extrato vem antes das parcelas a receber, para o título que teve movimento no dia entrar na releitura da noite.
PLANO_SO_REST = PLANO_COMUM + (
    Tarefa("accounts-statements", "extrato", "accounts-statements"),
    Tarefa("bills", "titulos_rest", "bills"),
    Tarefa("receivable-bills/installments", "parcelas_receber_rest", "accounts-receivable/receivable-bills"),
    Tarefa("building-cost-estimations/items", "orcamento_rest", "building-cost-estimations",
           completa=True, intervalo_dias=7),
) + PLANO_CONTABIL

# No caminho só REST, o aviso de orçamento alterado é atendido por outra tarefa do plano.
EVENTO_DA_TAREFA_REST = {"building-cost-estimations/items": "building-cost-estimation-items"}


# Custa uma chamada por empresa na noite comum e sustenta o caixa diário. Pela marca, o ciclo de títulos, que leva
# dias sem marca nenhuma, passaria na frente e gastaria a cota.
TAREFAS_PRIORITARIAS = ("accounts-statements",)


@dataclass
class Contexto:
    cliente: object
    hoje: date
    obras: list
    janela_dias: int = 400
    horizonte_dias: int = 3650
    dias_pagamento: int = 7
    indexador_correcao: str = ""
    inicio_contabil: date | None = None
    empresas_contabeis: tuple = ()
    empresas_com_balancete: set = field(default_factory=set)
    contas_com_balancete: dict = field(default_factory=dict)
    competencias_fechadas: dict = field(default_factory=dict)
    titulos_receber: dict = field(default_factory=dict)
    empresas: set = field(default_factory=set)
    extrato_com_empresa: bool = False
    concluidas: set = field(default_factory=set)
    compartilhado: dict = field(default_factory=dict)
    retomadas: dict = field(default_factory=dict)
    sondagens: dict = field(default_factory=dict)
    titulos_sem_rateio: set = field(default_factory=set)
    lista_ciclo: dict = field(default_factory=dict)
    hashes_titulos: dict = field(default_factory=dict)
    titulos_com_parcelas: set = field(default_factory=set)
    andamento: dict = field(default_factory=dict)
    avisos: list = field(default_factory=list)

    def inicio_janela(self, base=None):
        return ((base or self.hoje) - timedelta(days=self.janela_dias)).isoformat()

    def fim_horizonte(self):
        return (self.hoje + timedelta(days=self.horizonte_dias)).isoformat()


# Parâmetros fixos de cadastro. Sem additionalData=ALL a unidade pode vir sem specialValues, onde fica a tabela de preço.
PARAMETROS_CADASTRO = {"units": {"additionalData": "ALL"}}


def cadastro(ctx, tarefa, marca):
    for pagina in ctx.cliente.listar(tarefa.recurso, PARAMETROS_CADASTRO.get(tarefa.recurso, {})):
        for registro in pagina:
            if tarefa.endpoint == "companies":
                ctx.empresas.update(_inteiros(registro.get("id")))
            yield tarefa.endpoint, registro


def contratos_alterados(ctx, tarefa, marca):
    alteradas = ctx.compartilhado.setdefault("obras_venda_alterada", set())
    titulos = ctx.compartilhado.setdefault("titulos_receber_alterados", set())
    parametros = {"modifiedAfter": inicio_incremental(marca)} if marca else {}
    for pagina in ctx.cliente.listar(tarefa.recurso, parametros):
        for registro in pagina:
            alteradas.add(registro.get("enterpriseId"))
            titulos.update(_inteiros(registro.get("receivableBillId")))
            yield tarefa.endpoint, registro


def vendas_por_obra(ctx, tarefa, marca):
    """O Bulk de vendas exige obra e situação e não filtra por alteração; na carga incremental
    só as obras com contrato alterado desde a marca são pedidas de novo, para poupar cota."""
    obras = ctx.obras
    if marca and "sales-contracts" in ctx.concluidas:
        alteradas = ctx.compartilhado.get("obras_venda_alterada", set())
        obras = [obra for obra in ctx.obras if obra in alteradas]
    for obra in obras:
        for situacao in ("SOLD", "CANCELED"):
            parametros = {"enterpriseId": obra, "createdAfter": DATA_MINIMA,
                          "createdBefore": ctx.hoje.isoformat(), "situation": situacao}
            for bloco in ctx.cliente.bulk(tarefa.recurso, parametros):
                for registro in bloco:
                    yield tarefa.endpoint, registro


def receber_alterados(ctx, tarefa, marca):
    parametros = {"startDate": ctx.inicio_janela(), "endDate": ctx.fim_horizonte(), "selectionType": "D"}
    if marca:
        parametros["changeStartDate"] = marca.isoformat()
    for bloco in ctx.cliente.bulk(tarefa.recurso, parametros, assincrono=True):
        for registro in bloco:
            yield tarefa.endpoint, registro


def pagar_alterados(ctx, tarefa, marca):
    """O a pagar não tem filtro de alteração no Bulk. Incremental = pagamentos dos últimos dias
    mais os títulos alterados desde a marca, buscados por lista de IDs."""
    if not ctx.indexador_correcao:
        raise ValueError("ORIGEM_INDEXADOR_CORRECAO vazio; o a pagar exige indexador de correção")
    correcao = {"correctionIndexerId": ctx.indexador_correcao, "correctionDate": ctx.hoje.isoformat()}
    if not marca:
        parametros = {"startDate": ctx.inicio_janela(), "endDate": ctx.fim_horizonte(), "selectionType": "D", **correcao}
        for bloco in ctx.cliente.bulk(tarefa.recurso, parametros, assincrono=True):
            for registro in bloco:
                yield tarefa.endpoint, registro
        return
    inicio_pagamentos = (ctx.hoje - timedelta(days=ctx.dias_pagamento)).isoformat()
    parametros = {"startDate": inicio_pagamentos, "endDate": ctx.hoje.isoformat(), "selectionType": "P", **correcao}
    for bloco in ctx.cliente.bulk(tarefa.recurso, parametros, assincrono=True):
        for registro in bloco:
            yield tarefa.endpoint, registro
    titulos = set()
    for pagina in ctx.cliente.listar("bills/by-change-date", {"startDate": inicio_incremental(marca),
                                                              "endDate": ctx.hoje.isoformat()}):
        titulos.update(t["id"] for t in pagina if t.get("id") is not None)
    ordenados = sorted(titulos)
    for inicio in range(0, len(ordenados), TITULOS_POR_CHAMADA):
        lote = ordenados[inicio:inicio + TITULOS_POR_CHAMADA]
        for bloco in ctx.cliente.bulk(f"{tarefa.recurso}/by-bills", {"billsIds": lote, **correcao}):
            for registro in bloco:
                yield tarefa.endpoint, registro


def bulk_completo(ctx, tarefa, marca):
    for bloco in ctx.cliente.bulk(tarefa.recurso, {}, assincrono=True):
        for registro in bloco:
            yield tarefa.endpoint, registro


AVISO_EXTRATO_SEM_EMPRESA = ("accounts-statements: a API devolveu o mesmo movimento para empresas diferentes; "
                             "gravado sem empresa, e o caixa diário não usa esses dias")


def periodos_do_extrato(ctx, retomada, marca):
    """(código, início, fim) de cada leitura. A noite comum é um período só. O histórico sai mês a mês, para a cota
    que acaba no meio continuar do mês seguinte; o código aaaamm vai no ponto de retomada."""
    hoje = ctx.hoje
    if marca and not retomada and (ctx.extrato_com_empresa or not ctx.empresas):
        # lançamento retroativo no extrato entra pela sobreposição de alguns dias
        return [(0, marca - timedelta(days=ctx.dias_pagamento), hoje)]
    inicio = date.fromisoformat(ctx.inicio_janela(retomada.iniciada_em if retomada else None))
    cursor = retomada.ultimo_id if retomada else 0
    periodos = []
    while inicio <= hoje:
        fim = min(_fim_mes(_inicio_mes(inicio)), hoje)
        codigo = inicio.year * 100 + inicio.month
        if codigo > cursor:
            periodos.append((codigo, inicio, fim))
        inicio = fim + timedelta(days=1)
    return periodos


# O(p x e) chamadas REST em p períodos e e empresas, mais as páginas de 200; memória O(movimentos de um período).
def extrato(ctx, tarefa, marca):
    """Extrato lido empresa por empresa: a resposta não diz de quem é o movimento, só o filtro companyId diz.

    Extrato gravado antes de existir a leitura por empresa é relido na janela inteira, uma vez. Movimento que
    volta para duas empresas mostra que o filtro não valeu; o período entra sem empresa, em vez de atribuir o
    caixa de uma a outra."""
    retomada = ctx.retomadas.get(tarefa.endpoint)
    inicio_ciclo = retomada.iniciada_em if retomada else ctx.hoje
    cursor = retomada.ultimo_id if retomada else 0
    recentes = (marca - timedelta(days=ctx.dias_pagamento)).isoformat() if marca else ""
    movimentados = ctx.compartilhado.setdefault("titulos_receber_movimentados", set())
    empresas = sorted(ctx.empresas) or [None]

    def ler(periodo):
        nonlocal cursor
        codigo, inicio, fim = periodo
        datas = {"startDate": inicio.isoformat(), "endDate": fim.isoformat()}
        movimentos, dono = [], {}
        filtro_valeu = True
        for empresa in empresas:
            parametros = datas if empresa is None else {**datas, "companyId": empresa}
            for pagina in ctx.cliente.listar(tarefa.recurso, parametros):
                for registro in pagina:
                    filtro_valeu &= dono.setdefault(registro.get("id"), empresa) == empresa
                    movimentos.append(registro if empresa is None else {**registro, "companyId": empresa})
                    if (str(registro.get("type") or "").lower() in ("income", "entrada")
                            and str(registro.get("date") or "") >= recentes):
                        movimentados.update(_inteiros(registro.get("billId")))
        if not filtro_valeu:
            if AVISO_EXTRATO_SEM_EMPRESA not in ctx.avisos:
                ctx.avisos.append(AVISO_EXTRATO_SEM_EMPRESA)
            movimentos = [{**registro, "companyId": None} for registro in movimentos]
        cursor = codigo
        return [(tarefa.endpoint, registro) for registro in movimentos]

    yield from em_fatias(periodos_do_extrato(ctx, retomada, marca), ler, lambda: Retomada(inicio_ciclo, cursor), 1)


def _sub_recurso_do_titulo(ctx, id_titulo, sub):
    """Sub-recurso vazio vira só o billId: o grupo do título é trocado inteiro e a parcela ou o rateio que
    sumiu na origem sai de raw, em vez de ficar com a versão anterior."""
    endpoint = f"bills/{sub}"
    linhas = [(endpoint, {**item, "billId": id_titulo})
              for itens in ctx.cliente.listar(f"bills/{id_titulo}/{sub}") for item in itens]
    return linhas or [(endpoint, {"billId": id_titulo})], bool(linhas)


def _rateio_do_titulo(ctx, id_titulo, rateio):
    registros, veio_dado = _sub_recurso_do_titulo(ctx, id_titulo, "buildings-cost")
    rateio.anotar(veio_dado)
    return registros


def _ler_titulo(ctx, id_titulo, rateio):
    """Com o rateio suspenso nada é gravado no grupo dele: o título fica sem grupo em raw, e é por aí que a
    releitura acha quem ficou sem rateio quando o sub-recurso volta."""
    registros, _ = _sub_recurso_do_titulo(ctx, id_titulo, "installments")
    if rateio.deve_pedir():
        registros += _rateio_do_titulo(ctx, id_titulo, rateio)
    return registros


def _listar_titulos(ctx, marca, inicio_ciclo):
    """A janela da primeira carga conta do dia em que o ciclo começou: contada do hoje de cada execução, ela
    deslizaria e o título da borda, já lido, ficaria sem cabeçalho no fim do ciclo."""
    if marca:
        recurso, parametros = "bills/by-change-date", {"startDate": inicio_incremental(marca),
                                                       "endDate": ctx.hoje.isoformat()}
    else:
        recurso, parametros = "bills", {"startDate": ctx.inicio_janela(inicio_ciclo), "endDate": ctx.hoje.isoformat()}
    titulos = {}
    for pagina in ctx.cliente.listar(recurso, parametros):
        for titulo in pagina:
            for id_titulo in _inteiros(titulo.get("id"))[:1]:
                titulos[id_titulo] = titulo
    return titulos


# O(n) nos títulos da lista, com o hash de cada cabeçalho; os hashes de raw vêm de uma consulta só (executar).
def titulos_sem_mudanca(ctx, titulos, ids):
    """Título cujo cabeçalho é igual ao de raw e que já tem parcelas lá não precisa de detalhe. Sem changedDate
    no cabeçalho o hash não mostra alteração de parcela, e o título é lido."""
    return {id_titulo for id_titulo in ids
            if id_titulo in ctx.titulos_com_parcelas and titulos[id_titulo].get("changedDate")
            and ctx.hashes_titulos.get(str(id_titulo)) == hash_registro(filtrar("bills", titulos[id_titulo]))}


# O(p + t x s) chamadas: p páginas da lista (zero quando o ciclo já guardou a lista), t títulos que faltam no ciclo e
# s sub-recursos pedidos (1 ou 2). Memória O(T).
def titulos_rest(ctx, tarefa, marca):
    """Títulos a pagar com parcelas e rateio de obra, um título por vez (o caminho só REST não tem lote).

    A lista é lida uma vez por ciclo: a primeira execução a guarda em raw (LISTA_CICLO) junto com a primeira
    fatia, e as seguintes leem de lá. É percorrida em ordem crescente de código, a partir do último título gravado
    no ciclo. Cada título só entra no fluxo depois de lido por inteiro (em_fatias).

    Na primeira carga o cabeçalho de cada título só é gravado no fim, com a marca. O staging monta o a pagar
    a partir do cabeçalho, e com parte dos títulos mostraria um total menor que o do ERP.
    """
    retomada = ctx.retomadas.get(tarefa.endpoint)
    inicio_ciclo = retomada.iniciada_em if retomada else ctx.hoje
    cursor = retomada.ultimo_id if retomada else 0
    guardada = bool(retomada and ctx.lista_ciclo)
    titulos = dict(ctx.lista_ciclo) if guardada else _listar_titulos(ctx, marca, inicio_ciclo)
    rateio = ctx.sondagens.setdefault(RATEIO_OBRA, SondagemSubRecurso(None, ctx.hoje))
    pendentes = sorted(id_titulo for id_titulo in titulos if id_titulo > cursor)
    if marca:
        sem_mudanca = titulos_sem_mudanca(ctx, titulos, pendentes)
        pendentes = [id_titulo for id_titulo in pendentes if id_titulo not in sem_mudanca]
    # Título já em raw sem grupo de rateio foi lido com o sub-recurso suspenso; com ele de volta, falta só o rateio.
    so_rateio = sorted(ctx.titulos_sem_rateio - set(pendentes)) if marca else []
    andamento = ctx.andamento[tarefa.endpoint] = {"lidos": len(titulos) - len(pendentes), "total": len(titulos),
                                                  "unidade": "títulos"}
    if pendentes and not guardada:
        for id_titulo in sorted(titulos):
            yield LISTA_CICLO, titulos[id_titulo]

    def trabalho():
        yield from ((id_titulo, True) for id_titulo in pendentes)
        for id_titulo in so_rateio:
            if not rateio.deve_pedir():
                return
            yield id_titulo, False

    def ler(unidade):
        nonlocal cursor
        id_titulo, com_parcelas = unidade
        if not com_parcelas:
            return _rateio_do_titulo(ctx, id_titulo, rateio)
        registros = _ler_titulo(ctx, id_titulo, rateio)
        cursor = id_titulo
        andamento["lidos"] += 1
        return ([("bills", titulos[id_titulo])] if marca else []) + registros

    yield from em_fatias(trabalho(), ler, lambda: Retomada(inicio_ciclo, cursor), TITULOS_POR_FATIA)
    if not marca:
        for id_titulo in sorted(titulos):
            yield "bills", titulos[id_titulo]
    yield ESVAZIAR, LISTA_CICLO


DIAS_RODIZIO_RECEBER = 7


def titulos_receber_da_noite(ctx, marca):
    """Títulos a receber da execução, na ordem em que a cota pode acabar. Primeiro os de contrato alterado, os
    com recebimento no extrato e os avisados pelo webhook: o contrato alterado hoje não volta à lista amanhã.
    Depois os que nunca foram lidos, que voltam enquanto não forem. Por último um sétimo do resto em rodízio,
    para nenhum ficar mais de uma semana sem conferir saldo e vencimento. Sem marca o rodízio não entra, porque a
    primeira carga ainda está lendo os nunca lidos."""
    compartilhado = ctx.compartilhado
    todos = set(ctx.titulos_receber) | compartilhado.get("titulos_receber_alterados", set())
    com_motivo = todos & (compartilhado.get("titulos_receber_alterados", set())
                          | compartilhado.get("titulos_receber_movimentados", set())
                          | compartilhado.get("titulos_receber_avisados", set()))
    nunca_lidos = {t for t in todos if not ctx.titulos_receber.get(t)} - com_motivo
    rodizio = ctx.hoje.toordinal() % DIAS_RODIZIO_RECEBER
    do_rodizio = {t for t in todos if t % DIAS_RODIZIO_RECEBER == rodizio} - com_motivo - nunca_lidos if marca else set()
    return sorted(com_motivo) + sorted(nunca_lidos) + sorted(do_rodizio)


# O(c/7 + a) chamadas por noite, uma por título a receber (c contratos, a alterados ou com recebimento no dia):
# a API só devolve parcela por título. Com 300 contratos e 15 alterados, cerca de 60 chamadas; a primeira carga
# faz c. Memória O(c) nos códigos de título.
def parcelas_receber_rest(ctx, tarefa, marca):
    """Título lido sem parcela grava só o receivableBillId, para a parcela quitada que sumiu da resposta sair de raw.
    O carregador acrescenta receivableBillId a cada parcela.

    A fatia não leva ponto de retomada: título lido tem grupo em raw, e é por ele que a execução seguinte sabe
    quem ainda falta."""
    titulos = titulos_receber_da_noite(ctx, marca)
    andamento = ctx.andamento[tarefa.endpoint] = {"lidos": 0, "total": len(titulos), "unidade": "títulos"}

    def ler(titulo):
        parcelas = [(tarefa.endpoint, {**parcela_titulo, "receivableBillId": titulo})
                    for pagina in ctx.cliente.listar(f"{tarefa.recurso}/{titulo}/installments")
                    for parcela_titulo in pagina]
        andamento["lidos"] += 1
        return parcelas or [(tarefa.endpoint, {"receivableBillId": titulo})]

    yield from em_fatias(titulos, ler, lambda: None, TITULOS_POR_FATIA)


# O(o x (1 + s x p)) chamadas: o obras, s planilhas (unidades construtivas) por obra e p páginas de 200 itens.
# Cinco obras com três planilhas de até 400 itens dão cerca de 35 chamadas, uma vez por semana ou quando o
# webhook avisa mudança no orçamento.
def orcamento_rest(ctx, tarefa, marca):
    for obra in ctx.obras:
        for planilhas in ctx.cliente.listar(f"{tarefa.recurso}/{obra}/sheets"):
            for planilha in planilhas:
                if planilha.get("id") is None:
                    continue
                id_planilha = int(planilha["id"])
                for itens in ctx.cliente.listar(f"{tarefa.recurso}/{obra}/sheets/{id_planilha}/items"):
                    for item in itens:
                        yield tarefa.endpoint, {**item, "buildingId": obra, "buildingUnitId": id_planilha}


OBRAS_POR_CHAMADA = 50
DIAS_REVISAO_MEDICAO = 90


def _inicio_mes(dia):
    return dia.replace(day=1)


def centros_custo_origem(ctx):
    """Uma leitura por execução, dividida entre o mapa e as empresas das obras."""
    if "centros_custo_origem" not in ctx.compartilhado:
        ctx.compartilhado["centros_custo_origem"] = [c for pagina in ctx.cliente.listar("cost-centers") for c in pagina]
    return ctx.compartilhado["centros_custo_origem"]


def mapa_imobiliario(ctx, tarefa, marca):
    """Mês fechado só muda por lançamento retroativo; a carga diária pede de novo o mês anterior à
    marca e os seguintes, e a primeira carga pega a janela inicial inteira."""
    if marca:
        inicio = _inicio_mes(_inicio_mes(marca) - timedelta(days=1))
    else:
        inicio = _inicio_mes(ctx.hoje - timedelta(days=ctx.janela_dias))
    if not ctx.obras:
        return
    # Empreendimento sem centro de custo de mesmo código (na Verg, o 1 e o 18) faz o ERP recusar o lote inteiro
    # com 400 "Código do centro de custo/empreendimento é inválido".
    centros = {centro.get("id") for centro in centros_custo_origem(ctx)}
    obras = [obra for obra in ctx.obras if obra in centros]
    for posicao in range(0, len(obras), OBRAS_POR_CHAMADA):
        parametros = {"costCentersId": obras[posicao:posicao + OBRAS_POR_CHAMADA],
                      "startDate": inicio.isoformat(), "endDate": ctx.hoje.isoformat()}
        for pagina in ctx.cliente.listar(tarefa.recurso, parametros):
            for registro in pagina:
                yield tarefa.endpoint, registro


# O(m x u) chamadas REST para m medições e u unidades construtivas medidas: os itens só saem por
# medição e unidade. Medição é mensal por obra, então m fica na casa das dezenas por carga.
def medicoes_obra(ctx, tarefa, marca):
    """Medição em aprovação pode ser aprovada ou reprovada depois; a carga diária revê as medições
    dos últimos dias e troca o grupo de itens de cada uma, com a situação nova."""
    inicio = marca - timedelta(days=DIAS_REVISAO_MEDICAO) if marca else ctx.hoje - timedelta(days=ctx.janela_dias)
    obras = set(ctx.obras)
    parametros = {"measurementStartDate": inicio.isoformat(), "measurementEndDate": ctx.hoje.isoformat()}
    medicoes = [m for pagina in ctx.cliente.listar(tarefa.recurso, parametros) for m in pagina
                if m.get("buildingId") in obras and m.get("measurementNumber") is not None]
    for medicao in medicoes:
        obra, numero = medicao["buildingId"], medicao["measurementNumber"]
        cabecalho = {"buildingId": obra, "measurementNumber": numero, "date": medicao.get("date"),
                     "statusApproval": medicao.get("statusApproval"), "consistent": medicao.get("consistent")}
        # consulta de um objeto só, sem paginação; o cliente não tem outro método público para isso
        detalhe = ctx.cliente._get("rest", f"building-projects/{obra}/progress-logs/{numero}", {})
        for unidade in (detalhe or {}).get("buildingUnits") or []:
            if unidade.get("id") is None:
                continue
            id_unidade = int(unidade["id"])
            caminho = f"building-projects/{obra}/progress-logs/{numero}/items/{id_unidade}"
            for itens in ctx.cliente.listar(caminho):
                for item in itens:
                    yield tarefa.endpoint, {**item, **cabecalho, "buildingUnitId": id_unidade}


def inadimplencia_por_faixa(ctx, tarefa, marca):
    """Posição do dia, uma chamada Bulk por empresa. O registro final só com positionDate marca a
    leitura como completa: sem ele, um dia sem inadimplente repetiria a posição anterior no staging.

    Usuário de API sem permissão para este recurso (403 ou 404 do gateway) não tira o tenant do Bulk:
    a posição anterior fica, com a data dela, e o aviso vai para o log.
    """
    if not ctx.obras:
        return
    obras = set(ctx.obras)
    empresas = empresas_das_obras(ctx)
    posicao = ctx.hoje.isoformat()
    lidos = 0
    for empresa in empresas:
        parametros = {"companyId": empresa, "enterpriseId": sorted(obras), "dueDateLimit": posicao,
                      "correctionDate": posicao, "positionDate": posicao,
                      "includePartiallyPaidInstallments": "true"}
        try:
            for bloco in ctx.cliente.bulk(tarefa.recurso, parametros):
                for registro in bloco:
                    lidos += 1
                    yield tarefa.endpoint, {**registro, "positionDate": posicao}
        except BulkIndisponivel as erro:
            if lidos:
                raise ErroOrigem(erro.status, tarefa.recurso, "inadimplência lida só em parte") from None
            log.warning("inadimplência por faixa indisponível para o usuário de API (%s); posição anterior mantida",
                        erro.status)
            return
    yield tarefa.endpoint, {"positionDate": posicao}


def empresas_das_obras(ctx):
    """Empresas donas das obras do tenant, pelo idCompany do centro de custo. Uma leitura por execução."""
    if "empresas_das_obras" not in ctx.compartilhado:
        obras = set(ctx.obras)
        ctx.compartilhado["empresas_das_obras"] = sorted(
            {c["idCompany"] for c in centros_custo_origem(ctx)
             if c.get("id") in obras and c.get("idCompany") is not None}) if obras else []
    return ctx.compartilhado["empresas_das_obras"]


MESES_REVISAO_CONTABIL = 3
PASSAGENS_BALANCETE = (False, True)


def _somar_meses(mes, quantidade):
    indice = mes.year * 12 + mes.month - 1 + quantidade
    return date(indice // 12, indice % 12 + 1, 1)


def _fim_mes(mes):
    return _somar_meses(mes, 1) - timedelta(days=1)


def tem_conta_nova(ctx, empresa):
    """Conta que o acumulado desta execução trouxe e o histórico mensal em raw ainda não tem. O ERP cadastra a
    conta com 01/01 do ano, então lançamento retroativo nela pode cair em qualquer mês desde janeiro."""
    vistas = ctx.compartilhado.get("contas_do_acumulado", {}).get(empresa, set())
    return bool(vistas - ctx.contas_com_balancete.get(empresa, set()))


def meses_contabeis(ctx, marca, empresa, historico_inteiro=False):
    """Empresa que já tem balancete em raw revê os últimos meses a partir da marca (lançamento
    retroativo em mês aberto); empresa nova, ou primeira carga, vem desde o início contábil.
    Com conta nova a revisão volta a janeiro do ano corrente, uma vez: depois dela a conta está em raw.

    A empresa em que um ciclo interrompido parou pede o histórico inteiro: as fatias já gravadas a puseram em
    raw, e pela regra de cima os meses antigos que faltam ficariam de fora."""
    atual = _inicio_mes(ctx.hoje)
    inicio = ctx.inicio_contabil or _inicio_mes(ctx.hoje - timedelta(days=ctx.janela_dias))
    if marca and empresa in ctx.empresas_com_balancete and not historico_inteiro:
        revisao = _somar_meses(_inicio_mes(marca), -(MESES_REVISAO_CONTABIL - 1))
        if tem_conta_nova(ctx, empresa):
            revisao = min(revisao, date(ctx.hoje.year, 1, 1))
        inicio = max(inicio, revisao)
    meses = []
    while inicio <= atual:
        meses.append(inicio)
        inicio = _somar_meses(inicio, 1)
    return meses


def _rotulo_passagem(sem_zeramento):
    return "sem zeramento" if sem_zeramento else "com zeramento"


# Uma transação a cada tantos meses de empresa: 60 chamadas, duas passagens de uma página.
BALANCETES_POR_FATIA = 30
FATOR_EMPRESA = 1_000_000


def _codigo_balancete(empresa, mes):
    """Empresa e mês num inteiro que cresce na ordem em que a tarefa percorre, para caber no ponto de retomada."""
    return empresa * FATOR_EMPRESA + mes.year * 100 + mes.month


def _parametros_balancete(empresa, inicio, fim, sem_zeramento):
    return {"companyId": empresa, "initialPeriod": inicio.isoformat(), "finalPeriod": fim.isoformat(),
            "desconsiderClosingBalance": "true" if sem_zeramento else "false",
            "reportType": "CORPORATE", "onlyAccountsWithMovements": "false", "thirdParties": "false"}


def _ler_balancete(ctx, recurso, parametros, rotulo):
    """Todas as contas de uma consulta ao balancete.

    A API ignora o limit e devolve o plano inteiro numa página (sondagem de 26/11). Página maior que o limite
    pedido encerra a leitura, com ou sem count na resposta. Página seguinte que repete conta da anterior quer
    dizer que a API ignora também o offset: a consulta falha sem gravar, em vez de duplicar ou perder contas."""
    registros, vistas = [], set()
    for pagina in ctx.cliente.listar(recurso, parametros):
        contas = {r.get("account") for r in pagina if r.get("account") is not None}
        if contas & vistas:
            raise ErroOrigem(0, recurso, f"página repetida na {rotulo}: a API não pagina pelo offset e a "
                                         f"consulta não foi gravada, confira com a sondagem")
        vistas |= contas
        registros += pagina
        if len(pagina) > TAMANHO_PAGINA:
            break
    return registros


def _balancete_do_mes(ctx, tarefa, empresa, mes):
    registros = []
    for sem_zeramento in PASSAGENS_BALANCETE:
        parametros = _parametros_balancete(empresa, mes, _fim_mes(mes), sem_zeramento)
        rotulo = f"empresa {empresa}, mês {mes:%Y-%m}, {_rotulo_passagem(sem_zeramento)}"
        registros += [(tarefa.endpoint, {"companyId": empresa, **registro, "initialPeriod": mes.isoformat(),
                                         "desconsiderClosingBalance": sem_zeramento})
                      for registro in _ler_balancete(ctx, tarefa.recurso, parametros, rotulo)]
    return registros


def _empresas_do_balancete(ctx):
    return sorted(set(empresas_das_obras(ctx)) | set(ctx.empresas_contabeis))


def competencia_contabil(ctx, empresa):
    """Último dia do mês pedido no acumulado: app.empresa.competencia_fechada quando preenchida, senão o fim do
    mês anterior ao da execução. Nunca passa desse fim de mês, porque o mês corrente ainda recebe lançamento."""
    limite = _inicio_mes(ctx.hoje) - timedelta(days=1)
    fechada = ctx.competencias_fechadas.get(empresa)
    return min(fechada, limite) if fechada else limite


def _saldo_atual(registro):
    saldo = (registro.get("balances") or {}).get("current") or {}
    valor = saldo.get("value")
    if isinstance(valor, bool) or not isinstance(valor, (int, float)):
        return None
    return -valor if saldo.get("type") == "C" else valor


# O(c) nas contas da resposta.
def grupos_que_nao_fecham(registros):
    """Grupos do plano (primeiro dígito do código) em que a soma das analíticas difere da sintética de nível 1."""
    sinteticas, somas = {}, {}
    for registro in registros:
        conta = str(registro.get("account") or "")
        saldo = _saldo_atual(registro)
        if not conta or saldo is None:
            continue
        grupo = conta.split(".")[0]
        if conta == grupo:
            sinteticas[grupo] = saldo
        elif registro.get("accountType") == "ANALYTICAL":
            somas[grupo] = somas.get(grupo, 0.0) + saldo
    return sorted(g for g, saldo in sinteticas.items() if abs(somas.get(g, 0.0) - saldo) >= 0.01)


# O(e) chamadas REST, uma por empresa, e O(c) por empresa na conferência. Memória O(contas de uma empresa).
def balancete_acumulado(ctx, tarefa, marca):
    """Saldo de cada empresa do início contábil ao fim da competência, sem zeramento do resultado: as contas de
    resultado zeram todo mês e o mês isolado não dá o acumulado da DRE (decisão 0027). Relido em toda execução.

    Uma fatia por empresa: falha numa empresa não desfaz a gravada antes. O aviso de grupo que não fecha leva
    só a empresa e o grupo, porque o relatório vai para o log público do Actions."""
    inicio = ctx.inicio_contabil or INICIO_CONTABIL_PADRAO
    vistas = ctx.compartilhado.setdefault("contas_do_acumulado", {})
    pedidas = [(empresa, competencia_contabil(ctx, empresa)) for empresa in _empresas_do_balancete(ctx)]

    def ler(unidade):
        empresa, fim = unidade
        rotulo = f"empresa {empresa}, acumulado até {fim:%Y-%m}"
        contas = _ler_balancete(ctx, tarefa.recurso, _parametros_balancete(empresa, inicio, fim, True), rotulo)
        vistas[empresa] = {r.get("account") for r in contas if r.get("account") is not None}
        grupos = grupos_que_nao_fecham(contas)
        if grupos:
            ctx.avisos.append(f"{tarefa.endpoint}: empresa {empresa}, grupo {', '.join(grupos)} com soma das "
                              "analíticas diferente da sintética; confira o balancete no ERP")
        return [(tarefa.endpoint, {"companyId": empresa, **registro, "initialPeriod": inicio.isoformat(),
                                   "finalPeriod": fim.isoformat(), "desconsiderClosingBalance": True})
                for registro in contas]

    yield from em_fatias([(e, fim) for e, fim in pedidas if fim >= inicio], ler, lambda: None, 1)


# O(e x m x 2) chamadas REST: e empresas, m meses que faltam no ciclo e duas passagens, uma página cada.
# Histórico de 01/2020 a 11/2026: 166 chamadas por empresa; noite comum, com 3 meses de revisão: 6 por empresa.
# Memória O(contas de um mês, nas duas passagens).
def balancete_mensal(ctx, tarefa, marca):
    """Balancete por empresa e mês, nas duas passagens (com e sem zeramento do resultado).

    O mês de uma empresa só entra no fluxo com as duas passagens lidas, e o ponto de retomada guarda o último
    que entrou (em_fatias). A execução seguinte pula o que vem antes dele na ordem de empresa e mês. A página
    repetida para a tarefa nesse mês, sem gravá-lo (_ler_balancete).
    """
    retomada = ctx.retomadas.get(tarefa.endpoint)
    inicio_ciclo = retomada.iniciada_em if retomada else ctx.hoje
    cursor = retomada.ultimo_id if retomada else 0
    empresas = _empresas_do_balancete(ctx)
    unidades = [(empresa, mes) for empresa in empresas
                for mes in meses_contabeis(ctx, marca, empresa, historico_inteiro=empresa == cursor // FATOR_EMPRESA)]
    pendentes = [unidade for unidade in unidades if _codigo_balancete(*unidade) > cursor]
    andamento = ctx.andamento[tarefa.endpoint] = {"lidos": len(unidades) - len(pendentes), "total": len(unidades),
                                                  "unidade": "balancetes mensais"}

    def ler(unidade):
        nonlocal cursor
        registros = _balancete_do_mes(ctx, tarefa, *unidade)
        cursor = _codigo_balancete(*unidade)
        andamento["lidos"] += 1
        return registros

    yield from em_fatias(pendentes, ler, lambda: Retomada(inicio_ciclo, cursor), BALANCETES_POR_FATIA)


ESTRATEGIAS = {
    "cadastro": cadastro,
    "contratos_alterados": contratos_alterados,
    "vendas_por_obra": vendas_por_obra,
    "receber_alterados": receber_alterados,
    "pagar_alterados": pagar_alterados,
    "bulk_completo": bulk_completo,
    "extrato": extrato,
    "titulos_rest": titulos_rest,
    "parcelas_receber_rest": parcelas_receber_rest,
    "orcamento_rest": orcamento_rest,
    "mapa_imobiliario": mapa_imobiliario,
    "medicoes_obra": medicoes_obra,
    "inadimplencia_por_faixa": inadimplencia_por_faixa,
    "balancete_mensal": balancete_mensal,
    "balancete_acumulado": balancete_acumulado,
}

# Vai no lugar do endpoint no fluxo da estratégia, com o endpoint a esvaziar no lugar do registro: tudo o que o
# tenant tem nele sai de raw na transação do lote.
ESVAZIAR = object()


def hash_registro(payload):
    return hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def _valor_caminho(registro, caminho):
    valor = registro
    for parte in caminho.split("."):
        if not isinstance(valor, dict):
            return None
        valor = valor.get(parte)
    return valor


def chave_origem(endpoint, registro):
    chave = CHAVES.get(endpoint)
    if chave is None:
        return None
    valores = [_valor_caminho(registro, campo) for campo in chave.campos]
    if all(v is None for v in valores):
        return None
    return "|".join("" if v is None else str(v) for v in valores)


class LoteTarefa:
    """Filtra, calcula hash e chave de cada registro da estratégia e guarda o que está vigente.

    vigentes[(endpoint, chave)] = hashes da versão atual. Chave única fica com a última versão
    lida na execução; chave de grupo acumula todas as linhas do grupo.

    A leitura para no fim de fatia que a estratégia emitir: `parcial` fica ligado, `retomada` guarda o ponto
    que veio junto (quando veio) e o lote seguinte continua da mesma fonte.
    """

    def __init__(self, tarefa, fonte):
        self.tarefa = tarefa
        self.fonte = fonte
        self.vigentes = {}
        self.lidos = Counter()
        self.parcial = False
        self.retomada = None
        self.esvaziar = set()

    # O(n) em registros; memória O(n) só das chaves e hashes, não dos payloads.
    def registros(self):
        for endpoint, bruto in self.fonte:
            if endpoint is FIM_DE_FATIA:
                self.parcial, self.retomada = True, bruto
                return
            if endpoint is ESVAZIAR:
                self.esvaziar.add(bruto)
                continue
            payload = filtrar(endpoint, bruto)
            hash_atual = hash_registro(payload)
            chave = chave_origem(endpoint, payload)
            grupo = CHAVES[endpoint].grupo if endpoint in CHAVES else False
            if chave is None or grupo:
                self.vigentes.setdefault((endpoint, chave), set()).add(hash_atual)
            else:
                self.vigentes[(endpoint, chave)] = {hash_atual}
            self.lidos[endpoint] += 1
            yield endpoint, chave, hash_atual, json.dumps(payload, ensure_ascii=False)

    def endpoints_completos(self):
        """Só apaga o que não veio quando a leitura trouxe algo; resposta vazia não zera o cadastro."""
        if not self.tarefa.completa:
            return []
        return [e for e in self.lidos if self.lidos[e] > 0]


def em_lotes(iteravel, tamanho):
    lote = []
    for item in iteravel:
        lote.append(item)
        if len(lote) == tamanho:
            yield lote
            lote = []
    if lote:
        yield lote


class RepositorioBanco:
    """Acesso ao Postgres. A conexão vem com autocommit, então cada transaction() é uma transação real."""

    def __init__(self, conexao):
        self.conexao = conexao

    def ler_estado(self, tenant):
        with self.conexao.cursor() as cur:
            cur.execute("select endpoint, ultima_referencia from app.marca_carga where tenant_id = %s", (tenant,))
            marcas = dict(cur.fetchall())
            cur.execute("select so_rest, verificado_em from app.modo_carga where tenant_id = %s", (tenant,))
            modo = cur.fetchone()
            cur.execute("select id_origem from app.centro_custo where tenant_id = %s order by id_origem", (tenant,))
            obras = [linha[0] for linha in cur.fetchall()]
        return marcas, modo, obras

    def ler_contas_contabeis(self, tenant):
        """Contas de cada empresa que já tem balancete mensal em raw. A chave começa por companyId e account, e o
        índice (tenant_id, endpoint, chave_origem) cobre a leitura; O(n) nos registros do balancete."""
        contas = {}
        with self.conexao.cursor() as cur:
            cur.execute("select split_part(chave_origem, '|', 1), split_part(chave_origem, '|', 2) "
                        "from raw.registro where tenant_id = %s and endpoint = 'trial-balance' group by 1, 2",
                        (tenant,))
            for empresa, conta in cur.fetchall():
                if empresa and empresa.isdigit() and conta:
                    contas.setdefault(int(empresa), set()).add(conta)
        return contas

    def ler_competencias_fechadas(self, tenant):
        """Competência fechada de cada empresa. A coluna nasce na 0062; banco sem ela devolve vazio e o acumulado
        pede o mês anterior ao da execução."""
        with self.conexao.cursor() as cur:
            cur.execute("select 1 from information_schema.columns where table_schema = 'app' "
                        "and table_name = 'empresa' and column_name = 'competencia_fechada'")
            if cur.fetchone() is None:
                return {}
            cur.execute("select id_origem, competencia_fechada from app.empresa "
                        "where tenant_id = %s and competencia_fechada is not null", (tenant,))
            return dict(cur.fetchall())

    def ler_titulos_receber(self, tenant):
        """Título a receber de cada contrato em raw e se ele já foi lido alguma vez (com parcela ou só o marcador
        de título sem parcela). Duas leituras pelo índice (tenant_id, endpoint); O(c) em contratos."""
        with self.conexao.cursor() as cur:
            cur.execute("select distinct (payload->>'receivableBillId')::int from raw.registro "
                        "where tenant_id = %s and endpoint = 'sales-contracts' "
                        "and payload->>'receivableBillId' ~ '^\\d{1,9}$'", (tenant,))
            titulos = {titulo: False for (titulo,) in cur.fetchall()}
            cur.execute("select distinct chave_origem from raw.registro "
                        "where tenant_id = %s and endpoint = 'receivable-bills/installments'", (tenant,))
            for (chave,) in cur.fetchall():
                if chave and chave.isdigit():
                    titulos[int(chave)] = True
        return titulos

    def ler_empresas(self, tenant):
        """Códigos das empresas do cadastro em raw e se o extrato já foi gravado com empresa alguma vez. O exists
        para no primeiro movimento com empresa; sem nenhum, percorre o extrato do tenant, O(m), uma vez por carga."""
        with self.conexao.cursor() as cur:
            cur.execute("select chave_origem::int from raw.registro where tenant_id = %s and endpoint = 'companies' "
                        "and chave_origem ~ '^\\d{1,9}$'", (tenant,))
            empresas = {codigo for (codigo,) in cur.fetchall()}
            cur.execute("select exists (select 1 from raw.registro where tenant_id = %s "
                        "and endpoint = 'accounts-statements' and payload ? 'companyId')", (tenant,))
            return empresas, cur.fetchone()[0]

    def ler_retomadas(self, tenant):
        with self.conexao.cursor() as cur:
            cur.execute("select endpoint, iniciada_em, ultimo_id_origem from app.carga_retomada where tenant_id = %s",
                        (tenant,))
            return {endpoint: Retomada(iniciada_em, ultimo_id) for endpoint, iniciada_em, ultimo_id in cur.fetchall()}

    def ler_sub_recursos(self, tenant):
        with self.conexao.cursor() as cur:
            cur.execute("select sub_recurso, situacao, vazios_seguidos, verificado_em from app.sub_recurso_origem "
                        "where tenant_id = %s", (tenant,))
            return {nome: SubRecurso(*estado) for nome, *estado in cur.fetchall()}

    def ler_sem_sub_recurso(self, tenant, endpoint, sub_recurso):
        """Códigos em raw no endpoint que não têm nenhuma linha no grupo do sub-recurso. Uma consulta por
        execução, O(n) nos registros do endpoint; os dois lados usam o índice (tenant_id, endpoint, chave_origem)."""
        with self.conexao.cursor() as cur:
            cur.execute(
                "select distinct r.chave_origem::int from raw.registro r "
                "where r.tenant_id = %s and r.endpoint = %s and r.chave_origem ~ '^\\d{1,9}$' "
                "and not exists (select 1 from raw.registro s where s.tenant_id = r.tenant_id "
                "and s.endpoint = %s and s.chave_origem = r.chave_origem)",
                (tenant, endpoint, sub_recurso),
            )
            return {codigo for (codigo,) in cur.fetchall()}

    def ler_lista_ciclo(self, tenant):
        """Lista de títulos guardada pelo ciclo aberto, pelo índice (tenant_id, endpoint). O(T) em títulos."""
        with self.conexao.cursor() as cur:
            cur.execute("select chave_origem, payload from raw.registro where tenant_id = %s and endpoint = %s "
                        "and chave_origem ~ '^\\d{1,9}$'", (tenant, LISTA_CICLO))
            return {int(chave): payload for chave, payload in cur.fetchall()}

    def ler_titulos_em_raw(self, tenant):
        """Hash do cabeçalho de cada título a pagar em raw e quais têm grupo de parcelas. Uma consulta; o
        exists cai no índice (tenant_id, endpoint, chave_origem). O(T) em títulos."""
        with self.conexao.cursor() as cur:
            cur.execute(
                "select r.chave_origem, r.hash_registro, exists (select 1 from raw.registro p "
                "where p.tenant_id = r.tenant_id and p.endpoint = 'bills/installments' "
                "and p.chave_origem = r.chave_origem) "
                "from raw.registro r where r.tenant_id = %s and r.endpoint = 'bills' and r.chave_origem is not null",
                (tenant,),
            )
            linhas = cur.fetchall()
        return ({chave: hash_atual for chave, hash_atual, _ in linhas},
                {int(chave) for chave, _, com_parcelas in linhas if com_parcelas and chave.isdigit()})

    def gravar_pendencias(self, tenant, pendencias):
        """Troca as linhas do tenant em app.carga_pendencia (0073) pelas desta execução, numa transação: rodar de
        novo regrava o mesmo estado, e a execução que conclui tudo deixa o tenant sem linha."""
        with self.conexao.transaction(), self.conexao.cursor() as cur:
            cur.execute("delete from app.carga_pendencia where tenant_id = %s", (tenant,))
            if pendencias:
                endpoints, lidos, totais = map(list, zip(*pendencias))
                cur.execute(
                    "insert into app.carga_pendencia (tenant_id, endpoint, lidos, total) "
                    "select %s, e, l, t from unnest(%s::text[], %s::integer[], %s::integer[]) as p(e, l, t)",
                    (tenant, endpoints, lidos, totais),
                )

    def gravar_sub_recurso(self, tenant, sub_recurso, estado):
        with self.conexao.transaction(), self.conexao.cursor() as cur:
            cur.execute(
                "insert into app.sub_recurso_origem (tenant_id, sub_recurso, situacao, vazios_seguidos, verificado_em) "
                "values (%s, %s, %s, %s, %s) on conflict (tenant_id, sub_recurso) do update "
                "set situacao = excluded.situacao, vazios_seguidos = excluded.vazios_seguidos, "
                "verificado_em = excluded.verificado_em, atualizado_em = now()",
                (tenant, sub_recurso, estado.situacao, estado.vazios_seguidos, estado.verificado_em),
            )

    def consumo_do_dia(self, tenant):
        """Chamadas de saída já feitas hoje (dia de São Paulo), por sistema; desconta da cota desta execução."""
        with self.conexao.cursor() as cur:
            cur.execute("select sistema, chamadas from app.consumo_requisicoes_dia where tenant_id = %s", (tenant,))
            return dict(cur.fetchall())

    def gravar_modo(self, tenant, so_rest):
        with self.conexao.transaction(), self.conexao.cursor() as cur:
            cur.execute(
                "insert into app.modo_carga (tenant_id, so_rest, verificado_em) values (%s, %s, now()) "
                "on conflict (tenant_id) do update set so_rest = excluded.so_rest, verificado_em = now()",
                (tenant, so_rest),
            )

    def sincronizar_centros_custo(self, tenant):
        """Devolve o relatório da função e a lista de obras do tenant depois dela."""
        with self.conexao.transaction(), self.conexao.cursor() as cur:
            cur.execute("select app.sincronizar_centros_custo(%s)", (tenant,))
            resultado = cur.fetchone()[0]
            cur.execute("select id_origem from app.centro_custo where tenant_id = %s order by id_origem", (tenant,))
            obras = [linha[0] for linha in cur.fetchall()]
        return resultado, obras

    @staticmethod
    def _gravar_registros(cur, tenant, lote):
        """Grava o lote em raw e troca a versão antiga de cada chave. Roda dentro da transação de quem chama."""
        novos, substituidos = Counter(), Counter()
        cur.execute("create temp table carga_atual (endpoint text not null, chave text, hash text not null) "
                    "on commit drop")
        for bloco in em_lotes(lote.registros(), TAMANHO_LOTE):
            endpoints, chaves, hashes, payloads = map(list, zip(*bloco))
            cur.execute(
                "insert into raw.registro (tenant_id, endpoint, payload, hash_registro, chave_origem) "
                "select %s, e, p::jsonb, h, c from unnest(%s::text[], %s::text[], %s::text[], %s::text[]) "
                "as t(e, p, h, c) on conflict (tenant_id, endpoint, hash_registro) do nothing returning endpoint",
                (tenant, endpoints, payloads, hashes, chaves),
            )
            novos.update(linha[0] for linha in cur.fetchall())
        vigentes = [(e, c, h) for (e, c), hs in lote.vigentes.items() for h in hs]
        for bloco in em_lotes(vigentes, 5 * TAMANHO_LOTE):
            e, c, h = map(list, zip(*bloco))
            cur.execute("insert into carga_atual select * from unnest(%s::text[], %s::text[], %s::text[])", (e, c, h))
        cur.execute("analyze carga_atual")
        cur.execute(
            "delete from raw.registro r "
            "using (select distinct endpoint, chave from carga_atual where chave is not null) k "
            "where r.tenant_id = %s and r.endpoint = k.endpoint and r.chave_origem = k.chave "
            "and not exists (select 1 from carga_atual c where c.endpoint = r.endpoint "
            "and c.chave = r.chave_origem and c.hash = r.hash_registro) returning r.endpoint",
            (tenant,),
        )
        substituidos.update(linha[0] for linha in cur.fetchall())
        for endpoint in lote.endpoints_completos():
            cur.execute(
                "delete from raw.registro r where r.tenant_id = %s and r.endpoint = %s "
                "and not exists (select 1 from carga_atual c where c.endpoint = r.endpoint "
                "and c.hash = r.hash_registro) returning r.endpoint",
                (tenant, endpoint),
            )
            substituidos.update(linha[0] for linha in cur.fetchall())
        for endpoint in sorted(lote.esvaziar):
            cur.execute("delete from raw.registro where tenant_id = %s and endpoint = %s returning endpoint",
                        (tenant, endpoint))
            substituidos.update(linha[0] for linha in cur.fetchall())
        return novos, substituidos

    def gravar_tarefa(self, tenant, lote, nova_marca):
        """O lote parcial deixa a marca como está e grava o ponto de retomada, se a estratégia mandou um; o que
        chegou ao fim avança a marca e apaga o ponto. Tudo na transação dos registros, para o ponto nunca passar
        do que está em raw."""
        with self.conexao.transaction(), self.conexao.cursor() as cur:
            novos, substituidos = self._gravar_registros(cur, tenant, lote)
            if lote.parcial and lote.retomada is not None:
                cur.execute(
                    "insert into app.carga_retomada (tenant_id, endpoint, iniciada_em, ultimo_id_origem) "
                    "values (%s, %s, %s, %s) on conflict (tenant_id, endpoint) do update "
                    "set iniciada_em = excluded.iniciada_em, ultimo_id_origem = excluded.ultimo_id_origem, "
                    "atualizado_em = now()",
                    (tenant, lote.tarefa.endpoint, lote.retomada.iniciada_em, lote.retomada.ultimo_id),
                )
            elif not lote.parcial:
                cur.execute(
                    "insert into app.marca_carga (tenant_id, endpoint, ultima_referencia) values (%s, %s, %s) "
                    "on conflict (tenant_id, endpoint) do update "
                    "set ultima_referencia = excluded.ultima_referencia, atualizado_em = now()",
                    (tenant, lote.tarefa.endpoint, nova_marca),
                )
                cur.execute("delete from app.carga_retomada where tenant_id = %s and endpoint = %s",
                            (tenant, lote.tarefa.endpoint))
        return {e: {"lidos": lote.lidos[e], "novos": novos[e], "substituidos": substituidos[e]}
                for e in set(lote.lidos) | set(substituidos)}

    def recarregar(self, tenant):
        with self.conexao.transaction(), self.conexao.cursor() as cur:
            cur.execute("select staging.recarregar(%s)", (tenant,))
            # depois da recarga do Bulk: o REST só entra na obra que o Bulk não preencheu
            cur.execute("select staging.recarregar_financeiro_rest(%s)", (tenant,))
            cur.execute("select staging.recarregar_precos(%s)", (tenant,))
            cur.execute("select staging.recarregar_complementos(%s)", (tenant,))
        # Transação própria: um valor anômalo do balancete não desfaz o staging das obras.
        with self.conexao.transaction(), self.conexao.cursor() as cur:
            cur.execute("select staging.recarregar_contabil(%s)", (tenant,))
            # depois do contábil, que cria as empresas em app.empresa
            cur.execute("select staging.recarregar_caixa_diario(%s)", (tenant,))

    def ler_eventos_pendentes(self, tenant, origem, limite):
        with self.conexao.cursor() as cur:
            cur.execute(
                "select id, tipo_evento, ids from app.evento_origem "
                "where tenant_id = %s and origem = %s and processado_em is null order by id limit %s",
                (tenant, origem, limite),
            )
            return cur.fetchall()

    @staticmethod
    def _marcar_processados(cur, tenant, ids_eventos):
        cur.execute(
            "update app.evento_origem set processado_em = now() "
            "where tenant_id = %s and id = any(%s::bigint[]) and processado_em is null",
            (tenant, list(ids_eventos)),
        )

    def limpar_eventos_processados(self, tenant, origem, dias=None):
        with self.conexao.transaction(), self.conexao.cursor() as cur:
            cur.execute(
                "delete from app.evento_origem where tenant_id = %s and origem = %s "
                "and processado_em < now() - make_interval(days => %s)",
                (tenant, origem, dias or DIAS_RETENCAO_EVENTOS),
            )

    def marcar_processados(self, tenant, ids_eventos):
        if not ids_eventos:
            return
        with self.conexao.transaction(), self.conexao.cursor() as cur:
            self._marcar_processados(cur, tenant, ids_eventos)

    def gravar_fila(self, tenant, lote):
        """Registros reconsultados, remoções e processado_em dos eventos do grupo na mesma transação."""
        removidos = Counter()
        with self.conexao.transaction(), self.conexao.cursor() as cur:
            novos, substituidos = self._gravar_registros(cur, tenant, lote)
            remocoes = lote.remocoes_confirmadas()
            if remocoes:
                endpoints, chaves = map(list, zip(*remocoes))
                cur.execute(
                    "delete from raw.registro r using unnest(%s::text[], %s::text[]) as k(endpoint, chave) "
                    "where r.tenant_id = %s and r.endpoint = k.endpoint and r.chave_origem = k.chave "
                    "returning r.endpoint",
                    (endpoints, chaves, tenant),
                )
                removidos.update(linha[0] for linha in cur.fetchall())
            self._marcar_processados(cur, tenant, lote.ids_eventos)
        return {e: {"lidos": lote.lidos[e], "novos": novos[e], "substituidos": substituidos[e],
                    "removidos": removidos[e]}
                for e in set(lote.lidos) | set(substituidos) | set(removidos)}


# marts.ultima_carga só considera a carga feita quando esta etapa termina com sucesso.
ETAPA_STAGING = "staging"
# Linha própria em carga_execucao para a sincronização das obras. Ela roda depois de cada tarefa que revela obra:
# o empreendimento e, para centro de custo do tipo 3 ou 4, a unidade ou o contrato dele (migration 0057).
ETAPA_CENTROS_CUSTO = "centros_custo"
TAREFAS_QUE_REVELAM_OBRA = ("enterprises", "units", "sales-contracts")
# Na primeira carga a unidade e o contrato só chegam ao raw depois do cadastro de empreendimentos; a falta de obra
# se decide no contrato, a última tarefa do plano comum antes da primeira que pede dado por obra.
TAREFA_OBRAS = "sales-contracts"


class RepositorioComRegistro(RepositorioBanco):
    """RepositorioBanco que deixa uma linha em app.carga_execucao por tarefa, por grupo da fila e na
    etapa de staging, como a carga da demo. É o que main() usa; os testes em memória seguem no pai."""

    def __init__(self, conexao):
        super().__init__(conexao)
        self.registro = RegistroExecucao(conexao)

    def gravar_tarefa(self, tenant, lote, nova_marca):
        with self.registro.etapa(tenant, lote.tarefa.endpoint) as etapa:
            contagens = super().gravar_tarefa(tenant, lote, nova_marca)
            etapa.contar(contagens)
        return contagens

    def gravar_fila(self, tenant, lote):
        with self.registro.etapa(tenant, lote.tarefa.endpoint) as etapa:
            contagens = super().gravar_fila(tenant, lote)
            etapa.contar(contagens)
        return contagens

    def sincronizar_centros_custo(self, tenant):
        with self.registro.etapa(tenant, ETAPA_CENTROS_CUSTO) as etapa:
            resultado, obras = super().sincronizar_centros_custo(tenant)
            etapa.lidos, etapa.novos = resultado.get("lidas"), resultado.get("criadas")
        return resultado, obras

    def recarregar(self, tenant):
        with self.registro.etapa(tenant, ETAPA_STAGING):
            super().recarregar(tenant)


@dataclass
class Relatorio:
    linhas: list = field(default_factory=list)
    falhas: list = field(default_factory=list)
    cota_esgotada: bool = False
    caminho: str = "bulk"
    chamadas: dict = field(default_factory=dict)
    fila: dict = field(default_factory=dict)
    obras: dict = field(default_factory=dict)
    andamento: list = field(default_factory=list)
    avisos: list = field(default_factory=list)
    pendencias: list = field(default_factory=list)

    def texto(self):
        saida = [f"caminho: {self.caminho}"]
        if self.obras:
            saida.append(f"obras: {self.obras.get('criadas', 0)} criadas, {self.obras.get('atualizadas', 0)} "
                         f"atualizadas, {self.obras.get('fora_do_painel', 0)} fora do painel, "
                         f"{len(self.obras.get('ausentes_na_origem') or [])} ausentes na origem")
        if self.fila:
            saida.append(f"fila: {self.fila.get('processados', 0)} eventos processados, "
                         f"{self.fila.get('adiados', 0)} ficaram para a próxima execução")
            for endpoint, n in sorted(self.fila.get("linhas", []), key=lambda linha: linha[0]):
                saida.append(f"fila {endpoint}: {n['lidos']} lidos, {n['novos']} novos, "
                             f"{n['substituidos']} substituidos, {n['removidos']} removidos")
        for endpoint, n in sorted(self.linhas, key=lambda linha: linha[0]):
            saida.append(f"{endpoint}: {n['lidos']} lidos, {n['novos']} novos, {n['substituidos']} substituidos")
        saida += self.andamento + self.avisos
        saida += [f"falhou: {endpoint} ({motivo})" for endpoint, motivo in self.falhas]
        saida.append(f"chamadas: {self.chamadas.get('rest', 0)} REST, {self.chamadas.get('bulk', 0)} Bulk")
        if self.cota_esgotada:
            saida.append("carga interrompida: teto da cota diária atingido")
        return "\n".join(saida)


MAXIMO_EVENTOS_LIDOS = 2000
# Evento processado só serve para auditoria recente; sem limpeza a fila cresce sem fim.
DIAS_RETENCAO_EVENTOS = 30
GRUPOS_POR_TITULO = ("income", "outcome")


@dataclass(frozen=True)
class RegraEvento:
    """Como a carga trata um tipo de aviso do webhook (0016).

    `grupo` é o endpoint reconsultado por ID, ou o endpoint do plano que já relê tudo a cada
    execução. `remove` diz que o aviso é de exclusão na origem.
    """
    prefixo: str
    grupo: str
    chaves_id: tuple = ()
    remove: bool = False


# A primeira regra cujo prefixo casa vale; tipo sem regra é marcado como processado sem busca.
# Contrato cancelado continua na origem como distrato e entra no VSO, por isso só o removido sai.
REGRAS_EVENTO = (
    RegraEvento("RECEIVABLE_INSTALLMENT_REMOVED", "income", ("receivableBillId", "billId"), remove=True),
    RegraEvento("RECEIVABLE_INSTALLMENT_", "income", ("receivableBillId", "billId")),
    RegraEvento("RECEIPT_PROCESSED", "income", ("billId", "receivableBillId")),
    RegraEvento("PAYMENT_INSTALLMENT_REMOVED", "outcome", ("billId",), remove=True),
    RegraEvento("PAYMENT_INSTALLMENT_", "outcome", ("billId",)),
    RegraEvento("PAYMENT_RECEIPT_", "outcome", ("billId",)),
    RegraEvento("PAYMENT_BILL_UPDATED", "outcome", ("billId",)),
    RegraEvento("SALES_CONTRACT_REMOVED", "sales-contracts", ("salesContractId",), remove=True),
    RegraEvento("SALES_CONTRACT_", "sales-contracts", ("salesContractId",)),
    RegraEvento("UNIT_REMOVED", "units", ("unitId",), remove=True),
    RegraEvento("UNIT_", "units", ("unitId",)),
    RegraEvento("COST_CENTER_", "cost-centers"),
    RegraEvento("BUILDING_COST_ESTIMATION", "building-cost-estimation-items"),
)

# Endpoints em raw que guardam o mesmo registro do grupo; a remoção apaga de todos.
ENDPOINTS_DO_GRUPO = {"sales-contracts": ("sales-contracts", "sales")}


def regra_do_evento(tipo_evento):
    return next((r for r in REGRAS_EVENTO if tipo_evento.startswith(r.prefixo)), None)


def _inteiros(valor):
    if isinstance(valor, bool):
        return []
    if isinstance(valor, int):
        return [valor]
    if isinstance(valor, list):
        return [v for v in valor if isinstance(v, int) and not isinstance(v, bool)]
    return []


def ids_do_evento(regra, ids):
    alvos = set()
    for chave in regra.chaves_id:
        alvos.update(_inteiros(ids.get(chave)))
    return alvos


def remocoes_do_evento(regra, ids, alvos):
    """Chave em raw (a mesma de CHAVES) de cada registro que o aviso diz ter saído da origem."""
    if not regra.remove:
        return set()
    if regra.grupo in GRUPOS_POR_TITULO:
        parcela = _inteiros(ids.get("installmentId"))
        if len(alvos) != 1 or len(parcela) != 1:
            return set()
        return {(regra.grupo, f"{next(iter(alvos))}|{parcela[0]}")}
    return {(regra.grupo, str(alvo)) for alvo in alvos}


def _buscar_por_titulos(ctx, recurso, endpoint, titulos, parametros):
    ordenados = sorted(titulos)
    for inicio in range(0, len(ordenados), TITULOS_POR_CHAMADA):
        lote = ordenados[inicio:inicio + TITULOS_POR_CHAMADA]
        for bloco in ctx.cliente.bulk(recurso, {"billsIds": lote, **parametros}):
            for registro in bloco:
                yield endpoint, registro


def receber_da_fila(ctx, titulos):
    yield from _buscar_por_titulos(ctx, "income/by-bills", "income", titulos, {})


def pagar_da_fila(ctx, titulos):
    if not ctx.indexador_correcao:
        raise ValueError("ORIGEM_INDEXADOR_CORRECAO vazio; o a pagar exige indexador de correção")
    correcao = {"correctionIndexerId": ctx.indexador_correcao, "correctionDate": ctx.hoje.isoformat()}
    yield from _buscar_por_titulos(ctx, "outcome/by-bills", "outcome", titulos, correcao)


# Uma chamada por ID: a API não consulta contrato nem unidade em lote. O teto da fila limita o total.
def _buscar_um_a_um(ctx, recurso, ids):
    for id_registro in sorted(ids):
        # o cliente só expõe listagem paginada; _get devolve o objeto, ou None no 404
        resposta = ctx.cliente._get("rest", f"{recurso}/{id_registro}", {})
        if isinstance(resposta, dict):
            yield recurso, resposta


def contratos_da_fila(ctx, ids):
    # a obra do contrato alterado entra na lista do Bulk de vendas, que é o que o staging lê
    obras = ctx.compartilhado.setdefault("obras_venda_alterada", set())
    for endpoint, contrato in _buscar_um_a_um(ctx, "sales-contracts", ids):
        obras.add(contrato.get("enterpriseId"))
        yield endpoint, contrato


def unidades_da_fila(ctx, ids):
    yield from _buscar_um_a_um(ctx, "units", ids)


BUSCAS_FILA = {
    "income": receber_da_fila,
    "outcome": pagar_da_fila,
    "sales-contracts": contratos_da_fila,
    "units": unidades_da_fila,
}


def _custo_chamadas(grupo, quantidade):
    if grupo in GRUPOS_POR_TITULO:
        return "bulk", -(-quantidade // TITULOS_POR_CHAMADA)
    return "rest", quantidade


@dataclass
class PlanoFila:
    alvos: dict = field(default_factory=dict)
    remocoes: dict = field(default_factory=dict)
    eventos: dict = field(default_factory=dict)
    cobertos: dict = field(default_factory=dict)
    sem_busca: list = field(default_factory=list)
    titulos_receber: set = field(default_factory=set)
    adiados: int = 0


# O(E·k) para E eventos lidos e k IDs por evento (no máximo 10 chaves de 100). Nenhuma consulta
# por evento; os eventos entram por ordem de chegada até o teto de chamadas da execução.
def planejar_fila(eventos, usar_bulk, limites):
    plano = PlanoFila()
    gasto = {"rest": 0, "bulk": 0}
    for posicao, (id_evento, tipo_evento, ids) in enumerate(eventos):
        ids = ids if isinstance(ids, dict) else {}
        regra = regra_do_evento(tipo_evento or "")
        if regra is None:
            plano.sem_busca.append(id_evento)
            continue
        grupo = regra.grupo
        if grupo in GRUPOS_POR_TITULO and not usar_bulk:
            # Só REST: o a pagar vem de bills/by-change-date no plano; o título a receber avisado entra na
            # releitura de parcelas da noite.
            if grupo == "outcome":
                plano.cobertos.setdefault("bills", []).append(id_evento)
            else:
                plano.cobertos.setdefault("receivable-bills/installments", []).append(id_evento)
                plano.titulos_receber.update(ids_do_evento(regra, ids))
            continue
        if grupo not in BUSCAS_FILA:
            plano.cobertos.setdefault(grupo, []).append(id_evento)
            continue
        novos = ids_do_evento(regra, ids)
        if not novos:
            plano.sem_busca.append(id_evento)
            continue
        atuais = plano.alvos.get(grupo, set())
        tipo_chamada, antes = _custo_chamadas(grupo, len(atuais))
        _, depois = _custo_chamadas(grupo, len(atuais | novos))
        if gasto[tipo_chamada] - antes + depois > limites[tipo_chamada]:
            plano.adiados = len(eventos) - posicao
            break
        gasto[tipo_chamada] += depois - antes
        plano.alvos[grupo] = atuais | novos
        plano.remocoes.setdefault(grupo, set()).update(remocoes_do_evento(regra, ids, novos))
        plano.eventos.setdefault(grupo, []).append(id_evento)
    return plano


class LoteFila(LoteTarefa):
    def __init__(self, grupo, fonte, remocoes, ids_eventos):
        super().__init__(Tarefa(f"fila:{grupo}", "fila", grupo), fonte)
        self.grupo = grupo
        self.remocoes = remocoes
        self.ids_eventos = sorted(ids_eventos)

    def remocoes_confirmadas(self):
        """Aviso de remoção só apaga o que a reconsulta não trouxe de volta, em todo endpoint do grupo."""
        confirmadas = set()
        for endpoint, chave in self.remocoes:
            if (endpoint, chave) in self.vigentes:
                continue
            for destino in ENDPOINTS_DO_GRUPO.get(endpoint, (endpoint,)):
                confirmadas.add((destino, chave))
        return sorted(confirmadas)


def consumir_fila(ctx, fila, tenant, usar_bulk, limites, relatorio):
    """Reconsulta os IDs avisados pelo webhook antes da carga incremental.

    Cada grupo grava numa transação que também marca os eventos dele como processados; se a
    busca falhar, os eventos ficam pendentes para a próxima execução.
    """
    try:
        eventos = fila.ler_eventos_pendentes(tenant, "erp", MAXIMO_EVENTOS_LIDOS)
    except Exception as erro:
        # sem a fila, a carga incremental ainda cobre o dia; o evento espera a próxima execução
        log.error("fila: leitura falhou: %s", type(erro).__name__)
        relatorio.falhas.append(("fila", type(erro).__name__))
        return None
    if not eventos:
        return None
    plano = planejar_fila(eventos, usar_bulk, limites)
    processados = 0
    linhas = []
    try:
        fila.marcar_processados(tenant, plano.sem_busca)
        processados += len(plano.sem_busca)
    except Exception as erro:
        log.error("fila: marcar eventos sem busca falhou: %s", type(erro).__name__)
        relatorio.falhas.append(("fila", type(erro).__name__))
    for grupo, busca in BUSCAS_FILA.items():
        if grupo not in plano.eventos:
            continue
        lote = LoteFila(grupo, busca(ctx, plano.alvos[grupo]), plano.remocoes.get(grupo, set()), plano.eventos[grupo])
        try:
            contagens = fila.gravar_fila(tenant, lote)
        except CotaEsgotada:
            relatorio.cota_esgotada = True
            relatorio.falhas.append((f"fila:{grupo}", "cota diária"))
            break
        except BulkIndisponivel:
            # o plano descobre o pacote sem Bulk e troca de caminho; o evento espera a próxima execução
            log.warning("fila: Bulk indisponível para %s; eventos ficam pendentes", grupo)
            continue
        except (ErroOrigem, EndpointSemLista, ValueError) as erro:
            log.error("fila:%s falhou: %s", grupo, erro)
            relatorio.falhas.append((f"fila:{grupo}", str(erro)))
            continue
        except Exception as erro:
            log.error("fila:%s falhou no banco: %s", grupo, type(erro).__name__)
            relatorio.falhas.append((f"fila:{grupo}", type(erro).__name__))
            continue
        ctx.concluidas.add(f"fila:{grupo}")
        processados += len(lote.ids_eventos)
        linhas.extend(contagens.items())
    adiados = plano.adiados
    if len(eventos) == MAXIMO_EVENTOS_LIDOS:
        log.info("fila: leitura chegou a %s eventos; o restante fica para a próxima execução", MAXIMO_EVENTOS_LIDOS)
    relatorio.fila = {"processados": processados, "adiados": adiados, "linhas": linhas}
    return plano


def marcar_cobertos(fila, tenant, plano, concluidas, tentadas, relatorio):
    """Evento de tipo que o plano relê inteiro sai da fila quando o endpoint do plano foi gravado,
    ou quando o endpoint não está no caminho deste tenant (não há o que reler)."""
    if plano is None or relatorio.cota_esgotada:
        return
    ids = [i for endpoint, lista in plano.cobertos.items()
           if endpoint in concluidas or endpoint not in tentadas for i in lista]
    try:
        fila.marcar_processados(tenant, ids)
    except Exception as erro:
        log.error("fila: marcar eventos cobertos falhou: %s", type(erro).__name__)
        relatorio.falhas.append(("fila", type(erro).__name__))
        return
    total = sum(len(lista) for lista in plano.cobertos.values())
    relatorio.fila["processados"] = relatorio.fila.get("processados", 0) + len(ids)
    relatorio.fila["adiados"] = relatorio.fila.get("adiados", 0) + total - len(ids)


def ordenar_pela_marca(plano, marcas):
    """Tarefas do plano comum na ordem fixa; as demais pela marca mais antiga primeiro.

    A cota esgotada desfaz a tarefa sem avançar a marca. Com ordem fixa, a mesma tarefa falharia todo
    dia e as de trás nunca rodariam; pela marca, quem ficou sem carga vai para a frente na execução
    seguinte. O(T log T) em tarefas.

    O balancete mensal vem antes das demais: todo o realizado do painel sai da contabilidade, e o ciclo dos
    títulos de um cliente grande leva dias. Fora a primeira carga, ele custa poucas chamadas por empresa
    (os meses de revisão), e a retomada guarda o ponto quando a cota corta o histórico no meio. O extrato vem
    antes dele pelo mesmo motivo (TAREFAS_PRIORITARIAS).
    """
    comuns = [t for t in plano if t in PLANO_COMUM]
    contabeis = [t for t in plano if t in PLANO_CONTABIL]
    prioritarias = [t for t in plano if t.endpoint in TAREFAS_PRIORITARIAS]
    demais = [t for t in plano if t not in PLANO_COMUM and t not in PLANO_CONTABIL and t not in prioritarias]
    demais.sort(key=lambda t: (marcas.get(t.endpoint) is not None, marcas.get(t.endpoint) or date.min))
    return comuns + prioritarias + contabeis + demais


# Recursos que completam o painel sem sustentar a folha de conferência: o mapa imobiliário (DRE de viabilidade)
# e as medições. Sem permissão para eles, a carga avisa e segue; não é falha do pedido nem fica pendente, senão a
# agenda (0077) pediria a mesma tarefa todo dia até alguém liberar o recurso no ERP.
TAREFAS_COMPLEMENTARES = ("real-estate-map", "building-projects/progress-logs/items")


def recurso_nao_liberado(tarefa, erro):
    return tarefa.endpoint in TAREFAS_COMPLEMENTARES and isinstance(erro, ErroOrigem) and erro.status == 403


# O usuário de API do cliente vem com recursos liberados um a um; 403 num endpoint não para a carga dos outros.
def motivo_falha(erro):
    if isinstance(erro, ErroOrigem) and erro.status == 403:
        return f"sem permissão para {erro.caminho}: libere o recurso para o usuário de API no ERP"
    return str(erro)


def releitura_adiada(tarefa, marca, hoje, avisados, ciclo_aberto=False):
    """Tarefa com intervalo lida há menos dias que ele fica para outra noite, sem mexer na marca. Com ciclo longo
    aberto, cadastro e medição do plano comum lidos hoje ou ontem também ficam. Aviso do webhook para o que a
    tarefa carrega faz a releitura sair na hora."""
    if marca is None:
        return False
    if tarefa.endpoint in avisados or EVENTO_DA_TAREFA_REST.get(tarefa.endpoint) in avisados:
        return False
    if tarefa.intervalo_dias:
        return (hoje - marca).days < tarefa.intervalo_dias
    if ciclo_aberto and tarefa in PLANO_COMUM and tarefa.estrategia in ESTRATEGIAS_POUPADAS_NO_CICLO:
        return (hoje - marca).days < DIAS_RELEITURA_COM_CICLO
    return False


def _com_evento_equivalente(endpoints):
    return set(endpoints) | {EVENTO_DA_TAREFA_REST[e] for e in endpoints if e in EVENTO_DA_TAREFA_REST}


def _usar_bulk(modo, hoje, reverificar_dias):
    if not modo or not modo[0]:
        return True
    return (hoje - modo[1].date()).days >= reverificar_dias


def sincronizar_obras(ctx, repositorio, tenant, relatorio):
    """Com os empreendimentos em raw, app.centro_custo ganha as obras novas e as tarefas seguintes já pedem
    dado delas. Falha aqui não derruba a carga: as obras que já existiam seguem valendo."""
    try:
        resultado, ctx.obras = repositorio.sincronizar_centros_custo(tenant)
    except Exception as erro:
        log.error("sincronização das obras falhou: %s", type(erro).__name__)
        relatorio.falhas.append((ETAPA_CENTROS_CUSTO, type(erro).__name__))
        return
    # As criadas e atualizadas somam as passagens da mesma carga; o resto vale o da última.
    anteriores = relatorio.obras
    relatorio.obras = {**resultado, **{chave: anteriores.get(chave, 0) + resultado.get(chave, 0)
                                      for chave in ("criadas", "atualizadas")}}
    ausentes = resultado.get("ausentes_na_origem") or []
    if ausentes:
        log.warning("%d obra(s) de app.centro_custo não vieram mais do ERP e seguem no painel: %s",
                    len(ausentes), ", ".join(str(o) for o in ausentes))


def _sem_obras(tarefa, ctx, relatorio):
    """Sem obra nenhuma o plano para: as tarefas por obra gravariam vazio e avançariam a marca, e a noite
    seguinte pediria só o que mudou desde então."""
    if tarefa.endpoint != TAREFA_OBRAS or ctx.obras:
        return False
    log.error("nenhuma obra em app.centro_custo depois de empreendimentos, unidades e contratos; a carga para aqui")
    relatorio.falhas.append((ETAPA_CENTROS_CUSTO, "sem obra"))
    return True


def gravar_em_fatias(repositorio, tenant, tarefa, fonte, nova_marca, contagens):
    """Uma transação por fatia da estratégia; a que não emite fim de fatia grava tudo numa só.
    As contagens somam em `contagens`, que fica com o que já foi gravado quando uma fatia adiante falha."""
    while True:
        lote = LoteTarefa(tarefa, fonte)
        for endpoint, n in repositorio.gravar_tarefa(tenant, lote, nova_marca).items():
            soma = contagens.setdefault(endpoint, {"lidos": 0, "novos": 0, "substituidos": 0})
            for chave in soma:
                soma[chave] += n[chave]
        if not lote.parcial:
            return


AVISO_SUSPENSO = (f"suspenso depois de {VAZIOS_PARA_SUSPENDER} títulos seguidos sem ele; a carga confere de novo em "
                  f"{DIAS_REVERIFICAR_SUB_RECURSO} dias (para voltar antes, ver docs/operacao/cliente-novo.md)")
AVISO_VOLTOU = "a base passou a usar; os títulos lidos sem ele são relidos nas próximas execuções"


def gravar_sondagens(ctx, repositorio, tenant, relatorio):
    """A contagem vai ao banco fora da transação dos registros: perdida numa queda, a carga conta de novo."""
    for sub_recurso, sondagem in ctx.sondagens.items():
        if not sondagem.mudou():
            continue
        try:
            repositorio.gravar_sub_recurso(tenant, sub_recurso, sondagem.estado)
        except Exception as erro:
            log.error("situação de %s não gravada: %s", sub_recurso, type(erro).__name__)
            relatorio.falhas.append((sub_recurso, type(erro).__name__))
            continue
        if sondagem.suspendeu():
            relatorio.avisos.append(f"{sub_recurso}: {AVISO_SUSPENSO}")
        elif sondagem.voltou():
            relatorio.avisos.append(f"{sub_recurso}: {AVISO_VOLTOU}")


# O(T) nas tarefas do plano.
def pendencias_da_execucao(plano, tentadas, concluidas, na_fila, andamento):
    """Tarefa do plano que foi tentada e não concluiu, ou que ficou na fila, com lidos e total quando a tarefa os
    conhece. A ordem é a do plano."""
    restantes = {t.endpoint for t in na_fila}
    pendentes = []
    for tarefa in plano:
        endpoint = tarefa.endpoint
        if endpoint in concluidas or (endpoint not in tentadas and endpoint not in restantes):
            continue
        n = andamento.get(endpoint) or {}
        pendentes.append((endpoint, n.get("lidos"), n.get("total")))
    return pendentes


def gravar_pendencias(repositorio, tenant, pendencias, relatorio):
    relatorio.pendencias = pendencias
    try:
        repositorio.gravar_pendencias(tenant, pendencias)
    except Exception as erro:
        log.error("pendência da carga não gravada: %s", type(erro).__name__)
        relatorio.falhas.append(("pendencia", type(erro).__name__))


def anotar_andamento(ctx, relatorio):
    for endpoint, n in sorted(ctx.andamento.items()):
        if endpoint not in ctx.concluidas:
            relatorio.andamento.append(f"{endpoint}: {n['lidos']} de {n['total']} {n['unidade']} lidos no ciclo; "
                                       "continua na próxima execução")


# O(T) tarefas; cada tarefa é O(n) nos registros dela.
def executar(cliente, repositorio, tenant, hoje, **opcoes):
    reverificar_dias = opcoes.pop("reverificar_bulk_dias", 30)
    fila_eventos = opcoes.pop("fila_eventos", None)
    limites_fila = {"rest": opcoes.pop("limite_fila_rest", 100), "bulk": opcoes.pop("limite_fila_bulk", 4)}
    # Pedido e registro de requisições só existem na carga real; em memória os dois são nulos.
    acompanhamento = opcoes.pop("acompanhamento", None) or SemAcompanhamento()
    registro = opcoes.pop("registro_requisicoes", None)

    def gravar_requisicoes():
        if registro is not None:
            registro.gravar()

    marcas, modo, obras = repositorio.ler_estado(tenant)
    ctx = Contexto(cliente=cliente, hoje=hoje, obras=obras, **opcoes)
    ctx.contas_com_balancete = repositorio.ler_contas_contabeis(tenant)
    ctx.empresas_com_balancete = set(ctx.contas_com_balancete)
    ctx.competencias_fechadas = repositorio.ler_competencias_fechadas(tenant)
    ctx.titulos_receber = repositorio.ler_titulos_receber(tenant)
    ctx.empresas, ctx.extrato_com_empresa = repositorio.ler_empresas(tenant)
    ctx.retomadas = repositorio.ler_retomadas(tenant)
    ciclo_aberto = bool(ctx.retomadas)
    if "bills" in ctx.retomadas:
        ctx.lista_ciclo = repositorio.ler_lista_ciclo(tenant)
        # Andamento do ciclo antes da tarefa rodar: a cota que acaba antes dela não apaga o "458 de 4.612" da pendência.
        if ctx.lista_ciclo:
            cursor = ctx.retomadas["bills"].ultimo_id
            ctx.andamento["bills"] = {"lidos": sum(1 for i in ctx.lista_ciclo if i <= cursor),
                                      "total": len(ctx.lista_ciclo), "unidade": "títulos"}
    if marcas.get("bills") is not None:
        ctx.hashes_titulos, ctx.titulos_com_parcelas = repositorio.ler_titulos_em_raw(tenant)
    ctx.sondagens = {nome: SondagemSubRecurso(estado, hoje)
                     for nome, estado in repositorio.ler_sub_recursos(tenant).items()}
    if ctx.sondagens.get(RATEIO_OBRA) is None or ctx.sondagens[RATEIO_OBRA].deve_pedir():
        ctx.titulos_sem_rateio = repositorio.ler_sem_sub_recurso(tenant, "bills", RATEIO_OBRA)
    usar_bulk = _usar_bulk(modo, hoje, reverificar_dias)
    relatorio = Relatorio(caminho="bulk" if usar_bulk else "so_rest")
    plano = PLANO_BULK if usar_bulk else PLANO_SO_REST
    # Etapas do pedido: fila do webhook (quando há), cada tarefa do plano e o staging.
    acompanhamento.iniciar(len(plano) + (2 if fila_eventos is not None else 1))
    plano_fila = None
    if fila_eventos is not None:
        acompanhamento.etapa("fila", len(plano) + 1)
        plano_fila = consumir_fila(ctx, fila_eventos, tenant, usar_bulk, limites_fila, relatorio)
        gravar_requisicoes()
        acompanhamento.tarefa_concluida()
    avisados = set(plano_fila.cobertos) if plano_fila else set()
    if plano_fila:
        ctx.compartilhado["titulos_receber_avisados"] = set(plano_fila.titulos_receber)
    fila = ordenar_pela_marca(plano, marcas)
    na_fila = []
    if relatorio.cota_esgotada:
        na_fila, fila = fila, []
    tentadas = set()
    sem_permissao = set()
    bulk_respondeu = False

    def adiada(tarefa):
        return releitura_adiada(tarefa, marcas.get(tarefa.endpoint), hoje, avisados, ciclo_aberto)

    while fila:
        tarefa = fila.pop(0)
        if adiada(tarefa):
            acompanhamento.tarefa_concluida()
            continue
        tentadas.add(tarefa.endpoint)
        acompanhamento.etapa(tarefa.endpoint, len(fila) + 1)
        contagens = {}
        retomada = ctx.retomadas.get(tarefa.endpoint)
        try:
            fonte = ESTRATEGIAS[tarefa.estrategia](ctx, tarefa, marcas.get(tarefa.endpoint))
            # O ciclo que atravessou dias fecha com a marca do dia em que começou.
            gravar_em_fatias(repositorio, tenant, tarefa, fonte, retomada.iniciada_em if retomada else hoje, contagens)
        except BulkIndisponivel:
            log.warning("Bulk indisponível para o tenant; seguindo pelo caminho só REST")
            repositorio.gravar_modo(tenant, True)
            relatorio.caminho = "so_rest"
            usar_bulk = False
            plano = PLANO_SO_REST
            fila = [t for t in ordenar_pela_marca(PLANO_SO_REST, marcas) if t.endpoint not in tentadas]
            continue
        except CotaEsgotada:
            relatorio.cota_esgotada = True
            relatorio.falhas.append((tarefa.endpoint, "cota diária"))
            marca = marcas.get(tarefa.endpoint)
            if contagens:
                log.info("%s parou na cota com o que leu gravado; continua na próxima execução", tarefa.endpoint)
            elif marca is None or (hoje - marca).days >= 2:
                # Sem carga há mais de um dia: a cota configurada não cabe no plano do tenant.
                log.warning("%s sem carga desde %s por cota diária; confira ORIGEM_COTA_DIARIA e "
                            "ORIGEM_COTA_DIARIA_BULK contra o pacote do cliente",
                            tarefa.endpoint, marca.isoformat() if marca else "a primeira execução")
            na_fila = fila
            break
        except (ErroOrigem, EndpointSemLista, ValueError) as erro:
            motivo = motivo_falha(erro)
            if recurso_nao_liberado(tarefa, erro):
                log.warning("%s: %s", tarefa.endpoint, motivo)
                relatorio.avisos.append(f"{tarefa.endpoint}: {motivo}")
                sem_permissao.add(tarefa.endpoint)
                continue
            log.error("%s falhou: %s", tarefa.endpoint, motivo)
            relatorio.falhas.append((tarefa.endpoint, motivo))
            if _sem_obras(tarefa, ctx, relatorio):
                na_fila = fila
                break
            continue
        except Exception as erro:
            # erro do banco pode trazer valor de linha no detalhe; o log leva só o tipo
            log.error("%s falhou no banco: %s", tarefa.endpoint, type(erro).__name__)
            relatorio.falhas.append((tarefa.endpoint, type(erro).__name__))
            if _sem_obras(tarefa, ctx, relatorio):
                na_fila = fila
                break
            continue
        finally:
            # Vale também para os continue e break de cima: a tarefa conta como passada e o buffer vai ao banco.
            # As contagens entram mesmo na falha: fatia gravada antes dela continua em raw.
            relatorio.linhas.extend(contagens.items())
            gravar_requisicoes()
            acompanhamento.tarefa_concluida()
        ctx.concluidas.add(tarefa.endpoint)
        if tarefa.endpoint in TAREFAS_QUE_REVELAM_OBRA:
            sincronizar_obras(ctx, repositorio, tenant, relatorio)
            if _sem_obras(tarefa, ctx, relatorio):
                na_fila = fila
                break
        if tarefa in PLANO_BULK and tarefa not in PLANO_SO_REST:
            bulk_respondeu = True
    gravar_sondagens(ctx, repositorio, tenant, relatorio)
    anotar_andamento(ctx, relatorio)
    relatorio.avisos += ctx.avisos
    if usar_bulk and bulk_respondeu and modo and modo[0]:
        repositorio.gravar_modo(tenant, False)
    if fila_eventos is not None:
        marcar_cobertos(fila_eventos, tenant, plano_fila, _com_evento_equivalente(ctx.concluidas),
                        _com_evento_equivalente(tentadas), relatorio)
    na_fila = [t for t in na_fila if not adiada(t)]
    gravar_pendencias(repositorio, tenant, pendencias_da_execucao(plano, tentadas - sem_permissao, ctx.concluidas,
                                                                   na_fila, ctx.andamento), relatorio)
    if ctx.concluidas:
        acompanhamento.etapa(ETAPA_STAGING, 0)
        try:
            repositorio.recarregar(tenant)
        except Exception as erro:
            log.error("recarga do staging falhou: %s", type(erro).__name__)
            relatorio.falhas.append(("staging", type(erro).__name__))
    acompanhamento.tarefa_concluida()
    gravar_requisicoes()
    relatorio.chamadas = dict(cliente.chamadas)
    return relatorio


def parou_so_pela_cota(relatorio):
    """A cota acabou e nada mais falhou: o ciclo continua no pedido de amanhã, e não é falha do pedido."""
    return relatorio.cota_esgotada and all(motivo == "cota diária" for _, motivo in relatorio.falhas)


def resumo_parcial(relatorio):
    """Quanto falta, por tarefa que sabe o total, e quantas tarefas ainda nem andaram."""
    partes, sem_total = ["carga parcial pela cota diária"], 0
    for endpoint, lidos, total in relatorio.pendencias:
        if total is None or lidos is None:
            sem_total += 1
        else:
            partes.append(f"{endpoint}: faltam {total - lidos} de {total}")
    if sem_total:
        partes.append(f"mais {sem_total} tarefa(s) por fazer")
    return "; ".join(partes + ["continua no pedido de amanhã"])[:200]


def resumo_do_pedido(relatorio):
    """Texto curto do fim do pedido: só nomes de etapas, nunca a mensagem da API nem do banco."""
    if relatorio.cota_esgotada:
        return "; ".join(["cota diária esgotada"] + relatorio.andamento)[:200]
    if relatorio.falhas:
        return ("falhou em: " + ", ".join(sorted({endpoint for endpoint, _ in relatorio.falhas})))[:200]
    return None


def opcoes_de_ambiente(ambiente=None):
    return opcoes_so_do_ambiente(os.environ if ambiente is None else ambiente)


class BaseDeOutroCliente(ValueError):
    pass


def conta_da_credencial(credencial):
    """Conta do ERP que a credencial alcança: o último trecho da URL no basic, o tenant no OAuth."""
    if credencial.autenticacao == "oauth":
        return credencial.tenant_oauth.strip().lower()
    return urllib.parse.urlsplit(credencial.url_base).path.rstrip("/").rsplit("/", 1)[-1].strip().lower()


def conferir_conta_do_tenant(conexao, tenant, credencial):
    """Recusa antes da primeira chamada quando a credencial do Environment é de outra base do ERP.

    Sem isso, um secret trocado grava a base de um cliente no tenant de outro, e os endpoints completos apagam
    o que o tenant certo tinha.
    """
    linha = conexao.execute("select conta_origem from app.tenant where id = %s", (tenant,)).fetchone()
    esperada = (linha[0] or "").strip().lower() if linha else ""
    if not esperada or conta_da_credencial(credencial) != esperada:
        raise BaseDeOutroCliente("a credencial do ERP não é da conta deste tenant; confira o Environment")


def configuracao_do_tenant(conexao, tenant, ambiente):
    """Configuração do banco, com o ambiente por cima só quando ORIGEM_SOBRESCREVER_CONFIGURACAO está ligada."""
    configuracao, aplicadas, ignoradas = sobrescrever_pelo_ambiente(ler_configuracao(conexao, tenant), ambiente)
    if aplicadas:
        log.warning("configuração do banco sobrescrita pelo ambiente: %s", ", ".join(aplicadas))
    if ignoradas:
        log.warning("variáveis ignoradas, vale o que está em app.origem_configuracao: %s "
                    "(para sobrescrever em teste local, exporte %s=1)", ", ".join(ignoradas), CHAVE_SOBRESCRITA)
    return configuracao


def main():
    import psycopg
    from dotenv import load_dotenv

    load_dotenv(RAIZ / ".env")
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    parser = argparse.ArgumentParser()
    parser.add_argument("--tenant", default=os.environ.get("TENANT_ID"))
    parser.add_argument("--pedido", type=int, default=None,
                        help="id do pedido em app.carga_pedido que esta execução atende (controlador)")
    args = parser.parse_args()
    if not args.tenant or not os.environ.get("DATABASE_URL"):
        sys.exit("Informe TENANT_ID (ou --tenant) e DATABASE_URL no .env")
    # O batimento sai durante as chamadas à API, com a transação da fatia aberta na conexão dos dados. Na mesma
    # conexão o controlador só o veria no commit, e um batimento que falhasse abortaria a fatia.
    with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as conexao, \
            psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as conexao_pedido:
        acompanhamento = AcompanhamentoPedido(conexao_pedido, args.pedido) if args.pedido else SemAcompanhamento()
        registro = RegistroRequisicoes(conexao_pedido, args.tenant, args.pedido, ao_anotar=acompanhamento.batimento)
        try:
            credencial = ConfiguracaoOrigem.de_ambiente()
            conferir_conta_do_tenant(conexao, args.tenant, credencial)
            configuracao = configuracao_do_tenant(conexao, args.tenant, os.environ)
        except (SemConfiguracao, ValueError) as erro:
            # Só a classe no pedido; a mensagem cita a variável que falta, nunca o valor nem o tenant.
            acompanhamento.concluir(f"carga não começou: {type(erro).__name__}")
            sys.exit(str(erro))
        repositorio = RepositorioComRegistro(conexao)
        limites = cota_restante(configuracao.limites, repositorio.consumo_do_dia(args.tenant))
        cliente = ClienteOrigem(replace(credencial, **limites), anotar=registro.anotar)
        try:
            relatorio = executar(cliente, repositorio, args.tenant, hoje_origem(), fila_eventos=repositorio,
                                 acompanhamento=acompanhamento, registro_requisicoes=registro,
                                 **configuracao.opcoes)
        except BaseException as erro:
            registro.gravar()
            if getattr(erro, "sqlstate", None) == "P0001" and "pedido" in str(erro):
                # O controlador expirou o pedido no meio da carga: parar é o seguro, e não é defeito do código.
                log.error("pedido %s foi fechado pelo controlador durante a carga; a carga para aqui", args.pedido)
                sys.exit(1)
            acompanhamento.concluir(f"carga interrompida: {type(erro).__name__}")
            # O log do Actions é público: o traceback do banco pode trazer a linha recusada com dado do cliente.
            log.error("carga interrompida: %s", type(erro).__name__)
            sys.exit(1)
        repositorio.limpar_eventos_processados(args.tenant, "erp")
        so_cota = parou_so_pela_cota(relatorio)
        if so_cota:
            acompanhamento.concluir_parcial(resumo_parcial(relatorio))
        else:
            acompanhamento.concluir(resumo_do_pedido(relatorio))
    print(relatorio.texto())
    print(f"requisições registradas: {registro.gravadas}"
          + (f", {registro.descartadas} descartadas" if registro.descartadas else ""))
    # Cota esgotada sozinha não é falha: a agenda cria o pedido de amanhã (0077) e o job não abre issue.
    if relatorio.falhas and not so_cota:
        sys.exit(1)


if __name__ == "__main__":
    main()
