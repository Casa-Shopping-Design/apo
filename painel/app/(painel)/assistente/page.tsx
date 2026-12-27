import type { Metadata } from "next";
import { AvatarAssistente } from "@/componentes/AvatarAssistente";
import { PerguntaLivre } from "@/componentes/PerguntaLivre";
import { RespostaPergunta } from "@/componentes/RespostaPergunta";
import { TrazerParaVista } from "@/componentes/TrazerParaVista";
import { lerConfiguracaoAssistente } from "@/lib/consultas/assistente-configuracao";
import { listarHistorico, type Historico } from "@/lib/consultas/historico-assistente";
import {
  responderPerguntaPronta,
  type RespostaPerguntaPronta,
} from "@/lib/consultas/perguntas-prontas";
import { agruparPorAssunto, type GrupoPerguntas } from "@/lib/assuntos-perguntas";
import { lerFinalidadeTenant, lerPerfilAtual } from "@/lib/consultas/perfil";
import { mensagens } from "@/lib/mensagens";
import { buscarPerguntaPronta, perguntasProntasDoPerfil, type IdPerguntaPronta } from "@/lib/perguntas-prontas";
import { formatarData } from "@/lib/formatar";
import { limiteLinhasConsulta } from "@/lib/validador-sql";

export const metadata: Metadata = { title: "Assistente" };

async function responder(id: IdPerguntaPronta): Promise<RespostaPerguntaPronta | null> {
  try {
    return await responderPerguntaPronta(id);
  } catch {
    return null;
  }
}

async function lerHistorico(): Promise<Historico | null> {
  try {
    return await listarHistorico();
  } catch {
    return null;
  }
}

const situacaoPergunta: Record<string, string> = {
  pendente: "Em andamento",
  ok: "Respondida",
  recusada: "Recusada",
  erro: "Não executada",
};

function HistoricoPerguntas({ historico }: { historico: Historico | null }) {
  return (
    <section aria-labelledby="titulo-historico" className="flex flex-col gap-2">
      <h2 id="titulo-historico" className="font-serif text-xl font-semibold">
        Suas últimas perguntas
      </h2>
      {!historico && <p role="alert">{mensagens.assistente.historicoIndisponivel}</p>}
      {historico && historico.perguntas.length === 0 && (
        <p className="text-suave">Você ainda não fez perguntas com suas palavras.</p>
      )}
      {historico && historico.perguntas.length > 0 && (
        <ul className="flex flex-col gap-2">
          {historico.perguntas.map((registro) => (
            <li key={registro.id} className="rounded-lg border border-borda bg-superficie p-3">
              <p className="font-medium">{registro.pergunta}</p>
              <p className="text-sm text-suave">
                {formatarData(registro.criado_em)}, {situacaoPergunta[registro.resultado] ?? registro.resultado}
                {registro.resultado === "ok" && registro.linhas_devolvidas !== null &&
                  `, ${registro.linhas_devolvidas === 1 ? "1 linha" : `${registro.linhas_devolvidas} linhas`}`}
              </p>
              {historico.diretor && registro.sql_executado && (
                <details className="not-open:-mb-3">
                  <summary className="w-fit cursor-pointer py-3 text-sm font-medium">Ver a consulta</summary>
                  <pre className="overflow-x-auto text-xs whitespace-pre-wrap">{registro.sql_executado}</pre>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// Um grupo por assunto, recolhido: no celular a lista inteira passaria de trinta botões em fila. Abre o grupo
// da pergunta escolhida ou, sem escolha, o primeiro, para a tela já mostrar exemplos do que dá para perguntar.
function PerguntasProntas({
  grupos,
  idEscolhida,
}: {
  grupos: GrupoPerguntas<{ id: IdPerguntaPronta; pergunta: string }>[];
  idEscolhida: IdPerguntaPronta | undefined;
}) {
  if (grupos.length === 0) return null;
  const assuntoAberto =
    grupos.find((grupo) => grupo.perguntas.some((opcao) => opcao.id === idEscolhida))?.assunto ?? grupos[0].assunto;
  return (
    <section aria-labelledby="titulo-perguntas-prontas" className="flex flex-col gap-3">
      <h2 id="titulo-perguntas-prontas" className="font-serif text-xl font-semibold">
        Perguntas prontas
      </h2>
      <form action="/assistente#resposta" method="get" className="flex flex-col gap-2">
        {grupos.map((grupo) => (
          <details key={grupo.assunto} open={grupo.assunto === assuntoAberto} className="rounded-lg border border-borda bg-superficie">
            <summary className="cursor-pointer px-4 py-2.5 font-semibold">
              {grupo.rotulo}{" "}
              <span className="font-normal text-suave">
                ({grupo.perguntas.length === 1 ? "1 pergunta" : `${grupo.perguntas.length} perguntas`})
              </span>
            </summary>
            <div className="grid gap-2 px-4 pb-4 md:grid-cols-2">
              {grupo.perguntas.map((opcao) => {
                const escolhida = opcao.id === idEscolhida;
                return (
                  <button
                    key={opcao.id}
                    type="submit"
                    name="pergunta"
                    value={opcao.id}
                    aria-pressed={escolhida}
                    className={`min-h-12 cursor-pointer rounded-lg border px-4 py-2.5 text-left text-[15px] ${
                      escolhida
                        ? "border-menu bg-menu font-semibold text-menu-texto"
                        : "border-borda bg-superficie hover:border-texto"
                    }`}
                  >
                    {opcao.pergunta}
                  </button>
                );
              })}
            </div>
          </details>
        ))}
      </form>
    </section>
  );
}

// A pergunta escolhida vem na URL só como id; qualquer valor fora da lista do perfil é ignorado
// e nunca chega a uma consulta. Perfil que não deu para ler vê só as perguntas sem restrição.
export default async function PaginaAssistente({
  searchParams,
}: {
  searchParams: Promise<{ [chave: string]: string | string[] | undefined }>;
}) {
  const { pergunta: idPedido } = await searchParams;
  const idTexto = typeof idPedido === "string" ? idPedido : undefined;
  const [perfil, finalidade] = await Promise.all([
    lerPerfilAtual().catch(() => null),
    lerFinalidadeTenant().catch(() => null),
  ]);
  const grupos = agruparPorAssunto(perguntasProntasDoPerfil(perfil, finalidade));
  const pergunta = buscarPerguntaPronta(idTexto, perfil, finalidade);
  const [resposta, historico, configuracao] = await Promise.all([
    pergunta ? responder(pergunta.id) : null,
    lerHistorico(),
    lerConfiguracaoAssistente(),
  ]);

  return (
    <>
      <header className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <AvatarAssistente url={configuracao.avatarUrl} className="size-12 text-suave" />
          <div className="min-w-0">
            <h1 className="font-serif text-[28px] font-semibold">{configuracao.nome}</h1>
            <p className="text-sm text-suave">Assistente de IA. Responde só com os dados do painel.</p>
          </div>
        </div>
        <p className="max-w-2xl text-suave">
          Escreva a sua pergunta ou escolha uma das prontas, logo abaixo. A resposta sai direto das tabelas do
          painel, só com as obras liberadas para o seu perfil.
        </p>
      </header>

      <PerguntaLivre limiteLinhas={limiteLinhasConsulta} semDados={mensagens.assistente.semDados} />

      {/* A resposta da pergunta pronta fica acima da lista: o envio recarrega a tela e a âncora traz a pessoa
          para cá, sem precisar passar pelas perguntas de novo. */}
      {idTexto !== undefined && (
        <div id="resposta" className="flex flex-col gap-3">
          <TrazerParaVista idAlvo="resposta" chave={idTexto} />
          {!pergunta && <p role="alert">{mensagens.assistente.perguntaDesconhecida}</p>}

          {pergunta && !resposta && (
            <p role="alert" className="text-alerta">
              {mensagens.assistente.indisponivel}
            </p>
          )}

          {pergunta && resposta && (
            <RespostaPergunta
              pergunta={pergunta}
              linhas={resposta.linhas}
              consultadoEm={resposta.consultadoEm}
              limiteLinhas={limiteLinhasConsulta}
            />
          )}
        </div>
      )}

      <PerguntasProntas grupos={grupos} idEscolhida={pergunta?.id} />

      <HistoricoPerguntas historico={historico} />
    </>
  );
}
