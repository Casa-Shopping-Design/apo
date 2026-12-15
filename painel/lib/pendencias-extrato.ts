// Regras puras da lista do que ainda não tem data de conciliação no ERP: faixa de idade, página e leitura das
// linhas. As contas vêm prontas do banco (marts.extrato_pendente e marts.extrato_conciliacao_empresa).

import { numeroOuNulo, numeroOuZero } from "./consultas/resumo-origem";
import { entreOpcoes, somarDias, umValor, type BuscaUrl } from "./periodo-filtro";
import { idValido } from "./uuid";

export type ResumoConciliacaoEmpresa = {
  empresaId: string;
  empresa: string;
  ultimoDia: string;
  movimentos90Dias: number;
  conciliados90Dias: number;
  pendentes: number;
  porFaixa: Record<FaixaIdade, number>;
  pendenteEntradas: number;
  pendenteSaidas: number;
  pendenteMaisAntigo: string | null;
};

export const colunasResumoConciliacao =
  "empresa_id, empresa, ultimo_dia, movimentos_90_dias, conciliados_90_dias, pendentes, pendentes_ate_7_dias, pendentes_8_a_30_dias, pendentes_31_a_90_dias, pendentes_acima_90_dias, pendente_entradas, pendente_saidas, pendente_mais_antigo";

export function lerResumoConciliacao(linha: Record<string, unknown>): ResumoConciliacaoEmpresa {
  return {
    empresaId: String(linha.empresa_id),
    empresa: String(linha.empresa ?? ""),
    ultimoDia: String(linha.ultimo_dia),
    movimentos90Dias: numeroOuZero(linha.movimentos_90_dias),
    conciliados90Dias: numeroOuZero(linha.conciliados_90_dias),
    pendentes: numeroOuZero(linha.pendentes),
    porFaixa: {
      "ate-7": numeroOuZero(linha.pendentes_ate_7_dias),
      "8-30": numeroOuZero(linha.pendentes_8_a_30_dias),
      "31-90": numeroOuZero(linha.pendentes_31_a_90_dias),
      "acima-90": numeroOuZero(linha.pendentes_acima_90_dias),
    },
    pendenteEntradas: numeroOuZero(linha.pendente_entradas),
    pendenteSaidas: numeroOuZero(linha.pendente_saidas),
    pendenteMaisAntigo: linha.pendente_mais_antigo ? String(linha.pendente_mais_antigo) : null,
  };
}

// Fração conciliada nos últimos 90 dias; nula sem movimento no período.
export function fracaoConciliada(resumo: Pick<ResumoConciliacaoEmpresa, "movimentos90Dias" | "conciliados90Dias">): number | null {
  return resumo.movimentos90Dias > 0 ? resumo.conciliados90Dias / resumo.movimentos90Dias : null;
}

export const faixasIdade = ["ate-7", "8-30", "31-90", "acima-90"] as const;
export type FaixaIdade = (typeof faixasIdade)[number];

export const rotuloFaixa: Record<FaixaIdade, string> = {
  "ate-7": "Até 7 dias",
  "8-30": "8 a 30 dias",
  "31-90": "31 a 90 dias",
  "acima-90": "Mais de 90 dias",
};

const limitesFaixa: Record<FaixaIdade, [number, number | null]> = {
  "ate-7": [0, 7],
  "8-30": [8, 30],
  "31-90": [31, 90],
  "acima-90": [91, null],
};

// A faixa vira intervalo de datas, para o filtro cair no índice por dia em vez de calcular a idade linha a linha.
// Movimento datado no futuro tem idade negativa e conta como até 7 dias, como na view; por isso a primeira faixa
// não tem fim.
export function diasDaFaixa(faixa: FaixaIdade, hoje: string): { de: string | null; ate: string | null } {
  const [minimo, maximo] = limitesFaixa[faixa];
  return { de: maximo === null ? null : somarDias(hoje, -maximo), ate: minimo === 0 ? null : somarDias(hoje, -minimo) };
}

export const pendenciasPorPagina = 100;

export type FiltroPendencias = { empresaId: string | null; faixa: FaixaIdade | null; pagina: number };

// Empresa fora da lista cai em todas; página fora do formato vira a primeira.
export function lerFiltroPendencias(busca: BuscaUrl, empresas: { empresaId: string }[]): FiltroPendencias {
  const pedida = umValor(busca, "empresa");
  const empresaId = idValido(pedida) && empresas.some((empresa) => empresa.empresaId === pedida) ? pedida : null;
  const textoPagina = umValor(busca, "pagina") ?? "";
  const pagina = /^\d{1,4}$/.test(textoPagina) && Number(textoPagina) >= 1 ? Number(textoPagina) : 1;
  return { empresaId, faixa: entreOpcoes(faixasIdade, umValor(busca, "faixa")), pagina };
}

export function enderecoPendencias(filtro: Partial<FiltroPendencias>): string {
  const busca = new URLSearchParams();
  if (filtro.empresaId) busca.set("empresa", filtro.empresaId);
  if (filtro.faixa) busca.set("faixa", filtro.faixa);
  if (filtro.pagina && filtro.pagina > 1) busca.set("pagina", String(filtro.pagina));
  const texto = busca.toString();
  return texto ? `/caixa/sem-conciliacao?${texto}` : "/caixa/sem-conciliacao";
}

export type PendenciaExtrato = {
  idOrigem: number;
  empresaId: string;
  empresa: string;
  dia: string;
  efeito: number;
  categoria: string;
  operacao: string | null;
  idTitulo: number | null;
  parcela: number | null;
  idadeDias: number;
};

export const colunasPendencia = "id_origem, empresa_id, empresa, dia, efeito, categoria, operacao, id_titulo, parcela, idade_dias";

export function lerPendencia(linha: Record<string, unknown>): PendenciaExtrato {
  return {
    idOrigem: numeroOuZero(linha.id_origem),
    empresaId: String(linha.empresa_id),
    empresa: String(linha.empresa ?? ""),
    dia: String(linha.dia),
    efeito: numeroOuZero(linha.efeito),
    categoria: String(linha.categoria ?? "movimento"),
    operacao: linha.operacao ? String(linha.operacao) : null,
    idTitulo: numeroOuNulo(linha.id_titulo),
    parcela: numeroOuNulo(linha.parcela),
    idadeDias: numeroOuZero(linha.idade_dias),
  };
}

export function textoTitulo(pendencia: Pick<PendenciaExtrato, "idTitulo" | "parcela">): string {
  if (pendencia.idTitulo === null) return "sem título";
  return pendencia.parcela === null ? `Título ${pendencia.idTitulo}` : `Título ${pendencia.idTitulo}, parcela ${pendencia.parcela}`;
}

export function totalDePaginas(total: number): number {
  return Math.max(1, Math.ceil(total / pendenciasPorPagina));
}
