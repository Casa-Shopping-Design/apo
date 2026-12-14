// Regras puras da tela de caixa diário. Saldo, variação e conferência chegam prontos do banco; aqui só se lê, se
// escolhe o período e se acham os extremos dele.

import { numeroOuNulo, numeroOuZero } from "./consultas/resumo-origem";
import { lerPeriodo, somarDias, umValor, type BuscaUrl, type Periodo } from "./periodo-filtro";
import { idValido } from "./uuid";

export type EmpresaCaixa = {
  empresaId: string;
  empresa: string;
  primeiroDia: string;
  ultimoDia: string;
  // Fim do mês de onde o saldo parte; nulo quando a empresa não tem balancete.
  saldoEm: string | null;
  saldoConfere: boolean;
};

export const colunasEmpresaCaixa = "empresa_id, empresa, primeiro_dia, ultimo_dia, saldo_em, saldo_confere";

export function lerEmpresaCaixa(linha: Record<string, unknown>): EmpresaCaixa {
  return {
    empresaId: String(linha.empresa_id),
    empresa: String(linha.empresa ?? ""),
    primeiroDia: String(linha.primeiro_dia),
    ultimoDia: String(linha.ultimo_dia),
    saldoEm: linha.saldo_em ? String(linha.saldo_em) : null,
    saldoConfere: linha.saldo_confere === true,
  };
}

export type DiaCaixa = {
  dia: string;
  entradas: number;
  saidas: number;
  transferencias: number;
  ajustes: number;
  variacao: number;
  acumulado: number;
  saldo: number | null;
  movimentos: number;
  conciliados: number;
};

export function lerDiaCaixa(linha: Record<string, unknown>): DiaCaixa {
  return {
    dia: String(linha.dia),
    entradas: numeroOuZero(linha.entradas),
    saidas: numeroOuZero(linha.saidas),
    transferencias: numeroOuZero(linha.transferencias),
    ajustes: numeroOuZero(linha.ajustes),
    variacao: numeroOuZero(linha.variacao),
    acumulado: numeroOuZero(linha.acumulado),
    saldo: numeroOuNulo(linha.saldo),
    movimentos: numeroOuZero(linha.movimentos),
    conciliados: numeroOuZero(linha.conciliados),
  };
}

export type SituacaoMes = "confere" | "difere" | "sem_contabilidade";

export type MesConferencia = {
  competencia: string;
  variacaoExtrato: number;
  variacaoContabil: number | null;
  diferenca: number | null;
  situacao: SituacaoMes;
  empresasSemContabilidade: number;
};

// Meio centavo de folga, só para o arredondamento do número que chega como texto.
const tolerancia = 0.005;

export function lerMesConferencia(linha: Record<string, unknown>): MesConferencia {
  const diferenca = numeroOuNulo(linha.diferenca);
  return {
    competencia: String(linha.competencia),
    variacaoExtrato: numeroOuZero(linha.variacao_extrato),
    variacaoContabil: numeroOuNulo(linha.variacao_contabil),
    diferenca,
    situacao: diferenca === null ? "sem_contabilidade" : Math.abs(diferenca) < tolerancia ? "confere" : "difere",
    empresasSemContabilidade: numeroOuZero(linha.empresas_sem_contabilidade),
  };
}

export const maximoDiasCaixa = 366;
const padraoDias = 90;

export type FiltroCaixa = Periodo & { empresaId: string | null; primeiroDia: string; ultimoDia: string };

// Empresa que não está na lista cai em todas. O período anda dentro do que o extrato cobre: sem datas na URL, os
// últimos 90 dias até o último dia lido, e não até hoje. O(e) em empresas.
export function lerFiltroCaixa(busca: BuscaUrl, empresas: EmpresaCaixa[]): FiltroCaixa {
  const pedida = umValor(busca, "empresa");
  const empresaId = idValido(pedida) && empresas.some((empresa) => empresa.empresaId === pedida) ? pedida : null;
  const escolhidas = empresasDoFiltro(empresas, empresaId);
  const primeiroDia = escolhidas.map((empresa) => empresa.primeiroDia).reduce((a, b) => (a < b ? a : b));
  const ultimoDia = escolhidas.map((empresa) => empresa.ultimoDia).reduce((a, b) => (a > b ? a : b));
  const periodo = lerPeriodo(busca, ultimoDia, padraoDias, maximoDiasCaixa);
  return { ...periodo, empresaId, primeiroDia, ultimoDia };
}

export function empresasDoFiltro(empresas: EmpresaCaixa[], empresaId: string | null): EmpresaCaixa[] {
  return empresaId ? empresas.filter((empresa) => empresa.empresaId === empresaId) : empresas;
}

export function enderecoCaixa(empresaId: string | null, de: string, ate: string): string {
  const busca = new URLSearchParams();
  if (empresaId) busca.set("empresa", empresaId);
  busca.set("de", de);
  busca.set("ate", ate);
  return `/caixa?${busca.toString()}`;
}

// Atalhos contados do último dia lido; o que começaria antes do primeiro dia do extrato começa nele.
export function atalhosCaixa(filtro: FiltroCaixa): { rotulo: string; destino: string; ativo: boolean }[] {
  const opcoes = [
    { rotulo: "30 dias", dias: 30 },
    { rotulo: "90 dias", dias: 90 },
    { rotulo: "6 meses", dias: 183 },
    { rotulo: "12 meses", dias: 365 },
  ];
  return opcoes.map(({ rotulo, dias }) => {
    const inicio = somarDias(filtro.ultimoDia, -(dias - 1));
    const de = inicio < filtro.primeiroDia ? filtro.primeiroDia : inicio;
    return {
      rotulo,
      destino: enderecoCaixa(filtro.empresaId, de, filtro.ultimoDia),
      ativo: filtro.ate === filtro.ultimoDia && filtro.de === de,
    };
  });
}

export type ResumoCaixa = {
  inicio: string;
  fim: string;
  saldoFinal: number | null;
  acumulado: number;
  maiorAlta: DiaCaixa | null;
  maiorQueda: DiaCaixa | null;
  entradas: number;
  saidas: number;
  transferencias: number;
  ajustes: number;
  // Fração de 0 a 1; nula quando o período não tem movimento.
  conciliado: number | null;
};

// Uma passada, O(d) nos dias do período. Somas em centavos para não acumular erro de ponto flutuante.
export function resumirCaixa(dias: DiaCaixa[]): ResumoCaixa | null {
  if (dias.length === 0) return null;
  const total = { entradas: 0, saidas: 0, transferencias: 0, ajustes: 0, movimentos: 0, conciliados: 0 };
  let maiorAlta: DiaCaixa | null = null;
  let maiorQueda: DiaCaixa | null = null;
  for (const dia of dias) {
    if (dia.variacao > (maiorAlta?.variacao ?? 0)) maiorAlta = dia;
    if (dia.variacao < (maiorQueda?.variacao ?? 0)) maiorQueda = dia;
    total.entradas += Math.round(dia.entradas * 100);
    total.saidas += Math.round(dia.saidas * 100);
    total.transferencias += Math.round(dia.transferencias * 100);
    total.ajustes += Math.round(dia.ajustes * 100);
    total.movimentos += dia.movimentos;
    total.conciliados += dia.conciliados;
  }
  const ultimo = dias[dias.length - 1];
  return {
    inicio: dias[0].dia,
    fim: ultimo.dia,
    saldoFinal: ultimo.saldo,
    acumulado: ultimo.acumulado,
    maiorAlta,
    maiorQueda,
    entradas: total.entradas / 100,
    saidas: total.saidas / 100,
    transferencias: total.transferencias / 100,
    ajustes: total.ajustes / 100,
    conciliado: total.movimentos > 0 ? total.conciliados / total.movimentos : null,
  };
}
