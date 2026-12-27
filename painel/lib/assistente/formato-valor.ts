import { formatarData, formatarPercentual, formatarReal } from "@/lib/formatar";

export const formatosColuna = ["texto", "real", "inteiro", "decimal", "percentual", "data", "mes"] as const;
export type FormatoColunaLivre = (typeof formatosColuna)[number];

const formatoInteiro = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const formatoDecimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });

// Fica fora de prompt.ts e de responder.ts para o chat, no navegador, formatar igual à redação sem carregar o
// catálogo nem o parser de SQL.
export function formatarValor(valor: unknown, formato: FormatoColunaLivre): string {
  if (valor === null || valor === undefined || valor === "") return "sem valor";
  switch (formato) {
    case "real":
      return formatarReal(Number(valor));
    case "inteiro":
      return formatoInteiro.format(Number(valor));
    case "decimal":
      return formatoDecimal.format(Number(valor));
    case "percentual":
      return formatarPercentual(Number(valor));
    case "data":
      return formatarData(String(valor));
    case "mes":
      return formatarData(String(valor)).slice(3);
    case "texto":
      return String(valor);
  }
}
