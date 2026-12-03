"""Base de teste num banco de clientes: cadastro (cadastrar_base_teste.py), trava da carga da demo contra
tenant de cliente (carregar_demo.py) e a conferência de isolamento entre tenants (conferir_isolamento_tenants.py).

Os casos com banco rodam contra o Supabase local; tenants, contas e a view de sabotagem são apagados no fim.
"""

import sys
import unittest
import uuid
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from teste_carregar_origem import banco_local  # noqa: E402
from cadastrar_base_teste import cadastrar, ler_argumentos  # noqa: E402


class TesteArgumentos(unittest.TestCase):
    def test_padrao_e_emails_repetidos(self):
        argumentos = ler_argumentos(["--diretor-email", "a@teste.invalid", "--diretor-email", "b@teste.invalid"])
        self.assertEqual(argumentos.conta_origem, "base-teste")
        self.assertEqual(argumentos.diretor_email, ["a@teste.invalid", "b@teste.invalid"])
        self.assertEqual(argumentos.gerente_email, [])


@unittest.skipUnless(banco_local(), "DATABASE_URL local não definida")
class TesteNoBanco(unittest.TestCase):
    def setUp(self):
        import psycopg
        self.conexao = psycopg.connect(banco_local())
        self.sufixo = uuid.uuid4().hex[:8]
        self.conta = f"teste-{self.sufixo}"
        self.conta_cliente = f"teste-{self.sufixo}-cliente"
        self.emails = {perfil: f"{perfil}.{self.sufixo}@teste.invalid" for perfil in ("diretor", "socio", "gerente")}
        self.usuarios = {}
        for perfil, email in self.emails.items():
            self.usuarios[perfil] = self.conexao.execute(
                "insert into auth.users (id, email) values (gen_random_uuid(), %s) returning id", (email,)).fetchone()[0]
        self.cliente = self.conexao.execute(
            "insert into app.tenant (razao_social, conta_origem) values ('Cliente do teste', %s) returning id",
            (self.conta_cliente,)).fetchone()[0]
        self.conexao.commit()
        self.view_sabotagem = None

    def tearDown(self):
        self.conexao.rollback()
        if self.view_sabotagem:
            self.conexao.execute(f"drop view if exists marts.{self.view_sabotagem}")
        self.conexao.execute("delete from app.tenant where conta_origem like %s", (f"teste-{self.sufixo}%",))
        self.conexao.execute("delete from auth.users where email like %s", (f"%.{self.sufixo}@teste.invalid",))
        self.conexao.commit()
        self.conexao.close()

    def cadastrar(self, *extras):
        return cadastrar(self.conexao, ler_argumentos(["--conta-origem", self.conta, *extras]))

    def cadastrar_com_usuarios(self):
        return self.cadastrar("--diretor-email", self.emails["diretor"], "--leitura-email", self.emails["socio"],
                              "--gerente-email", self.emails["gerente"])

    def test_cria_tenant_de_teste_com_obras_e_vinculos_e_repete_sem_duplicar(self):
        linhas, tenant = self.cadastrar_com_usuarios()
        self.assertIn("tenant de teste: criado", linhas)
        self.assertIn("obras: 3 nova(s) de 3", linhas)
        self.assertEqual(self.conexao.execute("select finalidade from app.tenant where id = %s", (tenant,)).fetchone()[0],
                         "teste")
        perfis = dict(self.conexao.execute(
            "select user_id, perfil from app.usuario_tenant where tenant_id = %s", (tenant,)).fetchall())
        self.assertEqual(perfis, {self.usuarios["diretor"]: "diretor", self.usuarios["socio"]: "leitura",
                                  self.usuarios["gerente"]: "gerente_obra"})
        obras_por_usuario = dict(self.conexao.execute(
            "select ucc.user_id, array_agg(cc.id_origem order by cc.id_origem) from app.usuario_centro_custo ucc "
            "join app.centro_custo cc on cc.id = ucc.centro_custo_id where ucc.tenant_id = %s group by 1",
            (tenant,)).fetchall())
        self.assertEqual(obras_por_usuario, {self.usuarios["socio"]: [101, 102, 103], self.usuarios["gerente"]: [101]})

        linhas, de_novo = self.cadastrar_com_usuarios()
        self.assertEqual(de_novo, tenant)
        self.assertIn("tenant de teste: já existia", linhas)
        self.assertIn("obras: 0 nova(s) de 3", linhas)
        self.assertEqual(self.conexao.execute(
            "select count(*) from app.usuario_centro_custo where tenant_id = %s", (tenant,)).fetchone()[0], 4)

    def test_conta_de_origem_de_cliente_e_recusada(self):
        with self.assertRaisesRegex(ValueError, "finalidade cliente"):
            cadastrar(self.conexao, ler_argumentos(["--conta-origem", self.conta_cliente]))
        self.conexao.rollback()
        self.assertEqual(self.conexao.execute(
            "select count(*) from app.centro_custo where tenant_id = %s", (self.cliente,)).fetchone()[0], 0)

    def test_conta_sem_login_aparece_no_relatorio(self):
        linhas, _ = self.cadastrar("--financeiro-email", f"ninguem.{self.sufixo}@teste.invalid")
        self.assertTrue(any("conta não existe" in linha for linha in linhas))

    def test_carga_da_demo_so_grava_em_tenant_ficticio(self):
        from carregar_demo import conferir_tenant_ficticio

        _, tenant = self.cadastrar()
        conferir_tenant_ficticio(self.conexao, tenant)
        with self.assertRaisesRegex(SystemExit, "finalidade cliente"):
            conferir_tenant_ficticio(self.conexao, self.cliente)
        with self.assertRaisesRegex(SystemExit, "nao existe"):
            conferir_tenant_ficticio(self.conexao, uuid.uuid4())

    def test_conferencia_nao_acha_vazamento_e_acusa_view_aberta(self):
        import psycopg
        from conferir_isolamento_tenants import conferir

        _, tenant = self.cadastrar_com_usuarios()
        self.conexao.execute(
            "insert into app.centro_custo (tenant_id, id_origem, nome) values (%s, 101, 'Obra do cliente')", (self.cliente,))
        self.conexao.execute(
            "insert into app.usuario_tenant (user_id, tenant_id, perfil) values (%s, %s, 'diretor')",
            (self.usuarios["diretor"], self.cliente))
        self.conexao.execute(
            "insert into staging.parcela_receber (tenant_id, centro_custo_id, id_origem, contrato_id_origem, vencimento, "
            "valor_original) select tenant_id, id, 1, id_origem, '2026-01-10', 1000 from app.centro_custo "
            "where tenant_id in (%s, %s)", (tenant, self.cliente))
        self.conexao.commit()

        def resultados_do_teste():
            with psycopg.connect(banco_local()) as leitura:
                resultados, _ = conferir(leitura)
            return [r for r in resultados if r.tenant in (self.conta, self.conta_cliente)]

        resultados = resultados_do_teste()
        # O diretor tem vínculo nos dois tenants e é conferido em cada um; o vínculo dele no outro não conta.
        self.assertEqual(len(resultados), 4)
        self.assertEqual([r.vazamentos for r in resultados], [[], [], [], []])
        self.assertTrue(all(r.linhas_visiveis > 0 for r in resultados))

        self.view_sabotagem = f"vazamento_{self.sufixo}"
        # View sem RLS que devolve uma linha com o tenant do cliente: o caso que a conferência precisa acusar.
        self.conexao.execute(f"create view marts.{self.view_sabotagem} as select '{self.cliente}'::uuid as tenant_id")
        self.conexao.execute(f"grant select on marts.{self.view_sabotagem} to authenticated")
        self.conexao.commit()
        acusados = {r.perfil for r in resultados_do_teste() if r.vazamentos}
        self.assertEqual(acusados, {"diretor", "leitura", "gerente_obra"})


if __name__ == "__main__":
    unittest.main()
