// Situações que entram no estoque a vender de marts.posicao_financeira_obra, a preço de hoje.
export const situacoesAVenda = ["disponivel", "reservada", "proposta"] as const;

// O(n) nas unidades sem preço do usuário, que o RLS já filtrou.
export function contarSemPrecoPorObra(linhas: { centro_custo_id: string }[]): Record<string, number> {
  const contagem: Record<string, number> = {};
  for (const { centro_custo_id } of linhas) contagem[centro_custo_id] = (contagem[centro_custo_id] ?? 0) + 1;
  return contagem;
}

export function somarSemPreco(contagem: Record<string, number>): number {
  return Object.values(contagem).reduce((soma, quantidade) => soma + quantidade, 0);
}

// Sem preço, a unidade entra no estoque com zero: o VGV fica menor e o % vendido maior do que são.
export function avisoSemPreco(quantidade: number): string | null {
  if (quantidade <= 0) return null;
  const unidades = quantidade === 1 ? "1 unidade à venda está" : `${quantidade} unidades à venda estão`;
  return `${unidades} sem preço de tabela no ERP e não ${quantidade === 1 ? "entra" : "entram"} no VGV nem no % vendido.`;
}
