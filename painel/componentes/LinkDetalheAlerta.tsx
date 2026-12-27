"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { alertaLevaAOutraTela } from "@/lib/alertas";

// Componente de cliente só para ler o endereço: a lista é a mesma na visão geral e na tela da obra, e na obra o
// alerta sem tela própria levaria para onde a pessoa já está.
export function LinkDetalheAlerta({ destino, assunto }: { destino: string; assunto: string }) {
  const caminho = usePathname();
  if (!alertaLevaAOutraTela(destino, caminho)) return null;
  return (
    <Link
      href={destino}
      className="-mb-2.5 ml-3.5 inline-flex min-h-11 w-fit shrink-0 items-center text-sm font-medium text-destaque-forte underline decoration-destaque-forte/30 underline-offset-4 hover:decoration-current sm:-mt-2.5 sm:ml-0"
    >
      Ver detalhes
      <span className="sr-only"> {assunto}</span>
    </Link>
  );
}
