"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useEffect, useState } from "react";
import { IconeAssistente } from "@/componentes/IconeAssistente";

type Mensagem = { tipo: "usuario" | "assistente"; texto: string; erro?: boolean };

const semConexao = "Não foi possível falar com o assistente. Confira a conexão e tente de novo.";
const semResposta = "O assistente não conseguiu responder agora. Tente de novo em alguns minutos.";
const telaCompleta = "/assistente";

// O painel fica 4,25rem acima da base do botão: 56px do botão mais um respiro de 12px.
const baseBotao = "bottom-[max(1rem,env(safe-area-inset-bottom)_+_0.5rem)]";
const basePainel = "bottom-[calc(max(1rem,env(safe-area-inset-bottom)_+_0.5rem)_+_4.25rem)]";
const ladoDireito = "right-[max(1rem,env(safe-area-inset-right)_+_0.5rem)]";
const gradiente = "bg-linear-to-br from-destaque to-destaque-lima text-white";

export function ChatAssistente() {
  const caminho = usePathname();
  const [aberto, setAberto] = useState(false);
  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [entrada, setEntrada] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const gatilhoRef = useRef<HTMLButtonElement>(null);

  // Na tela completa o mesmo assistente já ocupa a página; o botão ali seria um segundo caminho para o mesmo lugar.
  const naTelaCompleta = caminho === telaCompleta || caminho.startsWith(`${telaCompleta}/`);

  // O foco volta ao campo só depois que ele deixa de estar desativado; antes disso o navegador ignora.
  useEffect(() => {
    if (aberto && !carregando) inputRef.current?.focus();
  }, [aberto, carregando]);

  useEffect(() => {
    containerRef.current?.scrollTo({ top: containerRef.current.scrollHeight, behavior: "smooth" });
  }, [mensagens]);

  async function enviarPergunta(e: React.FormEvent) {
    e.preventDefault();
    if (!entrada.trim()) return;

    const pergunta = entrada.trim();
    setEntrada("");
    setMensagens((prev) => [...prev, { tipo: "usuario", texto: pergunta }]);
    setCarregando(true);

    try {
      const res = await fetch("/api/assistente", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pergunta }),
      });

      const dados = await res.json();

      if (!res.ok || !dados.ok) {
        setMensagens((prev) => [...prev, { tipo: "assistente", texto: dados.erro || semResposta, erro: true }]);
      } else {
        const resposta = typeof dados.texto === "string" && dados.texto ? dados.texto : semResposta;
        setMensagens((prev) => [...prev, { tipo: "assistente", texto: resposta }]);
      }
    } catch {
      // Mensagem do navegador ("Failed to fetch") ou JSON quebrado não dizem ao usuário o que fazer.
      setMensagens((prev) => [...prev, { tipo: "assistente", texto: semConexao, erro: true }]);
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

  // O espaçador no fim da coluna impede que o botão fixo cubra a última linha da tela, sobretudo no celular.
  return (
    <div className="print:hidden">
      <div aria-hidden="true" className="h-20" />

      <button
        ref={gatilhoRef}
        type="button"
        onClick={() => (aberto ? fechar() : setAberto(true))}
        onKeyDown={fecharComEsc}
        aria-label="Abrir o assistente"
        aria-expanded={aberto}
        aria-controls="chat-assistente"
        className={`fixed z-40 flex size-14 cursor-pointer items-center justify-center rounded-full ${baseBotao} ${ladoDireito} ${gradiente} shadow-[0_6px_18px_rgb(11_67_87/0.28)] outline-offset-4 hover:shadow-[0_10px_24px_rgb(11_67_87/0.34)] motion-safe:transition-[translate,box-shadow] motion-safe:duration-200 motion-safe:hover:-translate-y-0.5 ${
          aberto ? "ring-2 ring-white ring-offset-2 ring-offset-destaque" : ""
        }`}
      >
        <IconeAssistente className="size-7 drop-shadow-[0_1px_1px_rgb(11_67_87/0.35)]" />
      </button>

      {aberto && (
        <div
          id="chat-assistente"
          role="dialog"
          aria-labelledby="titulo-chat-assistente"
          onKeyDown={fecharComEsc}
          className={`fixed z-40 flex flex-col overflow-hidden rounded-2xl border border-borda bg-superficie text-texto shadow-[0_16px_40px_rgb(22_33_31/0.18)] ${basePainel} ${ladoDireito} top-[max(1rem,env(safe-area-inset-top)_+_0.5rem)] left-4 sm:top-auto sm:left-auto sm:h-[min(70vh,40rem)] sm:w-[400px] motion-safe:transition-[opacity,translate] motion-safe:duration-200 motion-safe:starting:translate-y-2 motion-safe:starting:opacity-0`}
        >
          <div className="flex items-center gap-3 border-b border-borda py-2.5 pr-2 pl-4">
            <span className={`flex size-8 shrink-0 items-center justify-center rounded-full ${gradiente}`}>
              <IconeAssistente className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id="titulo-chat-assistente" className="font-serif text-lg leading-tight font-semibold">
                Assistente
              </h2>
              <Link
                href={telaCompleta}
                onClick={() => setAberto(false)}
                className="text-sm text-suave underline underline-offset-4 hover:text-texto"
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

          <div ref={containerRef} aria-live="polite" className="flex flex-1 flex-col gap-5 overflow-y-auto px-4 py-4">
            {mensagens.length === 0 && (
              <p className="text-sm text-suave">
                Pergunte sobre as obras, vendas, custos ou recebíveis. A resposta usa só os números que o seu perfil
                pode ver.
              </p>
            )}

            {mensagens.map((msg, i) => (
              <div key={i} className={`flex flex-col gap-1 ${msg.tipo === "usuario" ? "border-l-2 border-menu pl-3" : ""}`}>
                <p className="text-xs font-semibold text-suave">{msg.tipo === "usuario" ? "Você" : "Assistente"}</p>
                <p className={`text-[15px] leading-relaxed ${msg.erro ? "text-alerta" : ""}`}>{msg.texto}</p>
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
              onChange={(e) => setEntrada(e.target.value)}
              disabled={carregando}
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
