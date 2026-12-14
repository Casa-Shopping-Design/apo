import type { MesConferencia, SituacaoMes } from "@/lib/caixa";
import { rotuloMes } from "@/lib/empresa-periodo";
import { formatarReal } from "@/lib/formatar";

const situacoes: Record<SituacaoMes, { texto: string; classe: string }> = {
  confere: { texto: "Confere", classe: "border-entrada text-entrada" },
  difere: { texto: "Diferença", classe: "border-atencao text-atencao" },
  sem_contabilidade: { texto: "Sem lançamento contábil", classe: "border-borda text-suave" },
};

const celula = "px-3 py-2.5 text-right whitespace-nowrap";

function valorOuTraco(valor: number | null): string {
  return valor === null ? "sem dado" : formatarReal(valor);
}

export function TabelaConferenciaCaixa({ meses }: { meses: MesConferencia[] }) {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Extrato contra a contabilidade, mês a mês">
      <table className="w-full border-collapse text-sm tabular-nums">
        <caption className="sr-only">Variação do mês no extrato e no disponível da contabilidade, com a diferença</caption>
        <thead>
          <tr className="border-b border-borda text-suave">
            <th scope="col" className="px-3 py-2.5 text-left font-medium">Mês</th>
            <th scope="col" className={`${celula} font-medium`}>Extrato</th>
            <th scope="col" className={`${celula} font-medium`}>Contabilidade</th>
            <th scope="col" className={`${celula} font-medium`}>Diferença</th>
            <th scope="col" className="px-3 py-2.5 text-left font-medium">Situação</th>
          </tr>
        </thead>
        <tbody>
          {meses.map((mes) => {
            const situacao = situacoes[mes.situacao];
            return (
              <tr key={mes.competencia} className="border-b border-borda last:border-0">
                <th scope="row" className="px-3 py-2.5 text-left font-normal whitespace-nowrap">{rotuloMes(mes.competencia.slice(0, 7))}</th>
                <td className={celula}>{formatarReal(mes.variacaoExtrato)}</td>
                <td className={celula}>{valorOuTraco(mes.variacaoContabil)}</td>
                <td className={celula}>{valorOuTraco(mes.diferenca)}</td>
                <td className="px-3 py-2.5">
                  <span className={`inline-block rounded-sm border px-2 py-0.5 font-semibold whitespace-nowrap ${situacao.classe}`}>{situacao.texto}</span>
                  {mes.variacaoContabil !== null && mes.empresasSemContabilidade > 0 && (
                    <span className="mt-1 block text-suave">
                      {mes.empresasSemContabilidade === 1
                        ? "Fora da conta: 1 empresa sem balancete"
                        : `Fora da conta: ${mes.empresasSemContabilidade} empresas sem balancete`}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
