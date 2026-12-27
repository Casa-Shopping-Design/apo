"use client";

import { verificarSegundoFator, type EstadoVerificacao } from "@/app/seguranca/segundo-fator/acoes";
import { useEnvioSemPerda } from "@/lib/envio-sem-perda";

const estadoInicial: EstadoVerificacao = { erro: null };

const classeCampo =
  "min-h-12 rounded-lg border border-borda bg-superficie px-3.5 text-center font-mono text-2xl tracking-[0.4em] text-texto focus-visible:border-destaque-forte";

// Sem aoEnviar de propósito: código recusado não se corrige, digita-se o próximo, então o campo volta vazio.
export function VerificacaoSegundoFator() {
  const { estado, acao, enviando } = useEnvioSemPerda(verificarSegundoFator, estadoInicial);

  return (
    <form action={acao} className="flex flex-col gap-4.5" noValidate>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="codigo" className="text-sm font-medium">
          Código do aplicativo
        </label>
        <input
          id="codigo"
          name="codigo"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={7}
          required
          autoFocus
          aria-invalid={estado.erro ? true : undefined}
          aria-describedby={estado.erro ? "erro-verificacao" : "ajuda-verificacao"}
          className={classeCampo}
        />
        <p id="ajuda-verificacao" className="text-sm text-suave">
          O código muda a cada 30 segundos. Perdeu o celular? Peça ao diretor da construtora para acionar o suporte
          do APO, que remove o aparelho antigo depois de confirmar que o pedido é seu.
        </p>
      </div>
      {estado.erro && (
        <p id="erro-verificacao" role="alert" className="rounded-lg border border-alerta px-3.5 py-2.5 text-sm text-alerta">
          {estado.erro}
        </p>
      )}
      <button
        type="submit"
        disabled={enviando}
        className="min-h-12 cursor-pointer rounded-lg bg-menu text-base font-semibold text-menu-texto transition-colors enabled:hover:bg-menu-ativo disabled:cursor-wait disabled:bg-trilho disabled:text-suave motion-reduce:transition-none"
      >
        {enviando ? "Confirmando..." : "Confirmar"}
      </button>
    </form>
  );
}
