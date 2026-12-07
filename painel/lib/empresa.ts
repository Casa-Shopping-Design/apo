// Regras puras das telas de empresa (balanço, DRE, DFC, custo incorrido e conferência).
// Nenhuma conta de negócio: os valores chegam prontos do banco e aqui só são lidos, ordenados e transpostos.

import { idValido } from "./uuid";
import { numeroOuNulo, numeroOuZero, perfilVeConferencia } from "./consultas/resumo-origem";

export const perfisEmpresa = ["diretor", "financeiro", "leitura"] as const;

export function perfilVeEmpresas(perfil: string | null | undefined): boolean {
  return perfisEmpresa.some((permitido) => permitido === perfil);
}

// O mapa de contas muda todos os relatórios do tenant, então fica com quem grava o estudo.
export function perfilEditaMapa(perfil: string | null | undefined): boolean {
  return perfilVeConferencia(perfil);
}

// Gravar o mapa pede o segundo fator na sessão; o banco repete a conferência.
export function sessaoEditaMapa(perfil: string | null | undefined, aal: string | null | undefined): boolean {
  return perfilEditaMapa(perfil) && aal === "aal2";
}

export function idEmpresaValido(id: string): boolean {
  return idValido(id);
}

export type ResumoEmpresa = {
  empresaId: string;
  nome: string;
  nomeFantasia: string | null;
  obras: number;
  primeiraCompetencia: string | null;
  ultimaCompetencia: string | null;
  caixaEquivalentes: number | null;
  patrimonioLiquido: number | null;
  lucroLiquido: number | null;
  diferencaIdentidade: number | null;
  contasSemMapa: number;
};

export const colunasResumoEmpresa =
  "empresa_id, nome, nome_fantasia, obras, primeira_competencia, ultima_competencia, caixa_equivalentes, patrimonio_liquido, lucro_liquido, diferenca_identidade, contas_sem_mapa";

function textoOuNulo(valor: unknown): string | null {
  return valor === null || valor === undefined || valor === "" ? null : String(valor);
}

export function lerResumoEmpresa(linha: Record<string, unknown>): ResumoEmpresa {
  return {
    empresaId: String(linha.empresa_id),
    nome: String(linha.nome ?? ""),
    nomeFantasia: textoOuNulo(linha.nome_fantasia),
    obras: numeroOuZero(linha.obras),
    primeiraCompetencia: textoOuNulo(linha.primeira_competencia),
    ultimaCompetencia: textoOuNulo(linha.ultima_competencia),
    caixaEquivalentes: numeroOuNulo(linha.caixa_equivalentes),
    patrimonioLiquido: numeroOuNulo(linha.patrimonio_liquido),
    lucroLiquido: numeroOuNulo(linha.lucro_liquido),
    diferencaIdentidade: numeroOuNulo(linha.diferenca_identidade),
    contasSemMapa: numeroOuZero(linha.contas_sem_mapa),
  };
}

// O nome fantasia é o que a construtora usa no dia a dia; a razão social fica de subtítulo.
export function nomeExibido(empresa: Pick<ResumoEmpresa, "nome" | "nomeFantasia">): string {
  return empresa.nomeFantasia ?? empresa.nome;
}

export type LinhaDemonstrativo = {
  ordem: number;
  linha: string;
  rotulo: string;
  tipo: string;
  nivel: number;
  valor: number;
  contas: number;
  percentual: number | null;
};

export function lerLinhaDemonstrativo(linha: Record<string, unknown>, campoPercentual?: string): LinhaDemonstrativo {
  return {
    ordem: numeroOuZero(linha.ordem),
    linha: String(linha.linha),
    rotulo: String(linha.rotulo ?? linha.linha),
    tipo: String(linha.tipo ?? "conta"),
    nivel: numeroOuZero(linha.nivel),
    valor: numeroOuZero(linha.valor),
    contas: numeroOuZero(linha.contas),
    percentual: campoPercentual ? numeroOuNulo(linha[campoPercentual]) : null,
  };
}

export function linhaEmDestaque(tipo: string): boolean {
  return tipo === "total" || tipo === "grupo";
}

// O catálogo leva todas as linhas do CPC, mesmo as que nenhuma conta usa hoje (Goodwill, IFRS 16). A tela só
// mostra a linha que tem conta mapeada ou valor; o banco devolve as duas coisas e aqui só se decide.
export function linhaVisivel(linha: { contas: number; valor: number }): boolean {
  return linha.contas > 0 || linha.valor !== 0;
}

type LinhaComRotulo = { rotulo: string; tipo: string; nivel: number };

function mesmoRotulo(a: string, b: string): boolean {
  return a.trim().localeCompare(b.trim(), "pt-BR", { sensitivity: "base" }) === 0;
}

// O modelo do CPC tem grupo com uma conta só e o mesmo nome ("Caixa e Equivalentes de Caixa" duas vezes
// seguidas). Nesse caso a filha repete o grupo e sai da tela; o valor é o mesmo. Uma passada, O(n), sobre as
// linhas já na ordem do catálogo e já sem as invisíveis.
export function recolherFilhaRepetida<T extends LinhaComRotulo>(linhas: T[]): T[] {
  return linhas.filter((linha, indice) => {
    const pai = linhas[indice - 1];
    const seguinte = linhas[indice + 1];
    return !(
      pai !== undefined &&
      pai.tipo === "grupo" &&
      linha.tipo === "conta" &&
      linha.nivel === pai.nivel + 1 &&
      mesmoRotulo(linha.rotulo, pai.rotulo) &&
      (seguinte === undefined || seguinte.nivel <= pai.nivel)
    );
  });
}

// O indicador da aba de custo chega da função do banco como linha própria, em fração.
export const linhasIndicadorCusto = ["pct_levado_ao_resultado"] as const;
export type IndicadoresCusto = { pctLevadoAoResultado: number | null };

export function ehLinhaIndicador(linha: { tipo: string; linha: string }): boolean {
  return linha.tipo === "indicador" || (linhasIndicadorCusto as readonly string[]).includes(linha.linha);
}

export function separarIndicadoresCusto(linhas: LinhaDemonstrativo[]): {
  linhas: LinhaDemonstrativo[];
  indicadores: IndicadoresCusto;
} {
  const porLinha = new Map(linhas.filter(ehLinhaIndicador).map((linha) => [linha.linha, linha.valor]));
  return {
    linhas: linhas.filter((linha) => !ehLinhaIndicador(linha)),
    indicadores: {
      pctLevadoAoResultado: porLinha.get("pct_levado_ao_resultado") ?? null,
    },
  };
}

export type LinhaMensal = {
  linha: string;
  rotulo: string;
  ordem: number;
  tipo: string;
  nivel: number;
  competencia: string;
  valorMes: number;
  valorAcumulado: number;
  contas: number;
};

export const colunasMensal = "linha, rotulo, ordem, tipo, nivel, competencia, valor_mes, valor_acumulado, contas";

export function lerLinhaMensal(linha: Record<string, unknown>): LinhaMensal {
  return {
    linha: String(linha.linha),
    rotulo: String(linha.rotulo ?? linha.linha),
    ordem: numeroOuZero(linha.ordem),
    tipo: String(linha.tipo ?? "conta"),
    nivel: numeroOuZero(linha.nivel),
    competencia: String(linha.competencia).slice(0, 7),
    valorMes: numeroOuZero(linha.valor_mes),
    valorAcumulado: numeroOuZero(linha.valor_acumulado),
    contas: numeroOuZero(linha.contas),
  };
}

export type LinhaGrade = { linha: string; rotulo: string; tipo: string; nivel: number; valores: (number | null)[] };

// Transpõe a view mensal (uma linha por linha do relatório e mês) em uma linha por linha do relatório, com uma
// coluna por mês. O(n) sobre as linhas com dicionário, mais a ordenação das ~110 linhas do maior relatório.
// Mês sem valor fica nulo, e a tela mostra vazio em vez de zero inventado. Linha sem conta e sem valor em
// nenhum mês da grade sai, como na tabela do período.
export function montarGradeMensal(linhas: LinhaMensal[], meses: string[], acumulado: boolean): LinhaGrade[] {
  const posicaoMes = new Map(meses.map((mes, indice) => [mes, indice]));
  const porLinha = new Map<string, LinhaGrade>();
  const ordemDaLinha = new Map<string, number>();
  const visiveis = new Set<string>();
  for (const linha of linhas) {
    const indice = posicaoMes.get(linha.competencia);
    if (indice === undefined) continue;
    let destino = porLinha.get(linha.linha);
    if (!destino) {
      destino = { linha: linha.linha, rotulo: linha.rotulo, tipo: linha.tipo, nivel: linha.nivel, valores: meses.map(() => null) };
      porLinha.set(linha.linha, destino);
      ordemDaLinha.set(linha.linha, linha.ordem);
    }
    const valor = acumulado ? linha.valorAcumulado : linha.valorMes;
    destino.valores[indice] = valor;
    if (linhaVisivel({ contas: linha.contas, valor })) visiveis.add(linha.linha);
  }
  return [...porLinha.values()]
    .filter((linha) => visiveis.has(linha.linha))
    .sort((a, b) => (ordemDaLinha.get(a.linha) ?? 0) - (ordemDaLinha.get(b.linha) ?? 0));
}

export type ControleEmpresa = {
  competencia: string;
  caixaApuradoAcumulado: number;
  caixaEquivalentesAcumulado: number;
  diferencaIdentidade: number;
  totalAtivo: number;
  totalPassivoPl: number;
  diferencaBalanco: number;
  lucrosAcumulados: number;
  lucroLiquidoDre: number;
  ajusteExerciciosAnteriores: number;
  contasSemMapa: number;
  movimentoSemMapa: number;
};

export const colunasControle =
  "competencia, caixa_apurado_acumulado, caixa_equivalentes_acumulado, diferenca_identidade, total_ativo, total_passivo_pl, diferenca_balanco, lucros_acumulados, lucro_liquido_dre, ajuste_exercicios_anteriores, contas_sem_mapa, movimento_sem_mapa";

export function lerControle(linha: Record<string, unknown>): ControleEmpresa {
  return {
    competencia: String(linha.competencia),
    caixaApuradoAcumulado: numeroOuZero(linha.caixa_apurado_acumulado),
    caixaEquivalentesAcumulado: numeroOuZero(linha.caixa_equivalentes_acumulado),
    diferencaIdentidade: numeroOuZero(linha.diferenca_identidade),
    totalAtivo: numeroOuZero(linha.total_ativo),
    totalPassivoPl: numeroOuZero(linha.total_passivo_pl),
    diferencaBalanco: numeroOuZero(linha.diferenca_balanco),
    lucrosAcumulados: numeroOuZero(linha.lucros_acumulados),
    lucroLiquidoDre: numeroOuZero(linha.lucro_liquido_dre),
    ajusteExerciciosAnteriores: numeroOuZero(linha.ajuste_exercicios_anteriores),
    contasSemMapa: numeroOuZero(linha.contas_sem_mapa),
    movimentoSemMapa: numeroOuZero(linha.movimento_sem_mapa),
  };
}

export type ContaSemMapa = {
  conta: string;
  contaReduzida: number | null;
  nome: string;
  grupo: string;
  saldoFinal: number;
  movimento: number;
};

export const colunasContaSemMapa = "conta, conta_reduzida, nome, grupo, saldo_final, movimento";

export function lerContaSemMapa(linha: Record<string, unknown>): ContaSemMapa {
  return {
    conta: String(linha.conta),
    contaReduzida: numeroOuNulo(linha.conta_reduzida),
    nome: String(linha.nome ?? ""),
    grupo: String(linha.grupo ?? ""),
    saldoFinal: numeroOuZero(linha.saldo_final),
    movimento: numeroOuZero(linha.movimento),
  };
}

// Centavo de diferença é arredondamento do ERP; o banco devolve a diferença, a tela só decide o selo.
const toleranciaCentavos = 0.005;

export type SituacaoIdentidade = "fecha" | "diferenca" | "sem_dado";

export function situacaoIdentidade(diferenca: number | null): SituacaoIdentidade {
  if (diferenca === null) return "sem_dado";
  return Math.abs(diferenca) < toleranciaCentavos ? "fecha" : "diferenca";
}
