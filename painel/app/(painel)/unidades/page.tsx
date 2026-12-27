import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { listarObrasComUnidades, type ObraResumo } from "@/lib/consultas/unidades";
import { mensagens } from "@/lib/mensagens";

export const metadata: Metadata = { title: "Mapa de unidades" };

async function carregarObras(): Promise<ObraResumo[] | null> {
  try {
    return await listarObrasComUnidades();
  } catch {
    return null;
  }
}

// Entrada do menu: com uma obra só com unidades (gerente de obra), vai direto para o mapa dela.
export default async function PaginaEscolherObra() {
  const obras = await carregarObras();
  if (obras?.length === 1) redirect(`/obras/${obras[0].id}/unidades`);

  return (
    <>
      <h1 className="font-serif text-[28px] font-semibold">Mapa de unidades</h1>
      {obras === null && (
        <p role="alert" className="text-alerta">
          {mensagens.unidades.indisponivel}
        </p>
      )}
      {obras?.length === 0 && <p>{mensagens.unidades.semObrasComUnidades}</p>}
      {obras && obras.length > 1 && (
        <>
          <p className="text-suave">Escolha a obra para ver a situação de cada unidade.</p>
          <ul className="flex max-w-xl flex-col gap-2">
            {obras.map((obra) => (
              <li key={obra.id}>
                <Link
                  href={`/obras/${obra.id}/unidades`}
                  className="flex min-h-12 items-center justify-between gap-3 quadro px-4 font-semibold text-destaque-forte hover:border-destaque-forte"
                >
                  {obra.nome}
                  <span aria-hidden="true">→</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
