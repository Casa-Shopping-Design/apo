import type { Metadata } from "next";
import { AvisoTelaObra, CabecalhoTelaObra } from "@/componentes/CabecalhoTelaObra";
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

const tela = "Mapa de unidades";

export default async function PaginaMapaUnidades({ params, searchParams }: PageProps<"/obras/[id]/unidades">) {
  const [{ id }, { situacao }] = await Promise.all([params, searchParams]);
  const dados = await carregarMapa(id);

  if (dados === "erro") return <AvisoTelaObra tela={tela} mensagem={mensagens.unidades.indisponivel} erro />;
  if (!dados.obra) return <AvisoTelaObra tela={tela} mensagem={mensagens.unidades.obraNaoEncontrada} />;

  return (
    <>
      <CabecalhoTelaObra
        id={id}
        tela={tela}
        obra={dados.obra.nome}
        nota={dados.total === 1 ? "1 unidade" : `${dados.total} unidades`}
      />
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
    </>
  );
}
