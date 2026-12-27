import type { Metadata } from "next";
import Link from "next/link";
import { BotaoImprimir } from "@/componentes/BotaoImprimir";
import { AvisoTelaObra } from "@/componentes/CabecalhoTelaObra";
import { IndicadoresObra } from "@/componentes/CartaoIndicador";
import { GraficoFluxo } from "@/componentes/GraficoFluxo";
import { GraficoVso } from "@/componentes/GraficoVso";
import { IndicadorVgv } from "@/componentes/IndicadorVgv";
import { SecaoAlertas } from "@/componentes/ListaAlertas";
import { ResumoEstoque } from "@/componentes/ResumoEstoque";
import { TabelaEstoqueTipologia } from "@/componentes/TabelaEstoqueTipologia";
import { listarAlertas } from "@/lib/consultas/carteira";
import { buscarCobertura, buscarEstoqueObra, listarEstoqueTipologia, listarVsoObra } from "@/lib/consultas/estoque";
import { listarFluxoMensal } from "@/lib/consultas/fluxo";
import { buscarPosicaoObra } from "@/lib/consultas/posicao";
import { contarUnidadesSemValor, idObraValido } from "@/lib/consultas/unidades";
import { alvoToque } from "@/lib/alvo-toque";
import { semPendenciaDeValor, type UnidadesSemValor } from "@/lib/unidades-sem-preco";
import { formatarData } from "@/lib/formatar";
import { mensagens } from "@/lib/mensagens";
import { mesCorrente, montarSerieFluxo } from "@/lib/serie-fluxo";

export const metadata: Metadata = { title: "Relatório da obra" };

const tela = "Relatório da obra";
const classeSecao = "flex flex-col gap-4 secao break-inside-avoid";

// Oito consultas em paralelo, as mesmas das telas da obra e do estoque; nada é calculado aqui.
async function carregar(id: string) {
  try {
    const [posicao, fluxo, alertas, estoque, tipologias, vso, cobertura, semValor] = await Promise.all([
      buscarPosicaoObra(id),
      listarFluxoMensal(id),
      listarAlertas(id).catch(() => null),
      buscarEstoqueObra(id),
      listarEstoqueTipologia(id),
      listarVsoObra(id),
      buscarCobertura(id),
      contarUnidadesSemValor(id).catch(() => ({}) as Record<string, UnidadesSemValor>),
    ]);
    return { posicao, fluxo, alertas, estoque, tipologias, vso, cobertura, semValor: semValor[id] ?? semPendenciaDeValor };
  } catch {
    return null;
  }
}

export default async function PaginaRelatorioObra({ params }: PageProps<"/obras/[id]/relatorio">) {
  const { id } = await params;
  if (!idObraValido(id)) return <AvisoTelaObra tela={tela} mensagem={mensagens.obra.naoEncontrada} />;

  const dados = await carregar(id);
  if (dados === null) return <AvisoTelaObra tela={tela} mensagem={mensagens.obra.indisponivel} erro />;
  if (!dados.posicao) return <AvisoTelaObra tela={tela} mensagem={mensagens.obra.naoEncontrada} />;

  const { posicao } = dados;
  const mesAtual = mesCorrente();
  const serie = montarSerieFluxo(dados.fluxo, null, mesAtual);
  const hoje = new Date().toISOString();

  // Largura de folha A4 também na tela: o gráfico mede a largura quando desenha e não redesenha na impressão.
  // No papel o relatório sai a 92% e com menos espaço entre os blocos: no tamanho da tela o último bloco
  // enchia a terceira folha e o rodapé ia sozinho para uma quarta.
  return (
    <div className="mx-auto flex w-full max-w-[700px] flex-col gap-7 print:mx-0 print:gap-4 print:[zoom:0.92]">
      <header className="flex flex-col gap-3">
        <Link
          href={`/obras/${id}`}
          className={`w-fit text-sm text-suave underline decoration-borda underline-offset-4 hover:text-texto hover:decoration-current print:hidden ${alvoToque}`}
        >
          Voltar para a obra
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-1">
            <p className="text-sm text-suave">{tela}</p>
            <h1 className="font-serif text-[28px] leading-tight font-semibold">{posicao.obra}</h1>
            <p className="text-sm text-suave">Emitido em {formatarData(hoje)}. A data da carga dos dados está no topo e no rodapé.</p>
          </div>
          <BotaoImprimir />
        </div>
      </header>

      <section aria-label="Resumo da obra" className={classeSecao}>
        <IndicadorVgv valores={posicao} semValor={dados.semValor} />
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <IndicadoresObra posicao={posicao} />
        </div>
      </section>

      <SecaoAlertas alertas={dados.alertas} mostrarObra={false} comLinks={false} />

      <section aria-labelledby="titulo-fluxo" className={classeSecao}>
        <div className="flex flex-col gap-1">
          <h2 id="titulo-fluxo" className="font-serif text-xl font-semibold">
            Fluxo de caixa por mês
          </h2>
          <p className="text-sm text-suave">12 meses para trás e 24 para frente, a partir do mês atual, sem atraso de repasse.</p>
        </div>
        {serie.length === 0 ? (
          <p>{mensagens.obra.semMovimento}</p>
        ) : (
          <GraficoFluxo serie={serie} comAtraso={false} mesAtual={mesAtual} />
        )}
      </section>

      {dados.estoque && dados.tipologias.length > 0 && (
        <>
          <ResumoEstoque estoque={dados.estoque} cobertura={dados.cobertura} estreito />
          <section aria-labelledby="titulo-tipologia" className={classeSecao}>
            <h2 id="titulo-tipologia" className="font-serif text-xl font-semibold">
              Estoque por tipologia
            </h2>
            <TabelaEstoqueTipologia linhas={dados.tipologias} />
          </section>
        </>
      )}

      {dados.vso.length > 0 && (
        <section aria-labelledby="titulo-vso" className={classeSecao}>
          <h2 id="titulo-vso" className="font-serif text-xl font-semibold">
            Vendas e VSO dos últimos 12 meses
          </h2>
          <GraficoVso linhas={dados.vso} />
        </section>
      )}
    </div>
  );
}
