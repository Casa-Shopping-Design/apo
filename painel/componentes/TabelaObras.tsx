"use client";

import Link from "next/link";
import { useState } from "react";
import { ExplicacaoIndicador } from "@/componentes/ExplicacaoIndicador";
import type { PosicaoObra } from "@/lib/consultas/posicao";
import type { ChaveExplicacao } from "@/lib/explicacoes";
import { formatarReal } from "@/lib/formatar";
import { colunaDoOrcamento, temOrcamento, textoSemOrcamento } from "@/lib/orcamento";

type ColunaValor = Extract<keyof PosicaoObra, ChaveExplicacao>;
type ColunaOrdem = ColunaValor | "obra";
type Direcao = "asc" | "desc";

// Todas as colunas em reais da view, na ordem: VGV, entra, sai, resultado.
const colunas: { chave: ColunaValor; rotulo: string }[] = [
  { chave: "vgv_total", rotulo: "VGV" },
  { chave: "vgv_vendido", rotulo: "VGV vendido" },
  { chave: "recebido_direto", rotulo: "Recebido do comprador" },
  { chave: "recebido_repasse", rotulo: "Recebido do banco" },
  { chave: "a_receber_direto", rotulo: "A receber do comprador" },
  { chave: "a_receber_repasse", rotulo: "A receber do banco" },
  { chave: "vencido_direto", rotulo: "Vencido do comprador" },
  { chave: "repasse_atrasado", rotulo: "Repasse atrasado" },
  { chave: "estoque_a_vender", rotulo: "Estoque a preço de hoje" },
  { chave: "pago", rotulo: "Pago" },
  { chave: "a_pagar", rotulo: "A pagar" },
  { chave: "custo_orcado", rotulo: "Custo orçado" },
  { chave: "custo_a_incorrer", rotulo: "Orçamento sem título" },
  { chave: "estouro_orcamento", rotulo: "Estouro do orçamento" },
  { chave: "caixa_atual", rotulo: "Geração de caixa" },
  { chave: "exposicao_maxima", rotulo: "Maior déficit de caixa" },
  { chave: "resultado_contratado", rotulo: "Resultado contratado" },
  { chave: "resultado_projetado", rotulo: "Resultado projetado" },
];

const rotulosOrdem: Record<ColunaOrdem, string> = {
  obra: "Obra",
  ...Object.fromEntries(colunas.map((coluna) => [coluna.chave, coluna.rotulo])),
} as Record<ColunaOrdem, string>;

function semValorNaColuna(obra: PosicaoObra, coluna: ColunaOrdem): boolean {
  return colunaDoOrcamento(coluna) && !temOrcamento(obra.custo_orcado);
}

// Obra sem orçamento vai para o fim nas colunas de orçamento, nos dois sentidos: não tem número para comparar.
function ordenar(obras: PosicaoObra[], coluna: ColunaOrdem, direcao: Direcao): PosicaoObra[] {
  const sinal = direcao === "asc" ? 1 : -1;
  return [...obras].sort((a, b) => {
    if (coluna === "obra") return sinal * a.obra.localeCompare(b.obra, "pt-BR");
    const vazioA = semValorNaColuna(a, coluna);
    const vazioB = semValorNaColuna(b, coluna);
    if (vazioA !== vazioB) return vazioA ? 1 : -1;
    return sinal * (Number(a[coluna]) - Number(b[coluna]));
  });
}

function valorCelula(obra: PosicaoObra, coluna: ColunaValor): string {
  return semValorNaColuna(obra, coluna) ? textoSemOrcamento : formatarReal(Number(obra[coluna]));
}

function LinkObra({ obra }: { obra: PosicaoObra }) {
  return (
    <Link
      href={`/obras/${obra.centro_custo_id}`}
      className="-my-3 inline-flex min-h-11 items-center font-medium text-destaque-forte underline-offset-4 hover:underline"
    >
      {obra.obra}
    </Link>
  );
}

// Tabela larga em tela grande; em tela estreita cada obra vira um cartão com as mesmas colunas. No celular os
// cartões ficam recolhidos: são 18 linhas por obra depois dos cartões da visão geral, e quem quer o detalhe abre.
export function TabelaObras({ obras }: { obras: PosicaoObra[] }) {
  const [coluna, setColuna] = useState<ColunaOrdem>("obra");
  const [direcao, setDirecao] = useState<Direcao>("asc");
  const ordenadas = ordenar(obras, coluna, direcao);

  function alternar(nova: ColunaOrdem) {
    if (nova === coluna) {
      setDirecao(direcao === "asc" ? "desc" : "asc");
    } else {
      setColuna(nova);
      setDirecao(nova === "obra" ? "asc" : "desc");
    }
  }

  function ariaSort(chave: ColunaOrdem) {
    if (chave !== coluna) return "none" as const;
    return direcao === "asc" ? ("ascending" as const) : ("descending" as const);
  }

  function seta(chave: ColunaOrdem) {
    if (chave !== coluna) return null;
    return <span aria-hidden="true">{direcao === "asc" ? " ↑" : " ↓"}</span>;
  }

  return (
    <section aria-labelledby="titulo-tabela-obras" className="flex flex-col gap-3">
      <h2 id="titulo-tabela-obras" className="font-serif text-xl font-semibold">
        Todas as colunas por obra
      </h2>

      <div className="hidden max-h-[70vh] overflow-auto quadro md:block">
        <table className="w-full text-sm tabular-nums">
          <caption className="sr-only">
            Posição financeira por obra, em reais. Os botões do cabeçalho ordenam a tabela.
          </caption>
          <thead>
            <tr className="text-suave">
              <th
                scope="col"
                aria-sort={ariaSort("obra")}
                className="sticky top-0 left-0 z-10 border-b border-borda bg-superficie px-4 py-3 text-left font-medium"
              >
                <button type="button" onClick={() => alternar("obra")} className="-my-3 min-h-11 min-w-11 cursor-pointer text-left font-medium">
                  Obra
                  {seta("obra")}
                </button>
              </th>
              {colunas.map((item) => (
                <th
                  key={item.chave}
                  scope="col"
                  aria-sort={ariaSort(item.chave)}
                  className="sticky top-0 border-b border-borda bg-superficie px-4 py-3 text-right align-bottom font-medium"
                >
                  <span className="inline-flex items-center justify-end gap-1.5">
                    <button type="button" onClick={() => alternar(item.chave)} className="-my-3 min-h-11 min-w-11 cursor-pointer text-right font-medium">
                      {item.rotulo}
                      {seta(item.chave)}
                    </button>
                    <ExplicacaoIndicador chave={item.chave} rotulo={item.rotulo} alinhamento="direita" />
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ordenadas.map((obra) => (
              <tr key={obra.centro_custo_id} className="border-b border-borda last:border-b-0">
                <th scope="row" className="sticky left-0 bg-superficie px-4 py-3 text-left whitespace-nowrap">
                  <LinkObra obra={obra} />
                </th>
                {colunas.map((item) => (
                  <td key={item.chave} className="px-4 py-3 text-right whitespace-nowrap">
                    {valorCelula(obra, item.chave)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <details className="md:hidden">
        <summary className="w-fit cursor-pointer py-2.5 font-semibold">Ver as {colunas.length} colunas de cada obra</summary>
        <div className="mt-2 flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="ordem-cartoes" className="text-sm font-medium">
              Ordenar por
            </label>
            <div className="flex gap-2">
              <select
                id="ordem-cartoes"
                value={coluna}
                onChange={(evento) => setColuna(evento.target.value as ColunaOrdem)}
                className="min-h-11 min-w-0 flex-1 rounded-lg border border-borda bg-superficie px-3"
              >
                {(Object.keys(rotulosOrdem) as ColunaOrdem[]).map((chave) => (
                  <option key={chave} value={chave}>
                    {rotulosOrdem[chave]}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setDirecao(direcao === "asc" ? "desc" : "asc")}
                className="min-h-11 shrink-0 cursor-pointer rounded-lg border border-borda bg-superficie px-3 text-sm"
              >
                {direcao === "asc" ? "Crescente" : "Decrescente"}
              </button>
            </div>
          </div>
          <ul className="flex flex-col gap-3">
            {ordenadas.map((obra) => (
              <li key={obra.centro_custo_id} className="secao">
                <LinkObra obra={obra} />
                <dl className="mt-3 flex flex-col gap-1.5 text-sm">
                  {colunas.map((item) => (
                    <div key={item.chave} className="flex flex-wrap justify-between gap-x-3">
                      <dt className="text-suave">{item.rotulo}</dt>
                      <dd className="font-medium tabular-nums">{valorCelula(obra, item.chave)}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        </div>
      </details>
    </section>
  );
}
