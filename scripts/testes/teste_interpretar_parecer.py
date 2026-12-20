"""Leitura do parecer do agente validador (interpretar_parecer.py): a esteira só segue com parecer legível."""

import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import interpretar_parecer  # noqa: E402


def achado(gravidade="ressalva"):
    return {"arquivo": "supabase/migrations/0085_nova.sql", "linha": 12, "regra": "RLS ligado e forçado",
            "gravidade": gravidade, "descricao": "Tabela nova sem force row level security."}


def saida_cli(veredito="aprovado", achados=(), **envelope):
    parecer = {"veredito": veredito, "resumo": "Duas telas e uma migration.", "achados": list(achados),
               "conferido": ["Nomes e comentários do diff"], "nao_conferido": []}
    saida = {"type": "result", "subtype": "success", "is_error": False, "structured_output": parecer}
    saida.update(envelope)
    return saida


class TesteInterpretarParecer(unittest.TestCase):
    def interpretar(self, conteudo):
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as arquivo:
            arquivo.write(conteudo if isinstance(conteudo, str) else json.dumps(conteudo))
        try:
            return interpretar_parecer.interpretar(arquivo.name)
        finally:
            Path(arquivo.name).unlink()

    def test_aprovado_segue(self):
        codigo, texto = self.interpretar(saida_cli())
        self.assertEqual(codigo, 0)
        self.assertIn("Parecer do agente validador: aprovado", texto)

    def test_ressalva_segue_e_aparece_na_tabela(self):
        codigo, texto = self.interpretar(saida_cli("aprovado_com_ressalvas", [achado()]))
        self.assertEqual(codigo, 0)
        self.assertIn("| ressalva | `supabase/migrations/0085_nova.sql` | 12 |", texto)

    def test_reprovado_para(self):
        codigo, _ = self.interpretar(saida_cli("reprovado", [achado("bloqueia")]))
        self.assertEqual(codigo, 1)

    def test_achado_que_bloqueia_vence_o_veredito_escrito(self):
        codigo, texto = self.interpretar(saida_cli("aprovado", [achado("bloqueia")]))
        self.assertEqual(codigo, 1)
        self.assertIn("Vale o mais severo", texto)

    def test_ressalva_com_veredito_aprovado_vira_ressalva(self):
        parecer = saida_cli("aprovado", [achado()])["structured_output"]
        self.assertEqual(interpretar_parecer.veredito_final(parecer), "aprovado_com_ressalvas")

    def test_saida_que_nao_da_para_ler_para(self):
        casos = {
            "erro da API": saida_cli(is_error=True),
            "limite de turnos": saida_cli(subtype="error_max_turns"),
            "sem parecer": {"type": "result", "subtype": "success", "is_error": False},
            "veredito inventado": saida_cli(veredito="talvez"),
            "campo a mais": saida_cli(structured_output={**saida_cli()["structured_output"], "extra": 1}),
            "sem o que conferiu": saida_cli(structured_output={**saida_cli()["structured_output"], "conferido": []}),
            "linha em texto": saida_cli(achados=[{**achado(), "linha": "12"}]),
            "JSON quebrado": "{nao e json",
        }
        for nome, conteudo in casos.items():
            with self.subTest(nome):
                codigo, texto = self.interpretar(conteudo)
                self.assertEqual(codigo, 1)
                self.assertIn("sem parecer", texto)

    def test_esquema_exige_os_mesmos_campos_que_a_leitura(self):
        esquema = interpretar_parecer.ESQUEMA
        self.assertEqual(set(esquema["required"]), set(esquema["properties"]))
        self.assertEqual(esquema["properties"]["veredito"]["enum"], list(interpretar_parecer.VEREDITOS))


if __name__ == "__main__":
    unittest.main()
