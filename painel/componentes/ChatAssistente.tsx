"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AvatarAssistente } from "@/componentes/AvatarAssistente";
import {
  acrescentarMensagem,
  apagarConversaDaAba,
  assinarConversaDaAba,
  conversaVazia,
  gravarConversaDaAba,
  lerConversaDaAba,
  montarTabelaCompacta,
  tamanhoMaximoPergunta,
  type ConversaChat,
  type MensagemChat,
  type TabelaCompacta,
} from "@/lib/assistente/conversa-chat";

const semConexao = "Não foi possível falar com o assistente. Confira a conexão e tente de novo.";
const semResposta = "O assistente não conseguiu responder agora. Tente de novo em alguns minutos.";
const telaCompleta = "/assistente";
const rotaSaida = "/sair";

// O painel fica 4,25rem acima da base do botão: 56px do botão mais um respiro de 12px. A folga que o layout
// reserva no fim da página para o botão está em lib/assistente/folga-botao.ts.
const baseBotao = "bottom-[max(1rem,env(safe-area-inset-bottom)_+_0.5rem)]";
const basePainel = "bottom-[calc(max(1rem,env(safe-area-inset-bottom)_+_0.5rem)_+_4.25rem)]";
const ladoDireito = "right-[max(1rem,env(safe-area-inset-right)_+_0.5rem)]";

function TabelaDaResposta({ tabela, aoAbrirTelaCompleta }: { tabela: TabelaCompacta; aoAbrirTelaCompleta: () => void }) {
  const escondidas = tabela.total - tabela.linhas.length;
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col gap-2">
        {tabela.linhas.map((linha, indice) => (
          <li key={indice} className="rounded-lg border border-borda p-2.5">
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
              {linha.map((celula, coluna) => (
                <div key={coluna} className="contents">
                  <dt className="text-suave">{tabela.rotulos[coluna]}</dt>
                  <dd className="text-right break-words tabular-nums">{celula}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      {escondidas > 0 && (
        <p className="text-sm text-suave">
          Mostrando {tabela.linhas.length} de {tabela.total} linhas. Para ver todas, faça a pergunta na{" "}
          <Link
            href={telaCompleta}
            onClick={aoAbrirTelaCompleta}
            className="text-destaque-forte underline underline-offset-4"
          >
            tela completa
          </Link>
          .
        </p>
      )}
    </div>
  );
}

// nome e avatarUrl vêm da configuração do cliente (0081); sem ela, "Assistente" e a imagem padrão.
// idUsuario separa a conversa guardada na aba por pessoa; sem ele a conversa vale para a aba.
export function ChatAssistente({
  nome,
  avatarUrl,
  idUsuario = null,
}: {
  nome: string;
  avatarUrl: string | null;
  idUsuario?: string | null;
}) {
  const caminho = usePathname();
  const [aberto, setAberto] = useState(false);
  const [carregando, setCarregando] = useState(false);
  // No servidor e na hidratação a conversa é vazia; a guardada na aba entra logo depois, sem divergir do HTML.
  const { mensagens, rascunho: entrada } = useSyncExternalStore(
    assinarConversaDaAba,
    () => lerConversaDaAba(idUsuario),
    () => conversaVazia,
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const gatilhoRef = useRef<HTMLButtonElement>(null);

  // Na tela completa o mesmo assistente já ocupa a página; o botão ali seria um segundo caminho para o mesmo lugar.
  const naTelaCompleta = caminho === telaCompleta || caminho.startsWith(`${telaCompleta}/`);

  function mudarConversa(mudanca: (atual: ConversaChat) => ConversaChat) {
    gravarConversaDaAba(idUsuario, mudanca(lerConversaDaAba(idUsuario)));
  }

  // O foco volta ao campo só depois que ele deixa de estar desativado; antes disso o navegador ignora.
  useEffect(() => {
    if (aberto && !carregando) inputRef.current?.focus();
  }, [aberto, carregando]);

  useEffect(() => {
    const semAnimacao = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    containerRef.current?.scrollTo({ top: containerRef.current.scrollHeight, behavior: semAnimacao ? "auto" : "smooth" });
  }, [mensagens, aberto]);

  // Sair é um formulário comum, que recarrega a página: a conversa guardada é apagada no envio dele, para não
  // ficar na aba depois que a pessoa saiu.
  useEffect(() => {
    function apagarAoSair(evento: SubmitEvent) {
      const formulario = evento.target;
      if (formulario instanceof HTMLFormElement && new URL(formulario.action).pathname === rotaSaida) apagarConversaDaAba();
    }
    document.addEventListener("submit", apagarAoSair);
    return () => document.removeEventListener("submit", apagarAoSair);
  }, []);

  async function enviarPergunta(e: React.FormEvent) {
    e.preventDefault();
    const pergunta = entrada.trim();
    if (!pergunta) return;

    mudarConversa((atual) => ({ ...acrescentarMensagem(atual, { tipo: "usuario", texto: pergunta }), rascunho: "" }));
    setCarregando(true);

    // Na falha a pergunta volta para o campo, a não ser que a pessoa já tenha começado a escrever outra.
    const responder = (mensagem: MensagemChat) =>
      mudarConversa((atual) => ({
        ...acrescentarMensagem(atual, mensagem),
        rascunho: mensagem.erro && !atual.rascunho ? pergunta : atual.rascunho,
      }));

    try {
      const res = await fetch("/api/assistente", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pergunta }),
      });

      const dados = await res.json();

      if (!res.ok || !dados.ok) {
        responder({ tipo: "assistente", texto: typeof dados.erro === "string" && dados.erro ? dados.erro : semResposta, erro: true });
      } else {
        const texto = typeof dados.texto === "string" && dados.texto ? dados.texto : semResposta;
        // Sem redação o texto aponta para "a tabela abaixo", e o chat não tem a tabela da tela completa.
        const tabela = dados.soTabela === true ? montarTabelaCompacta(dados.tabela) : null;
        responder({ tipo: "assistente", texto, ...(tabela ? { tabela } : {}) });
      }
    } catch {
      // Mensagem do navegador ("Failed to fetch") ou JSON quebrado não dizem ao usuário o que fazer.
      responder({ tipo: "assistente", texto: semConexao, erro: true });
    } finally {
      setCarregando(false);
    }
  }

  function fechar() {
    setAberto(false);
    gatilhoRef.current?.focus();
  }

  // Diálogo não modal: a tela atrás continua usável, então o Esc só fecha quando o foco está no painel ou no botão.
  function fecharComEsc(evento: React.KeyboardEvent) {
    if (evento.key === "Escape" && aberto) {
      evento.stopPropagation();
      fechar();
    }
  }

  if (naTelaCompleta) return null;

  // No celular o botão é só o avatar, redondo: com o texto ele cobriria os números da tela. O nome vai no aria-label.
  return (
    <div className="print:hidden">
      <button
        ref={gatilhoRef}
        type="button"
        onClick={() => (aberto ? fechar() : setAberto(true))}
        onKeyDown={fecharComEsc}
        aria-label={aberto ? "Fechar o assistente" : "Perguntar ao assistente"}
        aria-expanded={aberto}
        aria-controls="chat-assistente"
        className={`group fixed z-40 flex size-14 cursor-pointer items-center justify-center rounded-full bg-menu text-[15px] font-semibold text-menu-texto shadow-[0_4px_12px_rgb(16_24_40/0.18)] outline-offset-4 hover:bg-menu-ativo ${baseBotao} ${ladoDireito}`}
      >
        {aberto && (
          <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M5 5l10 10M15 5L5 15" strokeLinecap="round" />
          </svg>
        )}
        <AvatarAssistente url={avatarUrl} className={`size-10 ${aberto ? "hidden" : ""}`} />
        {/* Redondo em toda largura, para cobrir o mínimo da tela; com mouse, o nome aparece ao lado. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-full mr-3 hidden rounded-lg bg-menu px-3 py-1.5 text-sm whitespace-nowrap text-menu-texto opacity-0 shadow-[0_4px_12px_rgb(16_24_40/0.18)] group-hover:opacity-100 group-focus-visible:opacity-100 motion-safe:transition-opacity pointer-fine:block"
        >
          {aberto ? "Fechar" : "Perguntar"}
        </span>
      </button>

      {aberto && (
        <div
          id="chat-assistente"
          role="dialog"
          aria-labelledby="titulo-chat-assistente"
          onKeyDown={fecharComEsc}
          className={`fixed z-40 flex flex-col overflow-hidden rounded-2xl border border-borda bg-superficie text-texto shadow-[0_12px_32px_rgb(16_24_40/0.16)] ${basePainel} ${ladoDireito} top-[max(1rem,env(safe-area-inset-top)_+_0.5rem)] left-4 sm:top-auto sm:left-auto sm:h-[min(70vh,40rem)] sm:w-[400px] motion-safe:transition-[opacity,translate] motion-safe:duration-200 motion-safe:starting:translate-y-2 motion-safe:starting:opacity-0`}
        >
          <div className="flex items-center gap-3 border-b border-borda py-2.5 pr-2 pl-4">
            <AvatarAssistente url={avatarUrl} className="size-9 text-suave" />
            <div className="min-w-0 flex-1">
              <h2 id="titulo-chat-assistente" className="truncate text-base leading-tight font-semibold">
                {nome}
              </h2>
              {/* Com foto e nome de gente, quem lê precisa saber que não é uma pessoa respondendo. */}
              <p className="text-xs text-suave">Assistente de IA. Responde só com os dados do painel.</p>
              <Link
                href={telaCompleta}
                onClick={() => setAberto(false)}
                className="text-sm text-destaque-forte hover:underline hover:underline-offset-4"
              >
                Abrir tela completa
              </Link>
            </div>
            <button
              type="button"
              onClick={fechar}
              className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-suave hover:bg-trilho hover:text-texto"
              aria-label="Fechar o assistente"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M5 5l10 10M15 5L5 15" strokeLinecap="round" />
              </svg>
            </button>
          </div>

          <div
            ref={containerRef}
            aria-live="polite"
            className="flex flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-4 py-4"
          >
            {mensagens.length === 0 && (
              <p className="text-sm text-suave">
                Pergunte sobre as obras, vendas, custos ou recebíveis. A resposta usa só os números que o seu perfil
                pode ver.
              </p>
            )}

            {mensagens.map((msg, i) => (
              <div key={i} className={`flex flex-col gap-1 ${msg.tipo === "usuario" ? "border-l-2 border-borda pl-3" : ""}`}>
                {msg.tipo === "usuario" ? (
                  <p className="text-xs font-semibold text-suave">Você</p>
                ) : (
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-suave">
                    <AvatarAssistente url={avatarUrl} className="size-5" />
                    {nome}
                  </p>
                )}
                <p className={`text-[15px] leading-relaxed ${msg.erro ? "text-alerta" : ""}`}>{msg.texto}</p>
                {msg.tabela && <TabelaDaResposta tabela={msg.tabela} aoAbrirTelaCompleta={() => setAberto(false)} />}
              </div>
            ))}

            {carregando && (
              <p role="status" className="text-sm text-suave">
                Consultando os números...
              </p>
            )}
          </div>

          <form onSubmit={enviarPergunta} className="flex gap-2 border-t border-borda px-4 py-3">
            <label htmlFor="pergunta-chat" className="sr-only">
              Sua pergunta
            </label>
            <input
              id="pergunta-chat"
              ref={inputRef}
              type="text"
              placeholder="Sua pergunta"
              value={entrada}
              onChange={(e) => {
                const rascunho = e.target.value;
                mudarConversa((atual) => ({ ...atual, rascunho }));
              }}
              disabled={carregando}
              maxLength={tamanhoMaximoPergunta}
              className="min-h-11 min-w-0 flex-1 rounded-lg border border-borda px-3 text-[15px] disabled:bg-trilho"
            />
            <button
              type="submit"
              disabled={carregando || !entrada.trim()}
              className="min-h-11 cursor-pointer rounded-lg bg-menu px-4 text-sm font-semibold text-menu-texto hover:bg-menu-ativo disabled:cursor-not-allowed disabled:bg-trilho disabled:text-suave"
            >
              Enviar
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
