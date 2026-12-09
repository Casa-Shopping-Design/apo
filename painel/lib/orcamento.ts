// A posição financeira (migration 0011) grava zero no custo orçado da obra sem orçamento, e com isso o estouro
// vira todo o custo lançado. A tela trata zero como ausência, não como orçamento de R$ 0,00.
export function temOrcamento(custoOrcado: number | null | undefined): boolean {
  return Number(custoOrcado) > 0;
}

export const colunasDoOrcamento = ["custo_orcado", "custo_a_incorrer", "estouro_orcamento"] as const;

export type ColunaDoOrcamento = (typeof colunasDoOrcamento)[number];

export function colunaDoOrcamento(coluna: string): coluna is ColunaDoOrcamento {
  return (colunasDoOrcamento as readonly string[]).includes(coluna);
}

export const textoSemOrcamento = "sem orçamento";
