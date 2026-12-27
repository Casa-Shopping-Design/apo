import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BotaoImprimir } from "@/componentes/BotaoImprimir";
import { TabelaComparativo } from "@/componentes/TabelaComparativo";
import { linhaComValor, type LinhaComparativo } from "@/lib/comparativo";
import { listarComparativo } from "@/lib/consultas/comparativo";
import { mensagens } from "@/lib/mensagens";

export const metadata: Metadata = { title: "Comparativo entre obras" };

async function carregarComparativo(): Promise<LinhaComparativo[] | null> {
  try {
    return await listarComparativo();
  } catch {
    return null;
  }
}

// Entrada do menu: com uma obra só (gerente de obra), vai direto para a tela dela; com mais, compara.
// Centro de custo sem valor fica fora da tabela e da conta, como na visão geral, onde continua listado.
export default async function PaginaObras() {
  const todas = await carregarComparativo();
  const linhas = todas?.filter(linhaComValor) ?? null;
  const semValor = (todas?.length ?? 0) - (linhas?.length ?? 0);
  if (linhas?.length === 1) redirect(`/obras/${linhas[0].centro_custo_id}`);

  return (
    <>
      {/* Só esta tela imprime deitada: a tabela não cabe na folha em pé. A regra está no globals.css, porque a
          CSP não aceita <style> na página. */}
      <h1 className="folha-paisagem font-serif text-[28px] font-semibold">Comparativo entre obras</h1>
      {linhas === null && (
        <p role="alert" className="text-alerta">
          {mensagens.posicao.indisponivel}
        </p>
      )}
      {todas?.length === 0 && <p>{mensagens.posicao.semObras}</p>}
      {todas && todas.length > 0 && linhas?.length === 0 && <p>{mensagens.posicao.semObrasComValor}</p>}
      {linhas && linhas.length > 1 && (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <p className="max-w-3xl text-suave">
              Uma linha por obra com os números da última carga. O pior valor de cada coluna vem marcado em
              vermelho; o nome da obra abre a tela dela.
            </p>
            <BotaoImprimir />
          </div>
          <TabelaComparativo linhas={linhas} />
          {semValor > 0 && (
            <p className="text-sm text-suave">
              {semValor === 1
                ? "1 centro de custo sem valor ficou fora da comparação. Ele aparece no fim da visão geral."
                : `${semValor} centros de custo sem valor ficaram fora da comparação. Eles aparecem no fim da visão geral.`}
            </p>
          )}
        </>
      )}
    </>
  );
}
