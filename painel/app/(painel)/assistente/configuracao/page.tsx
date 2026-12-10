import type { Metadata } from "next";
import { AvisoTelaEmpresa } from "@/componentes/CabecalhoEmpresa";
import { FormularioAssistente } from "@/componentes/FormularioAssistente";
import { perfilConfiguraAssistente, sessaoConfiguraAssistente } from "@/lib/assistente-configuracao";
import { lerConfiguracaoAssistente } from "@/lib/consultas/assistente-configuracao";
import { lerAcessoCarga } from "@/lib/consultas/carga-pedido";
import { mensagens } from "@/lib/mensagens";

export const metadata: Metadata = { title: "Configurar o assistente" };

const tela = "Configurar o assistente";

// Só o diretor em aal2. A ação e a função da 0081 conferem de novo; esconder a tela não protege a gravação.
export default async function PaginaConfiguracaoAssistente() {
  const acesso = await lerAcessoCarga();
  if (!perfilConfiguraAssistente(acesso.perfil) || !acesso.usuarioId) {
    return <AvisoTelaEmpresa tela={tela} mensagem={mensagens.assistenteConfiguracao.restrita} />;
  }
  if (!sessaoConfiguraAssistente(acesso.perfil, acesso.aal)) {
    return <AvisoTelaEmpresa tela={tela} mensagem={mensagens.assistenteConfiguracao.semSegundoFator} />;
  }

  const configuracao = await lerConfiguracaoAssistente();

  return (
    <>
      <header className="flex flex-col gap-2">
        <h1 className="font-serif text-[28px] font-semibold">{tela}</h1>
        <p className="max-w-3xl text-suave">
          Nome e imagem que todos desta construtora veem no botão Perguntar e nas respostas. Logo abaixo do nome, o
          painel sempre avisa que é um assistente de IA que responde só com os dados do painel.
        </p>
      </header>

      <section aria-labelledby="titulo-identidade-assistente" className="flex flex-col gap-4 secao">
        <h2 id="titulo-identidade-assistente" className="font-serif text-xl font-semibold">
          Nome e imagem
        </h2>
        <FormularioAssistente nome={configuracao.nome} avatarUrl={configuracao.avatarUrl} />
      </section>
    </>
  );
}
