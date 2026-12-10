import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CarimboCarga } from "@/componentes/CarimboCarga";
import { ChatAssistente } from "@/componentes/ChatAssistente";
import { ConvitesRecebidos } from "@/componentes/ConvitesRecebidos";
import { MenuLateral } from "@/componentes/MenuLateral";
import { configuracaoPadraoAssistente } from "@/lib/assistente-configuracao";
import { lerConfiguracaoAssistente } from "@/lib/consultas/assistente-configuracao";
import { exigirIdentidade } from "@/lib/consultas/identidade";
import { registrarPaginaPainel } from "@/lib/registro-requisicao";
import { caminhosAcesso, decidirDestino, perfilOperador } from "@/lib/supabase/nivel-acesso";
import { criarClienteServidor } from "@/lib/supabase/servidor";
import { lerNivelSessao } from "@/lib/supabase/sessao";

// getUser (em exigirIdentidade) valida no Auth; getClaims traz perfil e aal para o segundo fator.
// Devolve o código do perfil já lido, que o menu usa para decidir os itens sem outra consulta.
async function exigirSegundoFator(): Promise<string | null> {
  const supabase = await criarClienteServidor();
  const nivel = await lerNivelSessao(supabase, true);
  const destino = decidirDestino({ ...nivel, caminho: "/" });
  if (destino !== "liberado") redirect(caminhosAcesso[destino]);
  return nivel.perfil;
}

// Nome e imagem do cliente chegam depois da página: enquanto isso o botão já funciona com o padrão.
async function ChatAssistenteDoCliente() {
  const configuracao = await lerConfiguracaoAssistente();
  return <ChatAssistente nome={configuracao.nome} avatarUrl={configuracao.avatarUrl} />;
}

// O proxy já redireciona quem não entrou ou não passou pelo segundo fator; a checagem se repete aqui
// porque proxy sozinho não protege rota. A entrada da página vai para o monitor depois da resposta; quem
// não entrou não deixa linha, porque a função do banco exige usuário.
export default async function LayoutPainel({ children }: LayoutProps<"/">) {
  await registrarPaginaPainel();
  const identidade = await exigirIdentidade();
  const codigoPerfil = await exigirSegundoFator();

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <MenuLateral
        perfil={codigoPerfil === perfilOperador ? "Operador da plataforma" : identidade.perfil}
        codigoPerfil={codigoPerfil}
        construtora={identidade.construtora}
        clientes={identidade.clientes}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        {/* A data da carga fica no topo, como o "Atualizado em" do portal do cliente: quem lê o número vê de quando ele é. */}
        <div className="border-b border-borda px-4 py-3 md:px-12 print:px-0">
          <CarimboCarga />
        </div>
        <main className="flex flex-1 flex-col gap-10 px-4 py-6 md:px-12 md:py-9 print:p-0">
          {/* Convite de outra construtora aparece em qualquer tela; o operador entra pelo suporte e não recebe convite. */}
          {codigoPerfil !== perfilOperador && (
            <Suspense fallback={null}>
              <ConvitesRecebidos />
            </Suspense>
          )}
          {children}
        </main>
        {/* O operador da plataforma não lê dado de negócio, então não recebe o assistente. */}
        {codigoPerfil !== perfilOperador && (
          <Suspense fallback={<ChatAssistente {...configuracaoPadraoAssistente} />}>
            <ChatAssistenteDoCliente />
          </Suspense>
        )}
      </div>
    </div>
  );
}
