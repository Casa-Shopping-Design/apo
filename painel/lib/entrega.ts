// Situação da entrega pela data, não pelos meses: no mês da entrega a view já conta zero meses e a obra ainda
// não foi entregue. Datas puras no formato aaaa-mm-dd, que se comparam como texto; hoje é o dia em São Paulo.
import { formatarData, formatarMeses } from "./formatar";

export type SituacaoEntrega = "entregue" | "neste_mes" | "futura";

export function situacaoEntrega(dataEntrega: string, hoje: string): SituacaoEntrega {
  if (dataEntrega.slice(0, 10) <= hoje) return "entregue";
  return dataEntrega.slice(0, 7) === hoje.slice(0, 7) ? "neste_mes" : "futura";
}

export function notaEntrega(dataEntrega: string | null, mesesAteEntrega: number | null, hoje: string): string | undefined {
  if (!dataEntrega) return undefined;
  const data = formatarData(dataEntrega.slice(0, 10));
  switch (situacaoEntrega(dataEntrega, hoje)) {
    case "entregue":
      return `Obra entregue em ${data}.`;
    case "neste_mes":
      return `Entrega neste mês, em ${data}.`;
    case "futura":
      return `Entrega em ${data}, daqui a ${formatarMeses(mesesAteEntrega ?? 0)}.`;
  }
}
