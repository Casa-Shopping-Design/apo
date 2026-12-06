import type { ObraConferencia, TotaisConferencia } from "@/lib/conferencia-financeiro";
import { formatarInteiro, formatarReal } from "@/lib/formatar";

export type ColunaFolha = { rotulo: string; campo: keyof TotaisConferencia; formato: "inteiro" | "real" };

const celula = "px-3 py-2 text-right tabular-nums whitespace-nowrap";

function valor(numero: number, formato: ColunaFolha["formato"]): string {
  return formato === "real" ? formatarReal(numero) : formatarInteiro(numero);
}

export function TabelaFolhaConferencia({
  titulo,
  ondeConferir,
  colunas,
  obras,
  totais,
}: {
  titulo: string;
  ondeConferir: string;
  colunas: readonly ColunaFolha[];
  obras: readonly ObraConferencia[];
  totais: TotaisConferencia;
}) {
  const idTitulo = `folha-${titulo.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  return (
    <section aria-labelledby={idTitulo} className="flex flex-col gap-3 secao">
      <h2 id={idTitulo} className="font-serif text-xl font-semibold">
        {titulo}
      </h2>
      <p className="max-w-3xl text-sm text-suave">{ondeConferir}</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-sm">
          <caption className="sr-only">{titulo} por obra</caption>
          <thead>
            <tr className="border-b border-borda text-suave">
              <th scope="col" className="px-3 py-2 text-left font-semibold">
                Obra (código no ERP)
              </th>
              {colunas.map((coluna) => (
                <th key={coluna.campo} scope="col" className={`${celula} font-semibold`}>
                  {coluna.rotulo}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {obras.map((obra) => (
              <tr key={obra.centroCustoId} className="border-b border-borda">
                <th scope="row" className="px-3 py-2 text-left font-normal">
                  {obra.obra} <span className="text-suave">({obra.obraIdOrigem})</span>
                </th>
                {colunas.map((coluna) => (
                  <td key={coluna.campo} className={celula}>
                    {valor(obra[coluna.campo], coluna.formato)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <th scope="row" className="px-3 py-2 text-left">
                Total
              </th>
              {colunas.map((coluna) => (
                <td key={coluna.campo} className={celula}>
                  {valor(totais[coluna.campo], coluna.formato)}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
