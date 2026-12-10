// Regras puras da conciliação automática da carga (migration 0079), sem banco, para o vitest provar os casos.

import { numeroOuNulo } from "./consultas/resumo-origem";

export type Camada = "completude" | "origem_staging" | "staging_painel";
export type SituacaoConciliacao = "ok" | "divergente" | "incompleta";

export type LinhaConciliacao = {
  camada: Camada;
  verificacao: string;
  esperado: number | null;
  obtido: number | null;
  diferenca: number | null;
  situacao: SituacaoConciliacao;
};

export type Conciliacao = { verificadaEm: string; linhas: LinhaConciliacao[] };

export const colunasConciliacao = "verificado_em, camada, verificacao, esperado, obtido, diferenca, situacao";

const camadas: readonly Camada[] = ["completude", "origem_staging", "staging_painel"];
const situacoes: readonly SituacaoConciliacao[] = ["ok", "divergente", "incompleta"];

// Linha com camada ou situação fora da lista vem de uma versão mais nova do banco; ela fica de fora em vez de
// aparecer com rótulo errado.
export function lerConciliacao(linhas: readonly Record<string, unknown>[]): Conciliacao | null {
  if (linhas.length === 0) return null;
  const lidas: LinhaConciliacao[] = [];
  for (const linha of linhas) {
    const camada = linha.camada as Camada;
    const situacao = linha.situacao as SituacaoConciliacao;
    if (!camadas.includes(camada) || !situacoes.includes(situacao)) continue;
    lidas.push({
      camada,
      verificacao: String(linha.verificacao ?? ""),
      esperado: numeroOuNulo(linha.esperado),
      obtido: numeroOuNulo(linha.obtido),
      diferenca: numeroOuNulo(linha.diferenca),
      situacao,
    });
  }
  return { verificadaEm: String(linhas[0].verificado_em), linhas: lidas };
}

type Descricao = { rotulo: string; formato: "inteiro" | "real"; seDivergir: string };

const foraDaObra =
  "O que é de empreendimento sem obra no APO fica fora do painel. Confira se o empreendimento foi liberado ao usuário de API.";
const folhaNaoFecha =
  "A folha não fecha com o que está gravado no banco. Avise o suporte do APO antes de comparar com o ERP.";

const descricoes: Record<string, Descricao> = {
  "origem_staging:unidades": { rotulo: "Unidades", formato: "inteiro", seDivergir: foraDaObra },
  "origem_staging:contratos": { rotulo: "Contratos de venda", formato: "inteiro", seDivergir: foraDaObra },
  "origem_staging:titulos_pagar": {
    rotulo: "Títulos a pagar",
    formato: "inteiro",
    seDivergir: "Título sem nenhuma data de vencimento fica fora do a pagar.",
  },
  "origem_staging:titulos_pagar_valor": {
    rotulo: "Valor dos títulos a pagar",
    formato: "real",
    seDivergir: "Título sem data de vencimento, ou com parcelas que não somam o valor do título.",
  },
  "origem_staging:pago": {
    rotulo: "Pago nos títulos",
    formato: "real",
    seDivergir: "Pagamento de título que ficou fora do a pagar.",
  },
  "origem_staging:a_receber": {
    rotulo: "Saldo a receber",
    formato: "real",
    seDivergir: `Parcela sem vencimento ou de contrato sem obra. ${foraDaObra}`,
  },
  "origem_staging:recebido": {
    rotulo: "Recebido nas parcelas",
    formato: "real",
    seDivergir: `Recebimento de parcela que ficou fora do a receber. ${foraDaObra}`,
  },
  "staging_painel:a_pagar_aberto": { rotulo: "A pagar em aberto", formato: "real", seDivergir: folhaNaoFecha },
  "staging_painel:a_receber_aberto": { rotulo: "A receber em aberto", formato: "real", seDivergir: folhaNaoFecha },
  "staging_painel:recebido": { rotulo: "Recebido desde o início", formato: "real", seDivergir: folhaNaoFecha },
  "staging_painel:unidades": { rotulo: "Unidades", formato: "inteiro", seDivergir: folhaNaoFecha },
};

export function descreverVerificacao(linha: Pick<LinhaConciliacao, "camada" | "verificacao">): Descricao | null {
  return descricoes[`${linha.camada}:${linha.verificacao}`] ?? null;
}

// Linha sem descrição veio de verificação que o painel ainda não conhece; não entra na tabela.
export function linhasDaCamada(conciliacao: Conciliacao, camada: Exclude<Camada, "completude">) {
  return conciliacao.linhas.filter((linha) => linha.camada === camada && descreverVerificacao(linha) !== null);
}

export function resumirConciliacao(conciliacao: Conciliacao) {
  const comparadas = conciliacao.linhas.filter((linha) => linha.camada !== "completude");
  return {
    partesIncompletas: conciliacao.linhas.filter((linha) => linha.situacao === "incompleta").length,
    divergentes: comparadas.filter((linha) => linha.situacao === "divergente").length,
    conferidas: comparadas.length,
  };
}
