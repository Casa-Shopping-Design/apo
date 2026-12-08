import type { Metadata } from "next";
import Link from "next/link";
import { MapaUnidades } from "@/componentes/MapaUnidades";
import {
  buscarObra,
  buscarVgvObra,
  idObraValido,
  contarUnidadesSemValor,
  listarMapaUnidades,
  type ObraResumo,
} from "@/lib/consultas/unidades";
import type { ValoresVgv } from "@/lib/consultas/posicao";
import { lerFiltroSituacao, type UnidadeMapa } from "@/lib/grade-unidades";
import { mensagens } from "@/lib/mensagens";
import { semPendenciaDeValor, type UnidadesSemValor } from "@/lib/unidades-sem-preco";

export const metadata: Metadata = { title: "Mapa de unidades" };

type DadosMapa = {
  obra: ObraResumo | null;
  unidades: UnidadeMapa[];
  total: number;
  vgv: ValoresVgv | null;
  semValor: UnidadesSemValor;
};

async function carregarMapa(centroCustoId: string): Promise<DadosMapa | "erro"> {
  if (!idObraValido(centroCustoId)) return { obra: null, unidades: [], total: 0, vgv: null, semValor: semPendenciaDeValor };
  try {
    // Leituras independentes em paralelo; o RLS devolve vazio se a obra não é do usuário. A pendência de preço
    // vem contada do banco, para não depender de quantas unidades a grade conseguiu ler.
    const [obra, mapa, vgv, semValor] = await Promise.all([
      buscarObra(centroCustoId),
      listarMapaUnidades(centroCustoId),
      buscarVgvObra(centroCustoId),
      contarUnidadesSemValor(centroCustoId),
    ]);
    return {
      obra,
      unidades: mapa.unidades,
      total: mapa.total,
      vgv,
      semValor: semValor[centroCustoId] ?? semPendenciaDeValor,
    };
  } catch {
    return "erro";
  }
}

function LinkListaObras() {
  return (
    <Link href="/unidades" className="self-start text-sm underline decoration-borda underline-offset-4 hover:decoration-current">
      Ver a lista de obras
    </Link>
  );
}

export default async function PaginaMapaUnidades({ params, searchParams }: PageProps<"/obras/[id]/unidades">) {
  const [{ id }, { situacao }] = await Promise.all([params, searchParams]);
  const dados = await carregarMapa(id);

  if (dados === "erro") {
    return (
      <>
        <h1 className="font-serif text-[28px] font-semibold">Mapa de unidades</h1>
        <p role="alert" className="text-alerta">
          {mensagens.unidades.indisponivel}
        </p>
      </>
    );
  }

  if (!dados.obra) {
    return (
      <>
        <h1 className="font-serif text-[28px] font-semibold">Mapa de unidades</h1>
        <p>{mensagens.unidades.obraNaoEncontrada}</p>
        <LinkListaObras />
      </>
    );
  }

  return (
    <>
      <header className="flex flex-col gap-1">
        <p className="text-sm text-suave">Mapa de unidades</p>
        <h1 className="font-serif text-[28px] leading-tight font-semibold">{dados.obra.nome}</h1>
        <p className="text-sm text-suave">{dados.total} unidades</p>
      </header>
      {dados.unidades.length < dados.total && (
        <p role="status" className="text-sm text-atencao">
          Mostrando {dados.unidades.length} de {dados.total} unidades. A contagem por situação ao lado vale só para
          as unidades mostradas; o VGV é o da obra inteira.
        </p>
      )}
      {dados.unidades.length === 0 ? (
        <p>{mensagens.unidades.semUnidades}</p>
      ) : (
        <MapaUnidades
          unidades={dados.unidades}
          vgv={dados.vgv}
          base={`/obras/${id}/unidades`}
          filtro={lerFiltroSituacao(situacao)}
          semValor={dados.semValor}
        />
      )}
      <LinkListaObras />
    </>
  );
}
