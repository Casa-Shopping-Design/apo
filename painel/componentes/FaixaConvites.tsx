"use client";

import { useActionState } from "react";
import { responderConvite } from "@/app/(painel)/convites/acoes";
import type { ConviteRecebido } from "@/lib/consultas/convites";
import { formatarData } from "@/lib/formatar";
import { rotuloPerfil, type EstadoUsuarios } from "@/lib/usuarios-cliente";

const estadoInicial: EstadoUsuarios = { erro: null, aviso: null };
const classeBotao =
  "min-h-11 cursor-pointer rounded-lg border border-borda px-4 text-sm font-semibold hover:border-texto disabled:cursor-not-allowed disabled:opacity-60";

export function FaixaConvites({ convites }: { convites: ConviteRecebido[] }) {
  const [estado, acao, enviando] = useActionState(responderConvite, estadoInicial);

  return (
    <section aria-labelledby="titulo-convites" className="flex flex-col gap-3 rounded-lg border border-borda px-4 py-3.5">
      <h2 id="titulo-convites" className="text-base font-semibold">
        {convites.length === 1 ? "Você recebeu um convite" : "Você recebeu convites"}
      </h2>
      <ul className="flex flex-col gap-3">
        {convites.map((convite) => (
          <li key={convite.tenantId} className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm">
              Acesso a <strong className="font-semibold">{convite.razaoSocial}</strong> como {rotuloPerfil(convite.perfil)}
              {convite.expiraEm && <span className="text-suave">. Vale até {formatarData(convite.expiraEm)}</span>}.
            </p>
            <form action={acao} className="flex gap-2">
              <input type="hidden" name="cliente" value={convite.tenantId} />
              <button type="submit" name="resposta" value="aceitar" disabled={enviando} aria-label={`Aceitar convite de ${convite.razaoSocial}`} className={`${classeBotao} bg-menu text-menu-texto`}>
                Aceitar
              </button>
              <button type="submit" name="resposta" value="recusar" disabled={enviando} aria-label={`Recusar convite de ${convite.razaoSocial}`} className={classeBotao}>
                Recusar
              </button>
            </form>
          </li>
        ))}
      </ul>
      {estado.erro && (
        <p role="alert" className="rounded-lg border border-alerta px-3.5 py-2.5 text-sm text-alerta">
          {estado.erro}
        </p>
      )}
      {estado.aviso && (
        <p role="status" className="rounded-lg border border-entrada px-3.5 py-2.5 text-sm text-entrada">
          {estado.aviso}
        </p>
      )}
    </section>
  );
}
