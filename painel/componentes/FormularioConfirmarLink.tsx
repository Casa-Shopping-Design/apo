"use client";

import { confirmarLink } from "@/app/auth/confirmar/acoes";
import { useEnvioSemPerda } from "@/lib/envio-sem-perda";

type EstadoConfirmacao = { erro: string | null };

const estadoInicial: EstadoConfirmacao = { erro: null };

// confirmarLink sempre termina em redirect; o retorno só existe para o tipo do estado.
async function confirmar(_anterior: EstadoConfirmacao, formulario: FormData): Promise<EstadoConfirmacao> {
  await confirmarLink(formulario);
  return estadoInicial;
}

// O token vale uma vez. Um segundo toque em Continuar gastaria o token já usado e levaria a "link inválido",
// então o botão trava no primeiro envio e só destrava se a requisição não chegou ao servidor.
export function FormularioConfirmarLink({ tokenHash, tipo }: { tokenHash: string; tipo: string }) {
  const { estado, acao, aoEnviar, enviando } = useEnvioSemPerda(confirmar, estadoInicial);

  return (
    <form action={acao} onSubmit={aoEnviar} className="flex flex-col gap-4.5">
      <input type="hidden" name="token_hash" value={tokenHash} />
      <input type="hidden" name="tipo" value={tipo} />
      {estado.erro && (
        <p role="alert" className="rounded-lg border border-alerta px-3.5 py-2.5 text-sm text-alerta">
          {estado.erro}
        </p>
      )}
      <button
        type="submit"
        disabled={enviando}
        className="min-h-12 cursor-pointer rounded-lg bg-menu text-base font-semibold text-menu-texto transition-colors enabled:hover:bg-menu-ativo disabled:cursor-wait disabled:bg-trilho disabled:text-suave motion-reduce:transition-none"
      >
        {enviando ? "Abrindo..." : "Continuar"}
      </button>
    </form>
  );
}
