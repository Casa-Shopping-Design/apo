"""Validação mecânica da publicação (validar_publicacao.py).

Os casos de git montam um repositório de verdade numa pasta temporária, com main e producao, e passam o
conjunto de versões aplicadas no lugar do banco de produção.
"""

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import validar_publicacao  # noqa: E402
from validar_publicacao import Fatos, avaliar, fatos_do_git  # noqa: E402


class RepositorioFalso:
    def __init__(self, pasta):
        self.pasta = pasta
        self.git("init", "--quiet", "--initial-branch", "main")

    def git(self, *argumentos):
        return subprocess.run(["git", "-C", self.pasta, "-c", "user.name=Teste", "-c", "user.email=teste@teste.invalid",
                               "-c", "commit.gpgsign=false", *argumentos],
                              check=True, capture_output=True, text=True).stdout.strip()

    def gravar(self, caminho, conteudo):
        arquivo = Path(self.pasta, caminho)
        arquivo.parent.mkdir(parents=True, exist_ok=True)
        arquivo.write_text(conteudo, encoding="utf-8")

    def commit(self, mensagem):
        self.git("add", "--all")
        self.git("commit", "--quiet", "--allow-empty", "-m", mensagem)
        return self.git("rev-parse", "HEAD")


class TesteComGit(unittest.TestCase):
    def setUp(self):
        self.pasta = tempfile.TemporaryDirectory()
        self.repo = RepositorioFalso(self.pasta.name)
        self.repo.gravar("supabase/migrations/0001_esquema.sql", "create table a (id int);\n")
        self.repo.gravar("supabase/migrations/0002_staging.sql", "create table b (id int);\n")
        self.publicado = self.repo.commit("base publicada")
        self.repo.git("branch", "producao")

    def tearDown(self):
        self.pasta.cleanup()

    def validar(self, commit="", versoes=frozenset({"0001", "0002"})):
        fatos = fatos_do_git(self.pasta.name, commit or "main", "main", "producao")
        fatos.versoes_aplicadas = set(versoes)
        return fatos, avaliar(fatos)

    def test_avanco_valido_com_migration_nova_ja_aplicada(self):
        self.repo.gravar("supabase/migrations/0003_marts.sql", "create view c as select 1;\n")
        self.repo.gravar("painel/pagina.tsx", "export default function Pagina() {}\n")
        novo = self.repo.commit("migration nova")
        fatos, resultado = self.validar(versoes={"0001", "0002", "0003"})
        self.assertEqual(fatos.commit, novo)
        self.assertEqual(fatos.base, self.publicado)
        self.assertTrue(resultado.aprovado, resultado.reprovacoes)
        self.assertEqual(resultado.migrations_novas, ["supabase/migrations/0003_marts.sql"])

    def test_tudo_em_dia_sem_migration_nova(self):
        self.repo.gravar("painel/pagina.tsx", "export default function Pagina() {}\n")
        self.repo.commit("só painel")
        _, resultado = self.validar()
        self.assertTrue(resultado.aprovado, resultado.reprovacoes)
        self.assertIn("O intervalo não traz migration nova.", resultado.conferido)

    def test_commit_fora_da_main(self):
        self.repo.git("checkout", "--quiet", "-b", "joao/rascunho")
        self.repo.gravar("painel/pagina.tsx", "rascunho\n")
        rascunho = self.repo.commit("rascunho")
        self.repo.git("checkout", "--quiet", "main")
        fatos, resultado = self.validar(commit=rascunho)
        self.assertFalse(fatos.na_main)
        self.assertFalse(resultado.aprovado)
        self.assertIn("não está na main", resultado.reprovacoes[0])

    def test_producao_que_nao_e_ancestral(self):
        self.repo.git("checkout", "--quiet", "producao")
        self.repo.gravar("painel/correcao.tsx", "correção direto no producao\n")
        self.repo.commit("correção fora da main")
        self.repo.git("checkout", "--quiet", "main")
        self.repo.gravar("painel/pagina.tsx", "nova\n")
        self.repo.commit("na main")
        fatos, resultado = self.validar()
        self.assertFalse(fatos.base_ancestral)
        self.assertEqual(len(resultado.reprovacoes), 1)
        self.assertIn("force push", resultado.reprovacoes[0])

    def test_migration_editada(self):
        self.repo.gravar("supabase/migrations/0002_staging.sql", "create table b (id bigint);\n")
        self.repo.commit("edita migration aplicada")
        _, resultado = self.validar()
        self.assertFalse(resultado.aprovado)
        self.assertIn("0002_staging.sql` já estava no producao e foi editada", resultado.reprovacoes[0])

    def test_migration_apagada_e_renomeada(self):
        self.repo.git("rm", "--quiet", "supabase/migrations/0001_esquema.sql")
        self.repo.git("mv", "supabase/migrations/0002_staging.sql", "supabase/migrations/0002_staging_novo.sql")
        self.repo.commit("apaga e renomeia")
        _, resultado = self.validar(versoes={"0001", "0002"})
        apagadas = [r for r in resultado.reprovacoes if "foi apagada ou renomeada" in r]
        self.assertEqual(len(apagadas), 2)
        self.assertFalse(resultado.aprovado)

    def test_migration_pendente_no_banco(self):
        self.repo.gravar("supabase/migrations/0003_marts.sql", "create view c as select 1;\n")
        self.repo.commit("migration nova")
        _, resultado = self.validar(versoes={"0001", "0002"})
        self.assertFalse(resultado.aprovado)
        self.assertEqual(len(resultado.reprovacoes), 1)
        self.assertIn("0003_marts.sql` ainda não foi aplicada", resultado.reprovacoes[0])
        self.assertIn("supabase db push", resultado.reprovacoes[0])

    def test_nada_a_publicar(self):
        _, resultado = self.validar()
        self.assertFalse(resultado.aprovado)
        self.assertIn("Não há nada a publicar", resultado.reprovacoes[0])


class TesteSemGit(unittest.TestCase):
    def fatos(self, **mudancas):
        base = dict(commit="b" * 40, base="a" * 40, na_main=True, base_ancestral=True,
                    linhas_migrations=["A\tsupabase/migrations/0085_nova.sql"], versoes_aplicadas={"0085"})
        base.update(mudancas)
        return Fatos(**base)

    def test_versao_vem_do_prefixo_do_arquivo(self):
        self.assertEqual(validar_publicacao.versao_migration("supabase/migrations/0084_condicao_parcela.sql"), "0084")
        self.assertEqual(validar_publicacao.versao_migration("supabase/migrations/20261219_x_y.sql"), "20261219")
        self.assertIsNone(validar_publicacao.versao_migration("supabase/migrations/LEIAME.md"))
        self.assertIsNone(validar_publicacao.versao_migration("supabase/migrations/semversao.sql"))

    def test_banco_sem_leitura_reprova(self):
        resultado = avaliar(self.fatos(versoes_aplicadas=None, erro_banco="OperationalError"))
        self.assertFalse(resultado.aprovado)
        self.assertIn("OperationalError", resultado.reprovacoes[0])
        self.assertIn("publicacao-banco", resultado.reprovacoes[0])

    def test_sem_database_url_reprova(self):
        fatos = self.fatos(versoes_aplicadas=None)
        validar_publicacao.completar_com_banco(fatos, "")
        resultado = avaliar(fatos)
        self.assertFalse(resultado.aprovado)
        self.assertIn("sem DATABASE_URL", resultado.reprovacoes[0])

    def test_resumo_diz_o_que_reprovou_e_o_que_passou(self):
        fatos = self.fatos(versoes_aplicadas=set())
        texto = validar_publicacao.resumo_markdown(fatos, avaliar(fatos))
        self.assertIn("## Validação mecânica reprovada", texto)
        self.assertIn("### O que reprovou", texto)
        self.assertIn("### O que passou", texto)
        self.assertIn("`supabase/migrations/0085_nova.sql`", texto)


if __name__ == "__main__":
    unittest.main()
