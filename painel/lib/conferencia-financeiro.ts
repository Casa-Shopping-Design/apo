// Regras puras da folha de conferência com o financeiro, sem banco, para o vitest provar os casos conhecidos.

import { numeroOuZero } from "./consultas/resumo-origem";

export type ObraConferencia = {
  centroCustoId: string;
  obra: string;
  obraIdOrigem: number;
  empresaIdOrigem: number | null;
  titulosAbertos: number;
  aPagarAberto: number;
  aPagarVencido: number;
  pago: number;
  parcelasAbertas: number;
  aReceberAberto: number;
  aReceberVencido: number;
  recebido: number;
  unidades: number;
  unidadesDisponiveis: number;
  unidadesReservadas: number;
  unidadesVendidas: number;
  estoqueDisponivel: number;
  disponiveisSemValor: number;
};

export type TotaisConferencia = Omit<ObraConferencia, "centroCustoId" | "obra" | "obraIdOrigem" | "empresaIdOrigem">;

export const colunasConferenciaFinanceiro =
  "centro_custo_id, obra, obra_id_origem, empresa_id_origem, titulos_abertos, a_pagar_aberto, a_pagar_vencido, pago, parcelas_abertas, a_receber_aberto, a_receber_vencido, recebido, unidades, unidades_disponiveis, unidades_reservadas, unidades_vendidas, estoque_disponivel, disponiveis_sem_valor";

export function lerObraConferencia(linha: Record<string, unknown>): ObraConferencia {
  const empresa = linha.empresa_id_origem;
  return {
    centroCustoId: String(linha.centro_custo_id),
    obra: String(linha.obra ?? ""),
    obraIdOrigem: numeroOuZero(linha.obra_id_origem),
    empresaIdOrigem: empresa === null || empresa === undefined ? null : numeroOuZero(empresa),
    titulosAbertos: numeroOuZero(linha.titulos_abertos),
    aPagarAberto: numeroOuZero(linha.a_pagar_aberto),
    aPagarVencido: numeroOuZero(linha.a_pagar_vencido),
    pago: numeroOuZero(linha.pago),
    parcelasAbertas: numeroOuZero(linha.parcelas_abertas),
    aReceberAberto: numeroOuZero(linha.a_receber_aberto),
    aReceberVencido: numeroOuZero(linha.a_receber_vencido),
    recebido: numeroOuZero(linha.recebido),
    unidades: numeroOuZero(linha.unidades),
    unidadesDisponiveis: numeroOuZero(linha.unidades_disponiveis),
    unidadesReservadas: numeroOuZero(linha.unidades_reservadas),
    unidadesVendidas: numeroOuZero(linha.unidades_vendidas),
    estoqueDisponivel: numeroOuZero(linha.estoque_disponivel),
    disponiveisSemValor: numeroOuZero(linha.disponiveis_sem_valor),
  };
}

const camposSomados = [
  "titulosAbertos",
  "aPagarAberto",
  "aPagarVencido",
  "pago",
  "parcelasAbertas",
  "aReceberAberto",
  "aReceberVencido",
  "recebido",
  "unidades",
  "unidadesDisponiveis",
  "unidadesReservadas",
  "unidadesVendidas",
  "estoqueDisponivel",
  "disponiveisSemValor",
] as const satisfies readonly (keyof TotaisConferencia)[];

// Soma em centavos para o total não carregar resíduo de ponto flutuante: a linha de total é a que o financeiro
// compara com o rodapé do relatório do ERP.
export function somarConferencia(obras: readonly ObraConferencia[]): TotaisConferencia {
  const totais = Object.fromEntries(camposSomados.map((campo) => [campo, 0])) as TotaisConferencia;
  for (const obra of obras) {
    for (const campo of camposSomados) totais[campo] += Math.round(obra[campo] * 100);
  }
  for (const campo of camposSomados) totais[campo] /= 100;
  return totais;
}

// Obra sem título, parcela nem unidade sai das tabelas e vai para uma lista à parte: zero no painel com
// movimento no ERP é justamente a divergência que a conferência procura.
export function obraTemMovimento(obra: ObraConferencia): boolean {
  return obra.titulosAbertos + obra.pago + obra.parcelasAbertas + obra.recebido + obra.unidades > 0;
}
