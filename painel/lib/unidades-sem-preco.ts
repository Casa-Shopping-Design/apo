// Contagem por obra de marts.unidades_sem_preco_obra (migration 0074). A conta é feita no banco; aqui só a
// soma da carteira e o texto dos avisos.
export type UnidadesSemValor = { semPreco: number; vendidasSemValor: number };

export const semPendenciaDeValor: UnidadesSemValor = { semPreco: 0, vendidasSemValor: 0 };

// O(o) nas obras do usuário, que vêm uma linha por obra.
export function somarSemValor(porObra: Record<string, UnidadesSemValor>): UnidadesSemValor {
  return Object.values(porObra).reduce(
    (soma, obra) => ({
      semPreco: soma.semPreco + obra.semPreco,
      vendidasSemValor: soma.vendidasSemValor + obra.vendidasSemValor,
    }),
    semPendenciaDeValor,
  );
}

// Sem preço, a unidade entra no estoque com zero: o VGV fica menor e o % vendido maior do que são.
export function avisoSemPreco(quantidade: number): string | null {
  if (quantidade <= 0) return null;
  const unidades = quantidade === 1 ? "1 unidade à venda está" : `${quantidade} unidades à venda estão`;
  return `${unidades} sem preço de tabela no ERP e não ${quantidade === 1 ? "entra" : "entram"} no VGV nem no % vendido.`;
}

// Vendida sem contrato carregado e sem preço some do VGV vendido; acontece com carga parcial.
export function avisoVendidaSemValor(quantidade: number): string | null {
  if (quantidade <= 0) return null;
  return quantidade === 1
    ? "1 unidade vendida está sem valor de contrato carregado e não entra no VGV vendido."
    : `${quantidade} unidades vendidas estão sem valor de contrato carregado e não entram no VGV vendido.`;
}
