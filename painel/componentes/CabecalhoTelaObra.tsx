import Link from "next/link";
import type { ReactNode } from "react";
import { AbasObra } from "@/componentes/AbasObra";
import { alvoToque } from "@/lib/alvo-toque";

// Topo comum das telas de detalhe da obra: volta para a obra, diz a tela e o nome da obra e abre as abas.
// A ação principal da tela, quando existe, fica ao lado do título em tela larga e logo abaixo dele no celular.
export function CabecalhoTelaObra({
  id,
  tela,
  obra,
  nota,
  acao,
}: {
  id: string;
  tela: string;
  obra: string;
  nota?: string;
  acao?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-1">
      <Link
        href={`/obras/${id}`}
        className="relative z-1 -my-2.5 flex min-h-11 w-fit items-center text-sm text-suave underline decoration-borda underline-offset-4 hover:text-texto hover:decoration-current print:hidden"
      >
        Voltar para a obra
      </Link>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-sm text-suave">{tela}</p>
          <h1 className="font-serif text-[28px] leading-tight font-semibold">{obra}</h1>
          {nota && <p className="text-sm text-suave">{nota}</p>}
        </div>
        {acao && <div className="shrink-0 print:hidden">{acao}</div>}
      </div>
      <div className="pt-3 print:hidden">
        <AbasObra id={id} />
      </div>
    </header>
  );
}

// Erro de carga ou obra fora do perfil: título da tela, o aviso e o caminho de volta para a lista.
export function AvisoTelaObra({ tela, mensagem, erro = false }: { tela: string; mensagem: string; erro?: boolean }) {
  return (
    <>
      <h1 className="font-serif text-[28px] font-semibold">{tela}</h1>
      <p role={erro ? "alert" : undefined} className={erro ? "text-alerta" : undefined}>
        {mensagem}
      </p>
      <Link href="/obras" className={`w-fit text-sm text-destaque-forte underline decoration-destaque-forte/30 underline-offset-4 hover:decoration-current ${alvoToque}`}>
        Ver a lista de obras
      </Link>
    </>
  );
}
