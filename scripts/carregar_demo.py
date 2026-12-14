"""Le os JSON de dados/ e grava em raw.registro, depois recarrega o staging.

Na demo a fonte e o JSON; no MVP a carga vem de carregar_origem.py e carregar_crm.py, que
chamam a API e gravam no mesmo formato. Os arquivos de dados/complementos e dados/crm sao
opcionais: sem eles a demo carrega como antes e as recargas deles nao rodam. Cada endpoint
e o staging deixam uma linha em app.carga_execucao, que alimenta a data da ultima carga.
O estudo de viabilidade de dados/viabilidade nao e dado do ERP: vai direto para as tabelas
de app, so para obra que ainda nao tem estudo. O mapa de conta contabil para linha da DRE
tambem nao e: com complementos, a carga grava o da demo. Depois deles a carga guarda a posicao
da DRE do mes corrente e, so na demo, os onze meses anteriores a partir dos fatores de
historico_demo.
A pasta dados/contabil (empresas e balancete mensal das SPEs) tambem e opcional: quando existe, as
duas listas entram em raw, o staging contabil e recarregado e o de-para conta para linha da demo
vai para app.mapa_conta_linha, mas so no tenant sem mapa editado no painel ou importado.
"""

import hashlib
import json
import os
from decimal import Decimal
from pathlib import Path

import psycopg
from dotenv import load_dotenv

from campos_permitidos import filtrar as filtrar_origem
from carregar_crm import ENDPOINTS as ENDPOINTS_CRM
from carregar_crm import chave_registro as chave_crm
from carregar_crm import filtrar_campos as filtrar_crm
from carregar_origem import chave_origem
from gerar_dados_complementares import CONTAS_DEMO

load_dotenv()

PASTA_DADOS = Path(__file__).resolve().parent.parent / "dados"
ARQUIVOS = {
    "cost-centers": "cost-centers.json",
    "units": "units.json",
    "sales": "sales.json",
    "income": "income.json",
    "outcome": "outcome.json",
    "building-cost-estimation-items": "building-cost-estimation-items.json",
    "indexers": "indexers.json",
    "price-tables": "price-tables.json",
}
ARQUIVOS_COMPLEMENTOS = {
    "real-estate-map": "real-estate-map.json",
    "building-projects/progress-logs/items": "building-projects-progress-logs-items.json",
    "defaulters-receivable-bills/by-aging": "defaulters-receivable-bills-by-aging.json",
    "accountancy/accountCostCenterBalance": "accountancy-accountCostCenterBalance.json",
}
ARQUIVO_VIABILIDADE = PASTA_DADOS / "viabilidade" / "estudos.json"
PASTA_CONTABIL = PASTA_DADOS / "contabil"
# endpoint: (arquivo, campo da lista), no formato da resposta do ERP de origem.
ARQUIVOS_CONTABEIS = {
    "companies": ("companies.json", "data"),
    "trial-balance": ("trial-balance.json", "results"),
    "accounts-statements": ("extrato.json", "results"),
}
ARQUIVO_MAPA_CONTAS = PASTA_CONTABIL / "mapa-contas.json"
ORIGEM_MAPA_DEMO = "demo"
# A carga da demo apaga o raw inteiro de cada endpoint antes de gravar; tenant de cliente nunca passa por aqui.
FINALIDADES_FICTICIAS = ("demo", "teste")
# marts.ultima_carga so considera a carga feita quando esta etapa termina com sucesso.
ETAPA_STAGING = "staging"
MESES_HISTORICO_DEMO = 11
# Impostos acompanham o VGV; as outras linhas repetem a posicao do mes corrente.
LINHAS_QUE_SEGUEM_O_VGV = ("vgv_bruto", "impostos")
LINHA_QUE_SEGUE_O_CUSTO = "custo_construcao"


def hash_registro(payload):
    return hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def conferir_tenant_ficticio(conexao, tenant):
    """Para antes do primeiro delete se o tenant nao existe neste banco ou guarda dado de cliente."""
    linha = conexao.execute("select finalidade from app.tenant where id = %s", (tenant,)).fetchone()
    if linha is None:
        raise SystemExit(f"o tenant {tenant} nao existe neste banco; confira TENANT_DEMO_ID e DATABASE_URL")
    if linha[0] not in FINALIDADES_FICTICIAS:
        raise SystemExit(f"o tenant {tenant} tem finalidade {linha[0]}; a carga da demo so grava em tenant de "
                         "demo ou de teste")
    conexao.rollback()


def abrir_execucao(conexao, tenant, endpoint):
    # Gravada e confirmada antes do trabalho, para uma carga que trava ficar visivel como "executando".
    with conexao.cursor() as cur:
        cur.execute(
            "insert into app.carga_execucao (tenant_id, endpoint) values (%s, %s) returning id",
            (tenant, endpoint),
        )
        id_execucao = cur.fetchone()[0]
    conexao.commit()
    return id_execucao


def fechar_execucao_ok(cur, id_execucao, lidos, novos):
    cur.execute(
        "update app.carga_execucao set situacao = 'ok', terminado_em = clock_timestamp(), "
        "registros_lidos = %s, registros_novos = %s, "
        "duracao_ms = (extract(epoch from clock_timestamp() - iniciado_em) * 1000)::integer "
        "where id = %s",
        (lidos, novos, id_execucao),
    )


def registrar_falha(conexao, id_execucao, erro):
    # So a classe do erro e o codigo SQLSTATE: a mensagem do banco pode trazer valores do registro.
    resumo = type(erro).__name__
    codigo = getattr(erro, "sqlstate", None)
    if codigo:
        resumo = f"{resumo} {codigo}"
    conexao.rollback()
    with conexao.cursor() as cur:
        cur.execute(
            "update app.carga_execucao set situacao = 'falha', terminado_em = clock_timestamp(), erro_resumo = %s, "
            "duracao_ms = (extract(epoch from clock_timestamp() - iniciado_em) * 1000)::integer "
            "where id = %s",
            (resumo, id_execucao),
        )
    conexao.commit()


def gravar_endpoint(cur, tenant, endpoint, registros, chave=None):
    """Na demo o arquivo substitui tudo do endpoint; no MVP indexers so acumula, porque a API manda so o ultimo valor."""
    cur.execute("delete from raw.registro where tenant_id = %s and endpoint = %s", (tenant, endpoint))
    cur.executemany(
        "insert into raw.registro (tenant_id, endpoint, payload, hash_registro, chave_origem) "
        "values (%s, %s, %s, %s, %s) on conflict do nothing",
        [(tenant, endpoint, json.dumps(r, ensure_ascii=False), hash_registro(r), chave(endpoint, r) if chave else None)
         for r in registros],
    )
    return cur.rowcount


def ler_registros(caminho, campo_lista):
    return [r for r in json.loads(caminho.read_text(encoding="utf-8"))[campo_lista] if isinstance(r, dict)]


def carregar_endpoint(conexao, tenant, endpoint, registros, chave):
    id_execucao = abrir_execucao(conexao, tenant, endpoint)
    try:
        with conexao.cursor() as cur:
            novos = gravar_endpoint(cur, tenant, endpoint, registros, chave)
            fechar_execucao_ok(cur, id_execucao, len(registros), novos)
        conexao.commit()
    except Exception as erro:
        registrar_falha(conexao, id_execucao, erro)
        raise
    print(f"{endpoint}: {len(registros)} registros lidos, {novos} novos")


def recarregar_staging(conexao, tenant, com_complementos, com_crm, com_contabil=False):
    id_execucao = abrir_execucao(conexao, tenant, ETAPA_STAGING)
    try:
        with conexao.cursor() as cur:
            cur.execute("select staging.recarregar(%s)", (tenant,))
            cur.execute("select staging.recarregar_precos(%s)", (tenant,))
            if com_complementos:
                cur.execute("select staging.recarregar_complementos(%s)", (tenant,))
                cur.execute("select staging.recarregar_saldo_contabil(%s)", (tenant,))
            # O CRM liga reserva e repasse ao contrato do ERP, que precisa estar no staging antes.
            if com_crm:
                cur.execute("select staging.recarregar_crm(%s)", (tenant,))
            # Empresas e saldos contabeis ligam a obra a SPE pelo centro de custo, que ja esta no staging.
            if com_contabil:
                cur.execute("select staging.recarregar_contabil(%s)", (tenant,))
                cur.execute("select staging.recarregar_caixa_diario(%s)", (tenant,))
            fechar_execucao_ok(cur, id_execucao, None, None)
        conexao.commit()
    except Exception as erro:
        registrar_falha(conexao, id_execucao, erro)
        raise
    print("staging recarregado")


# O(n) no total de registros dos arquivos contabeis; cada registro passa uma vez pela lista de campos permitidos.
def ler_dados_contabeis(pasta=PASTA_CONTABIL):
    """Registros de companies, trial-balance e extrato ja filtrados, por endpoint; so os arquivos que existem."""
    contabeis = {}
    for endpoint, (arquivo, campo_lista) in ARQUIVOS_CONTABEIS.items():
        caminho = pasta / arquivo
        if caminho.exists():
            contabeis[endpoint] = [filtrar_origem(endpoint, r) for r in ler_registros(caminho, campo_lista)]
    return contabeis


def ler_mapa_demo(caminho=ARQUIVO_MAPA_CONTAS):
    if not caminho.exists():
        return []
    return [(item["conta"], item["linha"]) for item in json.loads(caminho.read_text(encoding="utf-8"))]


# Uma consulta de existencia e um insert em lote, O(itens) com o indice da vigente por conta. Mapa editado no
# painel ou importado fica como esta; o da demo, e o traduzido na troca de catalogo, ganha versao so onde mudou.
def gravar_mapa_demo(conexao, tenant, itens):
    """Grava o de-para da demo no tenant sem mapa feito por pessoa, para a carga nao sobrescrever edicao do painel."""
    if not itens:
        return 0
    contas, linhas = map(list, zip(*itens))
    with conexao.cursor() as cur:
        cur.execute(
            "select exists (select 1 from app.mapa_conta_linha "
            "where tenant_id = %s and origem in ('painel', 'importacao'))",
            (tenant,),
        )
        if cur.fetchone()[0]:
            print("mapa de contas: o tenant tem mapa editado, nada gravado")
            return 0
        cur.execute(
            "insert into app.mapa_conta_linha (tenant_id, conta, linha, origem) "
            "select %s, i.conta, i.linha, %s "
            "from unnest(%s::text[], %s::text[]) with ordinality as i (conta, linha, posicao) "
            "where i.linha is distinct from (select m.linha from app.mapa_conta_linha m "
            "  where m.tenant_id = %s and m.conta = i.conta order by m.id desc limit 1) "
            "order by i.posicao",
            (tenant, ORIGEM_MAPA_DEMO, contas, linhas, tenant),
        )
        gravados = cur.rowcount
    conexao.commit()
    print(f"mapa de contas: {gravados} itens gravados")
    return gravados


def ler_estudos(caminho=ARQUIVO_VIABILIDADE):
    if not caminho.exists():
        return []
    return [e for e in json.loads(caminho.read_text(encoding="utf-8")) if isinstance(e, dict)]


# O(obras x linhas): uma consulta para achar as obras sem estudo e tres inserts por obra gravada.
def gravar_viabilidade_demo(conexao, tenant, estudos):
    """Grava estudo e aliquota so para obra sem estudo, entao a carga noturna nao cria versao nova."""
    if not estudos:
        return 0
    with conexao.cursor() as cur:
        cur.execute(
            "select cc.id_origem, cc.id from app.centro_custo cc "
            "where cc.tenant_id = %s and not exists ("
            "  select 1 from app.estudo_viabilidade e where e.tenant_id = cc.tenant_id and e.centro_custo_id = cc.id)",
            (tenant,),
        )
        obras_sem_estudo = dict(cur.fetchall())
        gravados = 0
        for estudo in estudos:
            centro_custo = obras_sem_estudo.get(estudo["id_origem"])
            if centro_custo is None:
                continue
            cur.execute(
                "insert into app.estudo_viabilidade (tenant_id, centro_custo_id, versao, descricao, data_base, situacao) "
                "values (%s, %s, 1, %s, %s, 'vigente') returning id",
                (tenant, centro_custo, estudo.get("descricao"), estudo["data_base"]),
            )
            id_estudo = cur.fetchone()[0]
            cur.executemany(
                "insert into app.estudo_viabilidade_linha (estudo_id, tenant_id, centro_custo_id, linha, valor) "
                "values (%s, %s, %s, %s, %s)",
                [(id_estudo, tenant, centro_custo, linha, valor) for linha, valor in estudo["linhas"].items()],
            )
            if estudo.get("aliquota") is not None:
                cur.execute(
                    "insert into app.aliquota_imposto_obra (tenant_id, centro_custo_id, vigencia_inicio, aliquota) "
                    "values (%s, %s, %s, %s)",
                    (tenant, centro_custo, estudo["vigencia_inicio"], estudo["aliquota"]),
                )
            gravados += 1
    conexao.commit()
    print(f"viabilidade: {gravados} estudos gravados, {len(estudos) - gravados} obras ja tinham estudo")
    return gravados


# Uma instrucao com unnest, sete contas na demo.
def gravar_mapa_contas_demo(conexao, tenant, contas=CONTAS_DEMO):
    """Conta ja mapeada fica como esta, para nao desfazer um mapa que o contador tenha corrigido."""
    with conexao.cursor() as cur:
        cur.execute(
            "insert into app.conta_linha_resultado (tenant_id, conta, linha) "
            "select %s, c.conta, c.linha from unnest(%s::text[], %s::text[]) as c (conta, linha) "
            "on conflict do nothing",
            (tenant, list(contas), list(contas.values())),
        )
        gravadas = cur.rowcount
    conexao.commit()
    print(f"mapa de contas: {gravadas} contas novas")
    return gravadas


# Uma instrucao insert ... select no banco; rodar de novo no mesmo mes sobrescreve a mesma linha.
def registrar_posicao_dre(conexao, tenant):
    """Guarda a posicao da DRE do mes corrente, como dona do banco, e devolve quantas linhas gravou."""
    with conexao.cursor() as cur:
        cur.execute("select app.registrar_posicao_dre(%s)", (tenant,))
        linhas = cur.fetchone()[0]
    conexao.commit()
    print(f"posicao da DRE: {linhas} linhas gravadas no mes corrente")
    return linhas


def fatores_historico_demo(estudos):
    """Uma tupla (id_origem, meses_antes, fator_vgv, fator_custo) por obra e mes, do mes -11 ao mes -1."""
    fatores = []
    for estudo in estudos:
        historico = estudo.get("historico_demo")
        if not historico:
            continue
        fatores_vgv = historico["vgv_bruto"]
        fatores_custo = historico["custo_construcao"]
        if len(fatores_vgv) != MESES_HISTORICO_DEMO or len(fatores_custo) != MESES_HISTORICO_DEMO:
            raise ValueError(f"historico_demo da obra {estudo['id_origem']} precisa de {MESES_HISTORICO_DEMO} fatores")
        for posicao, (fator_vgv, fator_custo) in enumerate(zip(fatores_vgv, fatores_custo)):
            fatores.append((estudo["id_origem"], MESES_HISTORICO_DEMO - posicao,
                            Decimal(str(fator_vgv)), Decimal(str(fator_custo))))
    return fatores


# O(obras x meses x linhas) numa instrucao so: a posicao do mes corrente cruzada com a lista de fatores.
def gravar_historico_demo(conexao, tenant, estudos):
    """So para a demo: os onze meses anteriores saem do mes corrente vezes os fatores; mes ja gravado fica como esta."""
    fatores = fatores_historico_demo(estudos)
    if not fatores:
        return 0
    obras, meses, fatores_vgv, fatores_custo = (list(coluna) for coluna in zip(*fatores))
    with conexao.cursor() as cur:
        cur.execute(
            "insert into app.posicao_dre_mensal "
            "(tenant_id, centro_custo_id, competencia, linha, viabilidade, apropriado, a_apropriar, a_contratar, tendencia) "
            "select p.tenant_id, p.centro_custo_id, (p.competencia - make_interval(months => f.meses_antes))::date, "
            "  p.linha, p.viabilidade, "
            "  round(p.apropriado * x.fator, 2), round(p.a_apropriar * x.fator, 2), round(p.a_contratar * x.fator, 2), "
            "  round(p.apropriado * x.fator, 2) + round(p.a_apropriar * x.fator, 2) + round(p.a_contratar * x.fator, 2) "
            "from app.posicao_dre_mensal p "
            "join app.centro_custo cc on cc.id = p.centro_custo_id and cc.tenant_id = p.tenant_id "
            "join unnest(%s::integer[], %s::integer[], %s::numeric[], %s::numeric[]) "
            "  as f (id_origem, meses_antes, fator_vgv, fator_custo) on f.id_origem = cc.id_origem "
            "cross join lateral (select case when p.linha = any(%s::text[]) then f.fator_vgv "
            "                                when p.linha = %s then f.fator_custo else 1 end as fator) x "
            "where p.tenant_id = %s and p.competencia = date_trunc('month', current_date)::date "
            "on conflict do nothing",
            (obras, meses, fatores_vgv, fatores_custo, list(LINHAS_QUE_SEGUEM_O_VGV), LINHA_QUE_SEGUE_O_CUSTO, tenant),
        )
        gravadas = cur.rowcount
    conexao.commit()
    print(f"historico da demo: {gravadas} linhas gravadas nos meses anteriores")
    return gravadas


# O(n) no total de registros dos arquivos; uma instrucao de delete e um insert em lote por endpoint.
def main():
    tenant = os.environ["TENANT_DEMO_ID"]
    with psycopg.connect(os.environ["DATABASE_URL"]) as conexao:
        conferir_tenant_ficticio(conexao, tenant)
        # Tudo passa pela mesma lista de campos permitidos da carga real antes do raw: nome de
        # comprador e de credor, se vierem no arquivo, não chegam ao banco. Um endpoint que
        # falha interrompe a carga; o staging nao e recarregado pela metade.
        for endpoint, arquivo in ARQUIVOS.items():
            registros = [filtrar_origem(endpoint, r) for r in ler_registros(PASTA_DADOS / arquivo, "data")]
            carregar_endpoint(conexao, tenant, endpoint, registros, chave_origem)

        com_complementos = False
        for endpoint, arquivo in ARQUIVOS_COMPLEMENTOS.items():
            caminho = PASTA_DADOS / "complementos" / arquivo
            if caminho.exists():
                registros = [filtrar_origem(endpoint, r) for r in ler_registros(caminho, "data")]
                carregar_endpoint(conexao, tenant, endpoint, registros, chave_origem)
                com_complementos = True

        com_crm = False
        for endpoint, configuracao in ENDPOINTS_CRM.items():
            caminho = PASTA_DADOS / "crm" / configuracao["arquivo"]
            if caminho.exists():
                registros = [filtrar_crm(endpoint, r) for r in ler_registros(caminho, "dados")]
                carregar_endpoint(conexao, tenant, endpoint, registros, chave_crm)
                com_crm = True

        contabeis = ler_dados_contabeis()
        for endpoint, registros in contabeis.items():
            carregar_endpoint(conexao, tenant, endpoint, registros, chave_origem)

        recarregar_staging(conexao, tenant, com_complementos, com_crm, com_contabil=bool(contabeis))
        gravar_mapa_demo(conexao, tenant, ler_mapa_demo())
        estudos = ler_estudos()
        gravar_viabilidade_demo(conexao, tenant, estudos)
        # Antes da posicao do mes, que ja le o apropriado das contas mapeadas.
        if com_complementos:
            gravar_mapa_contas_demo(conexao, tenant)
        registrar_posicao_dre(conexao, tenant)
        gravar_historico_demo(conexao, tenant, estudos)


if __name__ == "__main__":
    main()
