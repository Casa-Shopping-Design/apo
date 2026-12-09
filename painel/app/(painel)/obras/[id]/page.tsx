import { formatoUuid } from "@/lib/uuid";
import type { Metadata } from "next";
import Link from "next/link";
import { AbasObra } from "@/componentes/AbasObra";
import { CartaoIndicador, IndicadoresObra } from "@/componentes/CartaoIndicador";
import { GraficoFluxo } from "@/componentes/GraficoFluxo";
import { IndicadorVgv } from "@/componentes/IndicadorVgv";
import { FaixaResultado } from "@/componentes/FaixaResultado";
import { SecaoAlertas } from "@/componentes/ListaAlertas";
import { SeletorCenario } from "@/componentes/SeletorCenario";
import { listarAlertas } from "@/lib/consultas/carteira";
import { buscarResumoObraDre } from "@/lib/consultas/dre";
import { cenariosAtraso, listarFluxoCenario, listarFluxoMensal, type MesesAtraso } from "@/lib/consultas/fluxo";
import { buscarPosicaoObra } from "@/lib/consultas/posicao";
import { contarUnidadesSemValor } from "@/lib/consultas/unidades";
import { semPendenciaDeValor, type UnidadesSemValor } from "@/lib/unidades-sem-preco";
import { mensagens } from "@/lib/mensagens";
import { mesCorrente, montarSerieFluxo } from "@/lib/serie-fluxo";

export const metadata: Metadata = { title: "Obra" };

function lerCenario(valor: string | string[] | undefined): MesesAtraso {
  const meses = Number(Array.isArray(valor) ? valor[0] : valor);
  return cenariosAtraso.find((opcao) => opcao === meses) ?? 0;
}

// Seis consultas no máximo, em paralelo: posição da obra, alertas, fluxo mensal, unidades sem preço, resultado da
// DRE e, só com atraso, o cenário. Alerta, contagem ou resultado que falha não derruba a tela.
async function carregarObra(centroCustoId: string, mesesAtraso: MesesAtraso) {
  try {
    const [posicao, alertas, fluxoMensal, fluxoCenario, semValor, resultado] = await Promise.all([
      buscarPosicaoObra(centroCustoId),
      listarAlertas(centroCustoId).catch(() => null),
      listarFluxoMensal(centroCustoId),
      mesesAtraso > 0 ? listarFluxoCenario(centroCustoId, mesesAtraso) : Promise.resolve(null),
      contarUnidadesSemValor(centroCustoId).catch(() => ({}) as Record<string, UnidadesSemValor>),
      buscarResumoObraDre(centroCustoId).catch(() => null),
    ]);
    return { posicao, alertas, fluxoMensal, fluxoCenario, semValor: semValor[centroCustoId] ?? semPendenciaDeValor, resultado };
  } catch {
    return null;
  }
}

function ObraNaoEncontrada() {
  return (
    <>
      <h1 className="font-serif text-[28px] font-semibold">{mensagens.obra.naoEncontrada}</h1>
      <p>
        <Link href="/" className="text-destaque-forte underline decoration-destaque-forte/30 underline-offset-4 hover:decoration-current">
          Voltar para a visão geral
        </Link>
      </p>
    </>
  );
}

export default async function PaginaObra({ params, searchParams }: PageProps<"/obras/[id]">) {
  const { id } = await params;
  const mesesAtraso = lerCenario((await searchParams).cenario);
  if (!formatoUuid.test(id)) return <ObraNaoEncontrada />;

  const obra = await carregarObra(id, mesesAtraso);
  if (obra === null) {
    return (
      <>
        <h1 className="font-serif text-[28px] font-semibold">Obra</h1>
        <p role="alert" className="text-alerta">
          {mensagens.obra.indisponivel}
        </p>
      </>
    );
  }
  if (!obra.posicao) return <ObraNaoEncontrada />;

  const { posicao } = obra;
  const mesAtual = mesCorrente();
  const serie = montarSerieFluxo(obra.fluxoMensal, obra.fluxoCenario, mesAtual);

  return (
    <>
      <div className="flex flex-col gap-2">
        <Link href="/" className="text-sm text-suave underline decoration-borda underline-offset-4 hover:text-texto hover:decoration-current">
          Visão geral
        </Link>
        <h1 className="font-serif text-[28px] font-semibold">{posicao.obra}</h1>
        <div className="pt-3">
          <AbasObra id={posicao.centro_custo_id} />
        </div>
      </div>

      <section aria-label="Resumo da obra" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <div className="sm:col-span-2 xl:col-span-3">
          <IndicadorVgv valores={posicao} emCartao semValor={obra.semValor} />
        </div>
        <IndicadoresObra posicao={posicao} emCartao />
      </section>

      {obra.resultado && <FaixaResultado resumo={obra.resultado} emObra />}

      {obra.alertas?.length !== 0 && <SecaoAlertas alertas={obra.alertas} mostrarObra={false} />}

      <section aria-labelledby="titulo-fluxo" className="flex flex-col gap-5 secao">
        <div className="flex flex-col gap-1">
          <h2 id="titulo-fluxo" className="font-serif text-xl font-semibold">
            Fluxo de caixa por mês
          </h2>
          <p className="text-sm text-suave">12 meses para trás e 24 para frente, a partir do mês atual.</p>
        </div>
        <SeletorCenario mesesAtraso={mesesAtraso} />
        {serie.length === 0 ? (
          <p>{mensagens.obra.semMovimento}</p>
        ) : (
          <GraficoFluxo serie={serie} comAtraso={mesesAtraso > 0} mesAtual={mesAtual} />
        )}
      </section>

      <section aria-labelledby="titulo-vencidos" className="flex flex-col gap-4 secao">
        <h2 id="titulo-vencidos" className="font-serif text-xl font-semibold">
          Vencidos
        </h2>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <CartaoIndicador
            rotulo="Entrada direta vencida"
            chave="vencido_direto"
            valores={[{ valor: Number(posicao.vencido_direto) }]}
          />
          <CartaoIndicador
            rotulo="Repasse atrasado"
            chave="repasse_atrasado"
            valores={[{ valor: Number(posicao.repasse_atrasado) }]}
          />
        </div>
      </section>
    </>
  );
}
