"""Base de teste num banco de clientes: tenant com finalidade 'teste', as três obras da demo e os usuários por perfil.

O tenant nasce com a finalidade 'teste', que o banco não deixa trocar (migration 0069): ele fica fora da
saúde da carga e da carga pela API, e é o único tipo de tenant, além da demo, em que carregar_demo.py grava.
Os dados vêm depois, pelo mesmo carregar_demo.py da demo, com TENANT_DEMO_ID apontando para o tenant novo.

Cada usuário precisa existir antes em auth.users (Dashboard do Supabase, Add user, com Auto Confirm). Quem
ainda não existe aparece no relatório, e o script roda de novo depois, sem duplicar nada. Diretor e
financeiro veem as três obras; leitura também, por vínculo de obra, como um sócio; gerente de obra só a primeira.

Uso:
    python scripts/cadastrar_base_teste.py --diretor-email diretor.teste@apotecs.com.br
    python scripts/cadastrar_base_teste.py --leitura-email socio.teste@apotecs.com.br --gerente-email gerente.teste@apotecs.com.br
"""

import argparse
import os
import sys
import urllib.parse
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from cadastrar_cliente import validar_conta_origem  # noqa: E402
from gerar_dados_demo import EMPRESA_DA_OBRA, OBRAS  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
FINALIDADE = "teste"
CONTA_ORIGEM_PADRAO = "base-teste"
RAZAO_SOCIAL_PADRAO = "Base de Teste APO"
# Argumento, perfil em app.usuario_tenant e quais obras ganham vínculo próprio. Diretor e financeiro leem todas
# pelo perfil e não precisam de vínculo de obra.
PERFIS = (
    ("diretor_email", "diretor", None),
    ("financeiro_email", "financeiro", None),
    ("leitura_email", "leitura", "todas"),
    ("gerente_email", "gerente_obra", "primeira"),
)


def ler_argumentos(argumentos=None):
    parser = argparse.ArgumentParser(description="Cria ou completa uma base de teste com os dados da demo.")
    parser.add_argument("--conta-origem", type=validar_conta_origem, default=CONTA_ORIGEM_PADRAO,
                        help=f"nome da base de teste no banco (padrão {CONTA_ORIGEM_PADRAO})")
    parser.add_argument("--razao-social", default=RAZAO_SOCIAL_PADRAO,
                        help=f"nome que aparece no menu do painel (padrão {RAZAO_SOCIAL_PADRAO})")
    for nome, perfil, _ in PERFIS:
        parser.add_argument(f"--{nome.replace('_', '-')}", dest=nome, action="append", default=[],
                            help=f"conta já criada em auth.users que entra como {perfil}; pode repetir")
    return parser.parse_args(argumentos)


def gravar_tenant(cur, conta_origem, razao_social):
    """Cria o tenant de teste ou confirma o que já existe; conta de origem de cliente ou da demo é recusada."""
    cur.execute("select id, finalidade from app.tenant where conta_origem = %s", (conta_origem,))
    existente = cur.fetchone()
    if existente is None:
        cur.execute("insert into app.tenant (razao_social, conta_origem, finalidade) values (%s, %s, %s) returning id",
                    (razao_social, conta_origem, FINALIDADE))
        return cur.fetchone()[0], True
    if existente[1] != FINALIDADE:
        raise ValueError(f"a conta de origem {conta_origem} já é de um tenant com finalidade {existente[1]}; "
                         "escolha outro nome para a base de teste")
    return existente[0], False


# Uma instrução com unnest para as três obras; rodar de novo só acerta nome e empresa.
def gravar_obras(cur, tenant_id):
    ids = [obra["id"] for obra in OBRAS]
    cur.execute(
        "insert into app.centro_custo (tenant_id, id_origem, nome, empresa_id) "
        "select %s, o.id_origem, o.nome, o.empresa_id "
        "from unnest(%s::integer[], %s::text[], %s::integer[]) as o (id_origem, nome, empresa_id) "
        "on conflict (tenant_id, id_origem) do update set nome = excluded.nome, empresa_id = excluded.empresa_id "
        "returning (xmax = 0)",
        (tenant_id, ids, [obra["name"] for obra in OBRAS], [EMPRESA_DA_OBRA[i] for i in ids]),
    )
    return sum(1 for (nova,) in cur.fetchall() if nova)


def vincular(cur, tenant_id, email, perfil, obras):
    """Devolve None se a conta não existe; senão se o vínculo é novo. Perfil diferente do pedido é corrigido."""
    cur.execute("select id from auth.users where lower(email) = lower(%s)", (email.strip(),))
    usuario = cur.fetchone()
    if usuario is None:
        return None
    cur.execute(
        "insert into app.usuario_tenant (user_id, tenant_id, perfil) values (%s, %s, %s) "
        "on conflict (user_id, tenant_id) do update set perfil = excluded.perfil returning (xmax = 0)",
        (usuario[0], tenant_id, perfil),
    )
    novo = cur.fetchone()[0]
    if obras is not None:
        filtro = "" if obras == "todas" else " and id_origem = %s"
        parametros = (usuario[0], tenant_id) + (() if obras == "todas" else (OBRAS[0]["id"],))
        cur.execute(
            "insert into app.usuario_centro_custo (user_id, tenant_id, centro_custo_id) "
            f"select %s, tenant_id, id from app.centro_custo where tenant_id = %s{filtro} on conflict do nothing",
            parametros,
        )
    return novo


def cadastrar(conexao, argumentos):
    """Tudo numa transação. Devolve as linhas do relatório e o tenant_id."""
    linhas = []
    with conexao.transaction(), conexao.cursor() as cur:
        tenant_id, novo = gravar_tenant(cur, argumentos.conta_origem, argumentos.razao_social)
        linhas.append(f"tenant de teste: {'criado' if novo else 'já existia'}")
        obras_novas = gravar_obras(cur, tenant_id)
        linhas.append(f"obras: {obras_novas} nova(s) de {len(OBRAS)}")
        for nome, perfil, obras in PERFIS:
            for email in getattr(argumentos, nome):
                resultado = vincular(cur, tenant_id, email, perfil, obras)
                if resultado is None:
                    linhas.append(f"{perfil} {email}: conta não existe; crie no Dashboard (Add user, Auto Confirm) "
                                  "e rode de novo")
                else:
                    linhas.append(f"{perfil} {email}: {'vinculado' if resultado else 'já estava vinculado'}")
    linhas.append(f"tenant_id: {tenant_id}")
    return linhas, tenant_id


def main():
    import psycopg
    from dotenv import load_dotenv

    load_dotenv(RAIZ / ".env")
    argumentos = ler_argumentos()
    if not os.environ.get("DATABASE_URL"):
        sys.exit("Informe DATABASE_URL no .env ou no ambiente")
    try:
        with psycopg.connect(os.environ["DATABASE_URL"]) as conexao:
            linhas, _ = cadastrar(conexao, argumentos)
    except ValueError as erro:
        sys.exit(str(erro))
    # Só o host, para quem roda ver em qual banco gravou; a senha da URL não aparece.
    print(f"banco: {urllib.parse.urlsplit(os.environ['DATABASE_URL']).hostname}")
    print("\n".join(linhas))


if __name__ == "__main__":
    main()
