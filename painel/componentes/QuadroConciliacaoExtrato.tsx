import Link from "next/link";
import { alvoToque } from "@/lib/alvo-toque";
import { formatarData, formatarInteiro, formatarPercentual, formatarReal } from "@/lib/formatar";
import {
  enderecoPendencias,
  faixasIdade,
  fracaoConciliada,
  rotuloFaixa,
  type ResumoConciliacaoEmpresa,
} from "@/lib/pendencias-extrato";

const celula = "px-3 py-2.5 text-right whitespace-nowrap";
// O número tem um ou dois algarismos: em tela de toque o link ganha também largura mínima, alinhado à direita.
const link = `underline decoration-borda underline-offset-4 hover:decoration-current ${alvoToque} pointer-coarse:inline-block pointer-coarse:min-w-11`;

// Cada número de pendência leva à lista filtrada; zero fica sem link.
function Contagem({ quantidade, destino }: { quantidade: number; destino: string }) {
  if (quantidade === 0) return <span className="text-suave">0</span>;
  return (
    <Link href={destino} className={link}>
      {formatarInteiro(quantidade)}
    </Link>
  );
}

export function QuadroConciliacaoExtrato({ empresas }: { empresas: ResumoConciliacaoEmpresa[] }) {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Conciliação do extrato no ERP, por empresa">
      <table className="w-full border-collapse text-sm tabular-nums">
        <caption className="sr-only">
          Parte do extrato dos últimos 90 dias conciliada no ERP e movimentos ainda sem conciliação, por idade
        </caption>
        <thead>
          <tr className="border-b border-borda text-suave">
            <th scope="col" className="px-3 py-2.5 text-left font-medium">Empresa</th>
            <th scope="col" className={`${celula} font-medium`}>Conciliado em 90 dias</th>
            {faixasIdade.map((faixa) => (
              <th key={faixa} scope="col" className={`${celula} font-medium`}>{rotuloFaixa[faixa]}</th>
            ))}
            <th scope="col" className={`${celula} font-medium`}>Entradas sem conciliar</th>
            <th scope="col" className={`${celula} font-medium`}>Saídas sem conciliar</th>
          </tr>
        </thead>
        <tbody>
          {empresas.map((empresa) => {
            const fracao = fracaoConciliada(empresa);
            return (
              <tr key={empresa.empresaId} className="border-b border-borda last:border-0">
                <th scope="row" className="px-3 py-2.5 text-left font-normal">
                  <span className="block">{empresa.empresa}</span>
                  <span className="block text-suave">extrato até {formatarData(empresa.ultimoDia)}</span>
                </th>
                <td className={celula}>{fracao === null ? "sem movimento" : formatarPercentual(fracao)}</td>
                {faixasIdade.map((faixa) => (
                  <td key={faixa} className={celula}>
                    <Contagem quantidade={empresa.porFaixa[faixa]} destino={enderecoPendencias({ empresaId: empresa.empresaId, faixa })} />
                  </td>
                ))}
                <td className={celula}>{formatarReal(empresa.pendenteEntradas)}</td>
                <td className={celula}>{formatarReal(empresa.pendenteSaidas)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
