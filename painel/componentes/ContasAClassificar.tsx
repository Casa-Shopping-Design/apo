import { formatarData, formatarReal } from "@/lib/formatar";
import { textoSituacaoConta, type ContaAClassificar } from "@/lib/mapa-contas";

const classeCelula = "px-3 py-2.5 text-left align-top";

// Lista o que a equipe contábil precisa olhar antes de confiar nos relatórios: conta sem linha e conta nova que
// herdou a linha da sintética. Some quando não há nada a classificar.
export function ContasAClassificar({
  contas,
  nomesEmpresa,
  rotulosLinha,
}: {
  contas: ContaAClassificar[];
  nomesEmpresa: Record<string, string>;
  rotulosLinha: Record<string, string>;
}) {
  if (contas.length === 0) return null;
  return (
    <section aria-labelledby="titulo-a-classificar" className="flex flex-col gap-3 secao">
      <div className="flex flex-col gap-1">
        <h2 id="titulo-a-classificar" className="font-serif text-xl font-semibold">
          {contas.length === 1 ? "1 conta a classificar" : `${contas.length} contas a classificar`}
        </h2>
        <p className="max-w-3xl text-sm text-suave">
          Contas com saldo no balancete que o mapa não cobre, ou que apareceram depois de a sintética ser classificada
          e entraram na linha dela. A data é a da primeira carga em que a conta apareceu, porque a data de cadastro do
          ERP não indica conta nova. Para classificar, filtre o grupo da conta no mapa abaixo.
        </p>
      </div>
      <div className="relative overflow-x-auto quadro">
        <table className="w-full min-w-[720px] border-collapse text-sm">
          <caption className="sr-only">Contas contábeis a classificar, das mais novas para as mais antigas</caption>
          <thead>
            <tr className="text-suave">
              <th scope="col" className={`border-b border-borda font-medium ${classeCelula}`}>
                Empresa
              </th>
              <th scope="col" className={`border-b border-borda font-medium ${classeCelula}`}>
                Conta
              </th>
              <th scope="col" className={`border-b border-borda font-medium ${classeCelula}`}>
                Situação
              </th>
              <th scope="col" className={`border-b border-borda font-medium ${classeCelula}`}>
                Apareceu em
              </th>
              <th scope="col" className={`border-b border-borda text-right font-medium ${classeCelula}`}>
                Saldo
              </th>
            </tr>
          </thead>
          <tbody>
            {contas.map((conta) => (
              <tr key={`${conta.empresaId}-${conta.conta}`} className="border-b border-borda last:border-b-0">
                <td className={classeCelula}>{nomesEmpresa[conta.empresaId] ?? "Empresa sem acesso"}</td>
                <th scope="row" className={`font-normal ${classeCelula}`}>
                  <span className="font-semibold tabular-nums">{conta.conta}</span>
                  {conta.contaReduzida !== null && <span className="text-suave"> (reduzida {conta.contaReduzida})</span>}
                  <span className="block">{conta.nome}</span>
                </th>
                <td className={classeCelula}>{textoSituacaoConta(conta, rotulosLinha)}</td>
                <td className={`whitespace-nowrap ${classeCelula}`}>{conta.vistaEm ? formatarData(conta.vistaEm) : "sem data"}</td>
                <td className={`whitespace-nowrap text-right tabular-nums ${classeCelula}`}>
                  {conta.saldoFinal === null ? "" : formatarReal(conta.saldoFinal)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
