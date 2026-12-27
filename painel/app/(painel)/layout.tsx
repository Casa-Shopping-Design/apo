import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AtualizarAoVoltar } from "@/componentes/AtualizarAoVoltar";
import { AvisoSemConexao } from "@/componentes/AvisoSemConexao";
import { CarimboCarga } from "@/componentes/CarimboCarga";
import { ChatAssistente } from "@/componentes/ChatAssistente";
import { ConvitesRecebidos } from "@/componentes/ConvitesRecebidos";
import { FaixaConvites } from "@/componentes/FaixaConvites";
import { MenuLateral } from "@/componentes/MenuLateral";
import { MolduraAcesso } from "@/componentes/MolduraAcesso";
import { RodapePagina } from "@/componentes/RodapePagina";
import { RodapePainel } from "@/componentes/RodapePainel";
import { configuracaoPadraoAssistente } from "@/lib/assistente-configuracao";
import { lerConfiguracaoAssistente } from "@/lib/consultas/assistente-configuracao";
import { listarMeusConvites } from "@/lib/consultas/convites";
import { exigirIdentidade } from "@/lib/consultas/identidade";
import { registrarPaginaPainel } from "@/lib/registro-requisicao";
import { caminhosAcesso, decidirDestino, perfilOperador } from "@/lib/supabase/nivel-acesso";
import { criarClienteServidor } from "@/lib/supabase/servidor";
import { lerNivelSessao } from "@/lib/supabase/sessao";
import { mensagens } from "@/lib/mensagens";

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
async function ChatAssistenteDoCliente({ idUsuario }: { idUsuario: string }) {
  const configuracao = await lerConfiguracaoAssistente();
  return <ChatAssistente nome={configuracao.nome} avatarUrl={configuracao.avatarUrl} idUsuario={idUsuario} />;
}

// O proxy já redireciona quem não entrou ou não passou pelo segundo fator; a checagem se repete aqui
// porque proxy sozinho não protege rota. A entrada da página vai para o monitor depois da resposta; quem
// não entrou não deixa linha, porque a função do banco exige usuário.
export default async function LayoutPainel({ children }: LayoutProps<"/">) {
  await registrarPaginaPainel();
  const identidade = await exigirIdentidade();
  const codigoPerfil = await exigirSegundoFator();
  const temAssistente = codigoPerfil !== perfilOperador;

  // Cliente suspenso ou vínculo removido: o banco já não devolve nenhum cliente para a pessoa, e o painel
  // abriria vazio, com telas dizendo para pedir acesso ao administrador. A tela diz o que aconteceu. Quem
  // acabou de criar a senha e ainda não aceitou o convite também não tem cliente: a faixa do convite vem
  // primeiro, e o texto de sem acesso só aparece para quem não tem convite a responder.
  if (temAssistente && identidade.clientes.length === 0) {
    const convites = await listarMeusConvites();
    return (
      <MolduraAcesso>
        {convites.length > 0 ? (
          <FaixaConvites convites={convites} />
        ) : (
          <div className="flex flex-col gap-5">
            <h1 className="font-serif text-[28px] leading-tight font-semibold">{mensagens.acesso.semAcessoAtivoTitulo}</h1>
            <p className="leading-relaxed">{mensagens.acesso.semAcessoAtivo}</p>
          </div>
        )}
        <form action="/sair" method="post">
          <button
            type="submit"
            className="min-h-12 w-full cursor-pointer rounded-lg border border-borda bg-superficie text-base font-semibold text-texto hover:bg-trilho"
          >
            Sair
          </button>
        </form>
      </MolduraAcesso>
    );
  }
  // A conversa guardada na aba vale para a pessoa e para o cliente: quem troca de cliente no menu não leva
  // as respostas do anterior para o seguinte.
  const clienteAtual = identidade.clientes.find((cliente) => cliente.atual)?.id ?? "";
  const chaveConversa = `${identidade.usuarioId}:${clienteAtual}`;

  return (
    <div id="topo" className="flex min-h-dvh flex-col md:flex-row">
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-menu focus:px-4 focus:py-3 focus:text-menu-texto"
      >
        Pular para o conteúdo
      </a>
      <MenuLateral
        perfil={codigoPerfil === perfilOperador ? "Operador da plataforma" : identidade.perfil}
        codigoPerfil={codigoPerfil}
        construtora={identidade.construtora}
        clientes={identidade.clientes}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <AvisoSemConexao />
        <AtualizarAoVoltar />
        {/* A data da carga fica no topo, como o "Atualizado em" do portal do cliente: quem lê o número vê de quando ele é. */}
        <div className="border-b border-borda px-4 py-3 md:px-12 print:px-0">
          <CarimboCarga />
        </div>
        <main id="conteudo" tabIndex={-1} className="flex flex-1 flex-col gap-10 px-4 py-6 outline-none md:px-12 md:py-9 print:p-0">
          {/* Convite de outra construtora aparece em qualquer tela; o operador entra pelo suporte e não recebe convite. */}
          {temAssistente && (
            <Suspense fallback={null}>
              <ConvitesRecebidos />
            </Suspense>
          )}
          {children}
        </main>
        <Suspense fallback={<RodapePagina folgaAssistente={temAssistente} />}>
          <RodapePainel folgaAssistente={temAssistente} />
        </Suspense>
        {/* O operador da plataforma não lê dado de negócio, então não recebe o assistente. */}
        {temAssistente && (
          <Suspense fallback={<ChatAssistente {...configuracaoPadraoAssistente} idUsuario={chaveConversa} />}>
            <ChatAssistenteDoCliente idUsuario={chaveConversa} />
          </Suspense>
        )}
      </div>
    </div>
  );
}
