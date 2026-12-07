import type { Metadata } from "next";
import { AvisoTelaEmpresa } from "@/componentes/CabecalhoEmpresa";
import { ConviteUsuario, TabelaUsuarios } from "@/componentes/GestaoUsuarios";
import { lerAcessoCarga } from "@/lib/consultas/carga-pedido";
import { listarObrasCliente, listarUsuariosCliente } from "@/lib/consultas/usuarios-cliente";
import { mensagens } from "@/lib/mensagens";
import { perfilVeUsuarios, sessaoGerenciaUsuarios } from "@/lib/usuarios-cliente";

export const metadata: Metadata = { title: "Usuários" };

const tela = "Usuários";

// Só o diretor em aal2. As duas leituras rodam com o JWT dele: app.listar_usuarios_cliente confere de novo
// perfil e segundo fator, e o RLS de app.centro_custo entrega as obras do cliente ativo.
export default async function PaginaUsuarios() {
  const acesso = await lerAcessoCarga();
  if (!perfilVeUsuarios(acesso.perfil) || !acesso.usuarioId) {
    return <AvisoTelaEmpresa tela={tela} mensagem={mensagens.usuarios.restrita} />;
  }
  if (!sessaoGerenciaUsuarios(acesso.perfil, acesso.aal)) {
    return <AvisoTelaEmpresa tela={tela} mensagem={mensagens.usuarios.semSegundoFator} />;
  }

  const [usuarios, obras] = await Promise.all([listarUsuariosCliente().catch(() => null), listarObrasCliente().catch(() => null)]);
  if (usuarios === null || obras === null) {
    return <AvisoTelaEmpresa tela={tela} mensagem={mensagens.usuarios.listaIndisponivel} erro />;
  }

  return (
    <>
      <header className="flex flex-col gap-2">
        <h1 className="font-serif text-[28px] font-semibold">{tela}</h1>
        <p className="max-w-3xl text-suave">
          Quem tem acesso a esta construtora, com qual perfil e em quais obras. Toda mudança fica registrada na auditoria.
        </p>
      </header>

      <section aria-labelledby="titulo-convite" className="flex flex-col gap-4 secao">
        <h2 id="titulo-convite" className="font-serif text-xl font-semibold">
          Convidar pessoa
        </h2>
        <p className="max-w-3xl text-suave">
          Quem ainda não tem conta no APO recebe um e-mail para criar a senha. O acesso só começa quando a pessoa aceita o
          convite no painel, em até 7 dias. Diretor e financeiro cadastram o aplicativo autenticador logo depois do aceite.
        </p>
        <ConviteUsuario obras={obras} />
      </section>

      <section aria-labelledby="titulo-pessoas" className="flex flex-col gap-4 secao">
        <h2 id="titulo-pessoas" className="font-serif text-xl font-semibold">
          Pessoas e convites
        </h2>
        <p className="max-w-3xl text-suave">
          Bloquear tira a pessoa de todos os aparelhos e fecha os dados na hora. Ninguém muda o próprio perfil nem bloqueia a
          própria conta, e a construtora sempre fica com um diretor ativo.
        </p>
        <TabelaUsuarios usuarios={usuarios} obras={obras} usuarioAtual={acesso.usuarioId} />
      </section>
    </>
  );
}
