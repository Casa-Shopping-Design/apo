"""Conciliação automática da carga de um tenant (migration 0079).

Chama app.conciliar_carga, que compara o que a API devolveu (raw) com o staging e o staging com a folha de
conferência, grava o resultado em app.conciliacao_carga e devolve as linhas. Não chama a API do ERP, então não
gasta cota. Roda pela conexão do dono do banco, como o carregador.

O log do Actions é público: sai só o nome de cada verificação e a situação, nunca valor nem tenant.

Uso:
    python scripts/conciliar_carga.py --tenant <uuid>
    python scripts/conciliar_carga.py --tenant <uuid> --pedido 8
    python scripts/conciliar_carga.py --tenant <uuid> --falhar-se-divergir
"""

import argparse
import json
import os
import sys
import uuid
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent

CODIGO_DIVERGENTE = 3


def conciliar(conexao, tenant, pedido=None):
    with conexao.cursor() as cur:
        cur.execute(
            "select camada, verificacao, situacao from app.conciliar_carga(%s, %s) order by id",
            (tenant, pedido),
        )
        return [{"camada": camada, "verificacao": verificacao, "situacao": situacao}
                for camada, verificacao, situacao in cur.fetchall()]


def resumir(linhas):
    """Contagem por situação e a lista das que divergiram; a completude só conta, porque o detalhe dela é o
    endpoint, que diz o ERP do cliente."""
    resumo = {"ok": 0, "divergente": 0, "incompleta": 0, "divergentes": []}
    for linha in linhas:
        resumo[linha["situacao"]] += 1
        if linha["situacao"] == "divergente":
            resumo["divergentes"].append(f'{linha["camada"]}:{linha["verificacao"]}')
    return resumo


def ler_argumentos(argumentos=None):
    parser = argparse.ArgumentParser(description="Conciliação automática da carga")
    parser.add_argument("--tenant", required=True, type=uuid.UUID)
    parser.add_argument("--pedido", type=int, default=None)
    parser.add_argument("--falhar-se-divergir", action="store_true",
                        help=f"sai com código {CODIGO_DIVERGENTE} quando alguma verificação diverge")
    return parser.parse_args(argumentos)


def main(argumentos=None):
    import psycopg
    from dotenv import load_dotenv

    load_dotenv(RAIZ / ".env")
    args = ler_argumentos(argumentos)
    if not os.environ.get("DATABASE_URL"):
        print("Informe DATABASE_URL no .env ou no ambiente", file=sys.stderr)
        return 2
    with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as conexao:
        linhas = conciliar(conexao, str(args.tenant), args.pedido)
    resumo = resumir(linhas)
    print(json.dumps({"pedido": args.pedido, **resumo}, ensure_ascii=False))
    if args.falhar_se_divergir and resumo["divergente"] > 0:
        return CODIGO_DIVERGENTE
    return 0


if __name__ == "__main__":
    sys.exit(main())
