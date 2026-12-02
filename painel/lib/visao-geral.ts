// Regras puras da visão geral: quais centros de custo são obra com número e como agrupá-los por empresa.

import type { PosicaoObra } from "./consultas/posicao";

// Colunas em reais da posição. Centro de custo com todas zeradas não tem venda, título nem orçamento no painel:
// é administrativo, terreno parado ou um segundo cadastro do mesmo empreendimento.
const colunasComValor = [
  "vgv_total", "vgv_vendido", "recebido_direto", "recebido_repasse", "a_receber_direto", "a_receber_repasse",
  "vencido_direto", "repasse_atrasado", "estoque_a_vender", "pago", "a_pagar", "custo_orcado", "custo_a_incorrer",
] as const satisfies readonly (keyof PosicaoObra)[];

export function obraComMovimento(posicao: Pick<PosicaoObra, (typeof colunasComValor)[number]>): boolean {
  return colunasComValor.some((coluna) => Number(posicao[coluna]) !== 0);
}

export type EmpresaDaObra = { centroCustoId: string; empresaId: number | null };
export type EmpresaCadastro = { id: string; idOrigem: number; nome: string; nomeFantasia: string | null };

// empresaId é o id do cadastro no painel, que liga a seção ao balanço da empresa.
export type GrupoEmpresa<T> = { empresa: string | null; empresaId: string | null; obras: T[] };

// Uma seção por empresa, na ordem do nome; obra sem empresa no cadastro, ou de empresa que o perfil não lê,
// fica numa seção sem título no fim. O(obras + empresas) com dicionário; a ordem das obras de entrada vale
// dentro de cada seção.
export function agruparPorEmpresa<T extends { centro_custo_id: string }>(
  obras: T[],
  vinculos: EmpresaDaObra[],
  empresas: EmpresaCadastro[],
): GrupoEmpresa<T>[] {
  const cadastroPorEmpresa = new Map(empresas.map((empresa) => [empresa.idOrigem, empresa]));
  const empresaPorObra = new Map(vinculos.map((vinculo) => [vinculo.centroCustoId, vinculo.empresaId]));
  const grupos = new Map<string | null, GrupoEmpresa<T>>();
  for (const obra of obras) {
    const idOrigem = empresaPorObra.get(obra.centro_custo_id);
    const cadastro = idOrigem === null || idOrigem === undefined ? undefined : cadastroPorEmpresa.get(idOrigem);
    const nome = cadastro ? (cadastro.nomeFantasia ?? cadastro.nome) : null;
    const grupo = grupos.get(nome) ?? { empresa: nome, empresaId: cadastro?.id ?? null, obras: [] };
    grupo.obras.push(obra);
    grupos.set(nome, grupo);
  }
  return [...grupos.values()]
    .sort((a, b) => {
      if (a.empresa === null) return 1;
      if (b.empresa === null) return -1;
      return a.empresa.localeCompare(b.empresa, "pt-BR");
    });
}
