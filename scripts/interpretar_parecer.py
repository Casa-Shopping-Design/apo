"""Lê a saída JSON do agente validador da publicação e decide se a esteira segue.

A esteira fecha quando não entende o parecer: erro do agente, saída sem `structured_output`, campo fora do
esquema ou veredito que contradiz os próprios achados derrubam o job. Achado que bloqueia vale mais que o
veredito escrito pelo agente.

Uso:
    python scripts/interpretar_parecer.py --esquema          imprime o JSON Schema para o --json-schema da CLI
    python scripts/interpretar_parecer.py saida_agente.json  grava o resumo e sai com 0 (segue) ou 1 (para)
"""

import argparse
import json
import os
import sys

VEREDITOS = ("aprovado", "aprovado_com_ressalvas", "reprovado")
GRAVIDADES = ("bloqueia", "ressalva")

ESQUEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["veredito", "resumo", "achados", "conferido", "nao_conferido"],
    "properties": {
        "veredito": {"type": "string", "enum": list(VEREDITOS)},
        "resumo": {"type": "string", "maxLength": 600},
        "achados": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["arquivo", "linha", "regra", "gravidade", "descricao"],
                "properties": {
                    "arquivo": {"type": "string"},
                    "linha": {"type": ["integer", "null"]},
                    "regra": {"type": "string"},
                    "gravidade": {"type": "string", "enum": list(GRAVIDADES)},
                    "descricao": {"type": "string", "maxLength": 800},
                },
            },
        },
        "conferido": {"type": "array", "items": {"type": "string"}},
        "nao_conferido": {"type": "array", "items": {"type": "string"}},
    },
}


class ParecerInvalido(Exception):
    pass


def _exigir(condicao, motivo):
    if not condicao:
        raise ParecerInvalido(motivo)


def extrair_parecer(saida):
    """Confere o envelope da CLI (`--output-format json`) e devolve o parecer validado contra o ESQUEMA."""
    _exigir(isinstance(saida, dict), "a saída do agente não é um objeto JSON")
    _exigir(saida.get("type") == "result", "a saída do agente não traz o resultado final")
    _exigir(saida.get("is_error") is False, f"o agente terminou com erro: {str(saida.get('result', ''))[:200]}")
    _exigir(saida.get("subtype") == "success", f"o agente não concluiu ({saida.get('subtype')})")
    parecer = saida.get("structured_output")
    _exigir(isinstance(parecer, dict), "o agente não devolveu o parecer estruturado")
    _exigir(set(parecer) == set(ESQUEMA["required"]), "o parecer tem campos fora do esquema")
    _exigir(parecer["veredito"] in VEREDITOS, "veredito desconhecido")
    _exigir(isinstance(parecer["resumo"], str), "resumo não é texto")
    for lista in ("conferido", "nao_conferido"):
        _exigir(isinstance(parecer[lista], list) and all(isinstance(i, str) for i in parecer[lista]),
                f"{lista} não é lista de textos")
    _exigir(isinstance(parecer["achados"], list), "achados não é lista")
    for achado in parecer["achados"]:
        _exigir(isinstance(achado, dict) and set(achado) == set(ESQUEMA["properties"]["achados"]["items"]["required"]),
                "achado com campos fora do esquema")
        _exigir(achado["gravidade"] in GRAVIDADES, "gravidade desconhecida")
        _exigir(achado["linha"] is None or (isinstance(achado["linha"], int) and not isinstance(achado["linha"], bool)),
                "linha não é número")
        _exigir(all(isinstance(achado[c], str) for c in ("arquivo", "regra", "descricao")), "achado com campo que não é texto")
    _exigir(parecer["conferido"], "o parecer não diz o que foi conferido")
    return parecer


def veredito_final(parecer):
    """O mais severo entre o veredito escrito e o que os achados mostram."""
    gravidades = {achado["gravidade"] for achado in parecer["achados"]}
    if parecer["veredito"] == "reprovado" or "bloqueia" in gravidades:
        return "reprovado"
    if parecer["veredito"] == "aprovado_com_ressalvas" or "ressalva" in gravidades:
        return "aprovado_com_ressalvas"
    return "aprovado"


def _celula(texto):
    return str(texto).replace("|", "\\|").replace("\n", " ")


def resumo_markdown(parecer, veredito):
    titulos = {"aprovado": "aprovado", "aprovado_com_ressalvas": "aprovado com ressalvas", "reprovado": "reprovado"}
    linhas = [f"## Parecer do agente validador: {titulos[veredito]}", ""]
    if veredito != parecer["veredito"]:
        linhas += [f"O agente escreveu `{parecer['veredito']}`, mas os achados pedem `{veredito}`. Vale o mais severo.", ""]
    linhas += [parecer["resumo"], ""]
    if parecer["achados"]:
        linhas += ["| Gravidade | Arquivo | Linha | Regra | Achado |", "| --- | --- | --- | --- | --- |"]
        for achado in sorted(parecer["achados"], key=lambda a: (a["gravidade"] != "bloqueia", a["arquivo"])):
            linha = "" if achado["linha"] is None else achado["linha"]
            linhas.append(f"| {achado['gravidade']} | `{_celula(achado['arquivo'])}` | {linha} | "
                          f"{_celula(achado['regra'])} | {_celula(achado['descricao'])} |")
        linhas.append("")
    linhas += ["### O que o agente conferiu", ""] + [f"- {item}" for item in parecer["conferido"]] + [""]
    if parecer["nao_conferido"]:
        linhas += ["### O que ficou de fora", ""] + [f"- {item}" for item in parecer["nao_conferido"]] + [""]
    return "\n".join(linhas)


def _gravar_resumo(texto):
    caminho = os.environ.get("GITHUB_STEP_SUMMARY")
    if caminho:
        with open(caminho, "a", encoding="utf-8") as saida:
            saida.write(texto + "\n")


def interpretar(caminho):
    """Devolve (código de saída, texto do resumo)."""
    try:
        with open(caminho, encoding="utf-8") as arquivo:
            parecer = extrair_parecer(json.load(arquivo))
    except (OSError, json.JSONDecodeError, ParecerInvalido, KeyError, TypeError) as erro:
        motivo = erro if isinstance(erro, ParecerInvalido) else type(erro).__name__
        texto = ("## Parecer do agente validador: sem parecer\n\n"
                 f"A esteira parou porque não deu para ler o parecer: {motivo}. Abra o log do passo do agente, "
                 "corrija a causa (chave da API, orçamento, limite de turnos) e rode de novo.\n")
        return 1, texto
    veredito = veredito_final(parecer)
    return (1 if veredito == "reprovado" else 0), resumo_markdown(parecer, veredito)


def main(argv=None):
    leitor = argparse.ArgumentParser(description="Interpreta o parecer do agente validador da publicação.")
    leitor.add_argument("saida", nargs="?", help="arquivo com a saída JSON da CLI")
    leitor.add_argument("--esquema", action="store_true", help="imprime o JSON Schema do parecer")
    args = leitor.parse_args(argv)
    if args.esquema:
        print(json.dumps(ESQUEMA, ensure_ascii=False))
        return 0
    if not args.saida:
        leitor.error("informe o arquivo com a saída do agente")
    codigo, texto = interpretar(args.saida)
    print(texto)
    _gravar_resumo(texto)
    return codigo


if __name__ == "__main__":
    sys.exit(main())
