"use client";

import { useId, useState, type ReactNode } from "react";

const baseBotao =
  "min-h-11 cursor-pointer rounded-lg border px-4 text-sm font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none";
export const classeBotaoSecundario = `${baseBotao} border-borda hover:border-texto hover:bg-fundo`;
const classeBotaoPerigo = `${baseBotao} border-alerta text-alerta hover:bg-alerta-claro`;

type Propriedades = {
  acao: (formulario: FormData) => void;
  enviando: boolean;
  rotulo: string;
  rotuloAcessivel: string;
  pergunta: string;
  rotuloConfirmar: string;
  rotuloConfirmarAcessivel: string;
  // Campos ocultos que vão junto na confirmação.
  children: ReactNode;
};

// Ação que tira alguém do painel pede um segundo clique. O foco vai para Voltar, e não para a confirmação,
// para um Enter repetido não confirmar sozinho; ao voltar, o foco retorna ao botão de origem.
export function BotaoComConfirmacao({
  acao,
  enviando,
  rotulo,
  rotuloAcessivel,
  pergunta,
  rotuloConfirmar,
  rotuloConfirmarAcessivel,
  children,
}: Propriedades) {
  const [etapa, setEtapa] = useState<"inicio" | "confirmando" | "voltou">("inicio");
  const idPergunta = useId();

  if (etapa !== "confirmando") {
    return (
      <button
        type="button"
        onClick={() => setEtapa("confirmando")}
        aria-label={rotuloAcessivel}
        autoFocus={etapa === "voltou"}
        className={`${classeBotaoSecundario} w-full sm:w-auto`}
      >
        {rotulo}
      </button>
    );
  }

  return (
    <form action={acao} onSubmit={() => setEtapa("inicio")} className="flex flex-col gap-2">
      {children}
      <p id={idPergunta} className="text-sm sm:max-w-56">
        {pergunta}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={enviando}
          aria-label={rotuloConfirmarAcessivel}
          aria-describedby={idPergunta}
          className={`${classeBotaoPerigo} flex-1 sm:flex-none`}
        >
          {rotuloConfirmar}
        </button>
        <button
          type="button"
          autoFocus
          onClick={() => setEtapa("voltou")}
          aria-describedby={idPergunta}
          className={`${classeBotaoSecundario} flex-1 sm:flex-none`}
        >
          Voltar
        </button>
      </div>
    </form>
  );
}
