"""Confere, só lendo, que nenhum usuário enxerga linha de outro tenant.

Para cada vínculo vivo em app.usuario_tenant, a conferência assume a sessão do usuário como o painel assume
(papel authenticated, claims com sub, tenant_id do vínculo e aal2) e lê toda tabela e view de app, staging,
marts e public que o papel authenticated pode ler. Conta as linhas com tenant_id de outro tenant e, onde não há
tenant_id, as linhas com centro_custo_id fora das obras do tenant. Relação sem nenhuma das duas colunas vai
para uma lista à parte, para leitura humana: em geral é catálogo global.

Tudo roda numa transação somente leitura, com statement_timeout, e nada fica gravado. Serve para o banco de
produção depois de criar ou carregar a base de teste. Termina com código 1 se achar qualquer linha de outro
tenant.

Uso:
    python scripts/conferir_isolamento_tenants.py
"""

import json
import os
import sys
import urllib.parse
from dataclasses import dataclass, field
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
ESQUEMAS = ("app", "staging", "marts", "public")
TEMPO_MAXIMO_CONSULTA = "30s"
# Relação cuja própria chave é o tenant.
COLUNA_TENANT_PROPRIA = {("app", "tenant"): "id"}

RELACOES_LEGIVEIS = """
select n.nspname, c.relname,
  exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped),
  exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'centro_custo_id' and not a.attisdropped),
  exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped)
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = any(%s) and c.relkind in ('r', 'p', 'v', 'm')
  and has_any_column_privilege('authenticated', c.oid, 'select')
order by 1, 2
"""

# Mesma regra de app.vinculos_vivos para vínculo direto: tenant ativo e conta ativa.
VINCULOS = """
select ut.user_id, ut.tenant_id, ut.perfil, coalesce(t.conta_origem, t.razao_social), t.finalidade,
  array(select cc.id from app.centro_custo cc where cc.tenant_id = ut.tenant_id)
from app.usuario_tenant ut
join app.tenant t on t.id = ut.tenant_id and t.status = 'ativo'
join app.usuario u on u.id = ut.user_id and u.situacao = 'ativo'
order by t.finalidade, 4, ut.perfil, ut.user_id
"""


@dataclass
class Resultado:
    usuario: str
    perfil: str
    tenant: str
    finalidade: str
    relacoes_lidas: int = 0
    linhas_visiveis: int = 0
    vazamentos: list = field(default_factory=list)
    erros: list = field(default_factory=list)


def consulta_contagem(esquema, relacao, coluna_tenant, tem_usuario):
    """Uma consulta por relação: total visível e linhas que não são do tenant da sessão.

    Linha do próprio usuário em outro tenant (o vínculo dele lá, por exemplo) não conta: ele já sabe que tem
    acesso àquele tenant.
    """
    from psycopg import sql

    if coluna_tenant:
        fora = coluna_tenant + " <> %(tenant)s"
    else:
        fora = "centro_custo_id is not null and not (centro_custo_id = any(%(obras)s::uuid[]))"
    if tem_usuario:
        fora += " and user_id is distinct from %(usuario)s"
    return sql.SQL("select count(*), count(*) filter (where " + fora + ") from {}").format(
        sql.Identifier(esquema, relacao))


def ler_como_usuario(conexao, vinculo, relacoes):
    import psycopg

    user_id, tenant_id, perfil, nome_tenant, finalidade, obras = vinculo
    resultado = Resultado(str(user_id)[:8], perfil, nome_tenant, finalidade)
    claims = {"sub": str(user_id), "role": "authenticated", "aal": "aal2",
              "app_metadata": {"tenant_id": str(tenant_id), "perfil": perfil}}
    conexao.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
    conexao.execute("set local role authenticated")
    for esquema, relacao, tem_tenant, tem_obra, tem_usuario in relacoes:
        coluna_tenant = "tenant_id" if tem_tenant else COLUNA_TENANT_PROPRIA.get((esquema, relacao))
        if not (coluna_tenant or tem_obra):
            continue
        try:
            with conexao.transaction():
                total, de_outro = conexao.execute(
                    consulta_contagem(esquema, relacao, coluna_tenant, tem_usuario),
                    {"tenant": tenant_id, "obras": obras, "usuario": user_id},
                ).fetchone()
        except psycopg.Error as erro:
            # Só a classe e o SQLSTATE: a mensagem pode trazer valor de linha.
            resultado.erros.append(f"{esquema}.{relacao}: {type(erro).__name__} {erro.sqlstate or ''}".strip())
            continue
        resultado.relacoes_lidas += 1
        resultado.linhas_visiveis += total
        if de_outro:
            resultado.vazamentos.append(f"{esquema}.{relacao}: {de_outro} linha(s)")
    conexao.execute("reset role")
    return resultado


# O(v x r) consultas, v vínculos vivos e r relações legíveis; cada consulta passa pelo RLS da sessão simulada.
def conferir(conexao):
    """Devolve (resultados por vínculo, relações sem coluna de tenant nem de obra)."""
    conexao.read_only = True
    with conexao.transaction():
        conexao.execute(f"set local statement_timeout = '{TEMPO_MAXIMO_CONSULTA}'")
        relacoes = conexao.execute(RELACOES_LEGIVEIS, (list(ESQUEMAS),)).fetchall()
        vinculos = conexao.execute(VINCULOS).fetchall()
        resultados = []
        for vinculo in vinculos:
            with conexao.transaction(force_rollback=True):
                resultados.append(ler_como_usuario(conexao, vinculo, relacoes))
    sem_coluna = [f"{esquema}.{relacao}" for esquema, relacao, tem_tenant, tem_obra, _ in relacoes
                  if not (tem_tenant or tem_obra or (esquema, relacao) in COLUNA_TENANT_PROPRIA)]
    return resultados, sem_coluna


def relatorio(resultados, sem_coluna):
    linhas = []
    for r in resultados:
        situacao = "VAZAMENTO" if r.vazamentos else "ok"
        linhas.append(f"{situacao:9} {r.tenant} ({r.finalidade}), {r.perfil} {r.usuario}: "
                      f"{r.relacoes_lidas} relações lidas, {r.linhas_visiveis} linhas visíveis do próprio tenant"
                      + (f", {len(r.erros)} com erro" if r.erros else ""))
        linhas.extend(f"          {v}" for v in r.vazamentos)
        linhas.extend(f"          erro em {e}" for e in r.erros)
    linhas.append(f"relações legíveis sem tenant_id nem centro_custo_id ({len(sem_coluna)}), para ler à mão: "
                  + ", ".join(sem_coluna))
    return linhas


def main():
    import psycopg
    from dotenv import load_dotenv

    load_dotenv(RAIZ / ".env")
    if not os.environ.get("DATABASE_URL"):
        sys.exit("Informe DATABASE_URL no .env ou no ambiente")
    print(f"banco: {urllib.parse.urlsplit(os.environ['DATABASE_URL']).hostname}")
    with psycopg.connect(os.environ["DATABASE_URL"]) as conexao:
        resultados, sem_coluna = conferir(conexao)
    print("\n".join(relatorio(resultados, sem_coluna)))
    if not resultados:
        sys.exit("nenhum vínculo vivo para conferir")
    if any(r.vazamentos for r in resultados):
        sys.exit(1)


if __name__ == "__main__":
    main()
