"""Validação mecânica antes de avançar o branch producao (docs/operacao/publicacao.md).

Reprova quando o commit não está na main, quando producao não é ancestral dele (o avanço seria force push),
quando uma migration que o producao já tinha foi editada ou apagada, e quando uma migration nova do intervalo
ainda não está em supabase_migrations.schema_migrations do banco de produção. O banco é lido numa transação
somente leitura; nada é gravado.

Uso:
    python scripts/validar_publicacao.py                    ponta da origin/main contra a origin/producao
    python scripts/validar_publicacao.py --commit 576e53e   um commit da main
"""

import argparse
import os
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import PurePosixPath

PASTA_MIGRATIONS = "supabase/migrations"
TEMPO_MAXIMO_CONSULTA = "10s"
CONSULTA_VERSOES = "select version from supabase_migrations.schema_migrations"


@dataclass
class Fatos:
    commit: str
    base: str
    na_main: bool
    base_ancestral: bool
    # Linhas de `git diff --name-status --no-renames base commit -- supabase/migrations`.
    linhas_migrations: list = field(default_factory=list)
    # None quando o banco não foi lido.
    versoes_aplicadas: set | None = None
    erro_banco: str | None = None


@dataclass
class Resultado:
    reprovacoes: list = field(default_factory=list)
    conferido: list = field(default_factory=list)
    migrations_novas: list = field(default_factory=list)

    @property
    def aprovado(self):
        return not self.reprovacoes


def versao_migration(caminho):
    """Versão que o Supabase grava: o prefixo do nome do arquivo até o primeiro sublinhado."""
    nome = PurePosixPath(caminho).name
    if not nome.endswith(".sql") or "_" not in nome:
        return None
    return nome.split("_", 1)[0]


def analisar_migrations(linhas):
    """Separa as linhas do name-status em migrations adicionadas, editadas e apagadas."""
    adicionadas, editadas, apagadas = [], [], []
    for linha in linhas:
        if not linha.strip():
            continue
        situacao, caminho = linha.split("\t", 1)
        if versao_migration(caminho) is None:
            continue
        if situacao == "A":
            adicionadas.append(caminho)
        elif situacao == "D":
            apagadas.append(caminho)
        else:
            # M, T e qualquer outra letra mexem num arquivo que o producao já tinha.
            editadas.append(caminho)
    return sorted(adicionadas), sorted(editadas), sorted(apagadas)


# O(n + m) com n migrations novas e m versões aplicadas, pelo conjunto.
def migrations_pendentes(adicionadas, versoes_aplicadas):
    return [caminho for caminho in adicionadas if versao_migration(caminho) not in versoes_aplicadas]


def avaliar(fatos):
    resultado = Resultado()
    if not fatos.na_main:
        resultado.reprovacoes.append(
            f"O commit {fatos.commit[:7]} não está na main. Só sobe para produção o que entrou na main por PR; "
            "mescle o PR e dispare de novo com o commit da main.")
        return resultado
    resultado.conferido.append(f"O commit {fatos.commit[:7]} está na main.")

    if fatos.commit == fatos.base:
        resultado.reprovacoes.append(
            f"O producao já está em {fatos.commit[:7]}. Não há nada a publicar.")
        return resultado
    if not fatos.base_ancestral:
        resultado.reprovacoes.append(
            f"O producao ({fatos.base[:7]}) não é ancestral de {fatos.commit[:7]}, então o avanço precisaria de "
            "force push, que o branch recusa. Veja com `git log` o que o producao tem fora da main e traga para a "
            "main por PR antes de publicar.")
        return resultado
    resultado.conferido.append(f"O producao ({fatos.base[:7]}) é ancestral do commit: o avanço é sem force push.")

    adicionadas, editadas, apagadas = analisar_migrations(fatos.linhas_migrations)
    resultado.migrations_novas = adicionadas
    for caminho in editadas:
        resultado.reprovacoes.append(
            f"A migration `{caminho}` já estava no producao e foi editada. Migration aplicada não muda: desfaça a "
            "edição na main e leve a mudança para uma migration nova.")
    for caminho in apagadas:
        resultado.reprovacoes.append(
            f"A migration `{caminho}` já estava no producao e foi apagada ou renomeada. Restaure o arquivo na main "
            "com o mesmo nome; para desfazer o efeito dela, crie uma migration nova.")
    if not editadas and not apagadas:
        resultado.conferido.append("Nenhuma migration que o producao já tinha foi editada ou apagada.")

    if fatos.versoes_aplicadas is None:
        resultado.reprovacoes.append(
            "Não deu para ler as migrations aplicadas no banco de produção "
            f"({fatos.erro_banco or 'sem DATABASE_URL'}). Confira o segredo DATABASE_URL do Environment "
            "publicacao-banco e rode de novo.")
        return resultado

    pendentes = migrations_pendentes(adicionadas, fatos.versoes_aplicadas)
    for caminho in pendentes:
        resultado.reprovacoes.append(
            f"A migration `{caminho}` ainda não foi aplicada no banco de produção. Aplique com "
            "`supabase db push --db-url` no banco de produção (roteiro em docs/operacao/publicacao.md) e "
            "dispare a publicação de novo.")
    if adicionadas and not pendentes:
        resultado.conferido.append(
            f"As {len(adicionadas)} migrations novas do intervalo já estão aplicadas no banco de produção.")
    elif not adicionadas:
        resultado.conferido.append("O intervalo não traz migration nova.")
    return resultado


def resumo_markdown(fatos, resultado):
    situacao = "aprovada" if resultado.aprovado else "reprovada"
    linhas = [f"## Validação mecânica {situacao}", "",
              f"Commit `{fatos.commit[:12]}`, producao em `{fatos.base[:12]}`.", ""]
    if resultado.reprovacoes:
        linhas += ["### O que reprovou", ""] + [f"- {item}" for item in resultado.reprovacoes] + [""]
    if resultado.conferido:
        linhas += ["### O que passou", ""] + [f"- {item}" for item in resultado.conferido] + [""]
    if resultado.migrations_novas:
        linhas += ["### Migrations novas no intervalo", ""] + [f"- `{c}`" for c in resultado.migrations_novas] + [""]
    return "\n".join(linhas)


def _git(repositorio, *argumentos):
    return subprocess.run(["git", "-C", repositorio, *argumentos], check=True, capture_output=True,
                          text=True).stdout.strip()


def _ancestral(repositorio, antigo, novo):
    codigo = subprocess.run(["git", "-C", repositorio, "merge-base", "--is-ancestor", antigo, novo],
                            capture_output=True).returncode
    if codigo not in (0, 1):
        raise RuntimeError(f"git merge-base falhou com código {codigo}")
    return codigo == 0


def fatos_do_git(repositorio, commit, main, producao):
    """Lê do git tudo que a validação precisa, menos o banco."""
    commit_resolvido = _git(repositorio, "rev-parse", "--verify", f"{commit}^{{commit}}")
    base = _git(repositorio, "rev-parse", "--verify", f"{producao}^{{commit}}")
    base_ancestral = _ancestral(repositorio, base, commit_resolvido)
    linhas = []
    if base_ancestral and base != commit_resolvido:
        linhas = _git(repositorio, "diff", "--name-status", "--no-renames", base, commit_resolvido, "--",
                      PASTA_MIGRATIONS).splitlines()
    return Fatos(commit=commit_resolvido, base=base, na_main=_ancestral(repositorio, commit_resolvido, main),
                 base_ancestral=base_ancestral, linhas_migrations=linhas)


def ler_versoes_aplicadas(url_banco):
    import psycopg
    with psycopg.connect(url_banco, connect_timeout=15) as conexao:
        conexao.read_only = True
        with conexao.transaction():
            conexao.execute("select set_config('statement_timeout', %s, true)", (TEMPO_MAXIMO_CONSULTA,))
            return {linha[0] for linha in conexao.execute(CONSULTA_VERSOES).fetchall()}


def completar_com_banco(fatos, url_banco):
    if not url_banco:
        return
    try:
        fatos.versoes_aplicadas = ler_versoes_aplicadas(url_banco)
    except Exception as erro:  # noqa: BLE001
        # Só a classe: a mensagem do driver pode trazer o host e o usuário do banco, e o log é público.
        fatos.erro_banco = type(erro).__name__


def gravar_saidas_github(fatos, resumo):
    caminho_saida = os.environ.get("GITHUB_OUTPUT")
    if caminho_saida:
        with open(caminho_saida, "a", encoding="utf-8") as saida:
            saida.write(f"commit={fatos.commit}\nbase={fatos.base}\n")
    caminho_resumo = os.environ.get("GITHUB_STEP_SUMMARY")
    if caminho_resumo:
        with open(caminho_resumo, "a", encoding="utf-8") as saida:
            saida.write(resumo + "\n")


def ler_argumentos(argv):
    leitor = argparse.ArgumentParser(description="Validação mecânica antes de avançar o producao.")
    leitor.add_argument("--commit", default="", help="commit da main a publicar; vazio usa a ponta da main")
    leitor.add_argument("--main", default="origin/main")
    leitor.add_argument("--producao", default="origin/producao")
    leitor.add_argument("--repositorio", default=".")
    return leitor.parse_args(argv)


def main(argv=None):
    args = ler_argumentos(argv)
    fatos = fatos_do_git(args.repositorio, args.commit or args.main, args.main, args.producao)
    if fatos.base_ancestral and fatos.na_main and fatos.commit != fatos.base:
        completar_com_banco(fatos, os.environ.get("DATABASE_URL"))
    resultado = avaliar(fatos)
    resumo = resumo_markdown(fatos, resultado)
    print(resumo)
    gravar_saidas_github(fatos, resumo)
    return 0 if resultado.aprovado else 1


if __name__ == "__main__":
    sys.exit(main())
