import {
  descreverVerificacao,
  linhasDaCamada,
  resumirConciliacao,
  type Conciliacao,
  type LinhaConciliacao,
} from "@/lib/conciliacao";
import { formatarData, formatarInteiro, formatarReal } from "@/lib/formatar";

const celula = "px-3 py-2 text-right tabular-nums whitespace-nowrap";

function numero(valor: number | null, formato: "inteiro" | "real"): string {
  if (valor === null) return "sem dado";
  return formato === "real" ? formatarReal(valor) : formatarInteiro(valor);
}

function TabelaCamada({
  titulo,
  rotuloOrigem,
  rotuloDestino,
  linhas,
}: {
  titulo: string;
  rotuloOrigem: string;
  rotuloDestino: string;
  linhas: readonly LinhaConciliacao[];
}) {
  if (linhas.length === 0) return null;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <caption className="pb-2 text-left font-semibold">{titulo}</caption>
        <thead>
          <tr className="border-b border-borda text-suave">
            <th scope="col" className="px-3 py-2 text-left font-semibold">Verificação</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">{rotuloOrigem}</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">{rotuloDestino}</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Diferença</th>
            <th scope="col" className="px-3 py-2 text-left font-semibold">Situação</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((linha) => {
            const descricao = descreverVerificacao(linha);
            if (descricao === null) return null;
            const divergente = linha.situacao === "divergente";
            return (
              <tr key={`${linha.camada}-${linha.verificacao}`} className="border-b border-borda align-top">
                <th scope="row" className="px-3 py-2 text-left font-normal">
                  {descricao.rotulo}
                  {divergente && <p className="mt-1 max-w-md text-suave">{descricao.seDivergir}</p>}
                </th>
                <td className={celula}>{numero(linha.esperado, descricao.formato)}</td>
                <td className={celula}>{numero(linha.obtido, descricao.formato)}</td>
                <td className={celula}>{numero(linha.diferenca, descricao.formato)}</td>
                <td className={`px-3 py-2 ${divergente ? "font-semibold text-alerta" : ""}`}>
                  {divergente ? "Divergente" : "Confere"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Mostra a última conciliação automática: a carga conferida contra a própria API antes de o financeiro
// conferir contra o ERP. Sem conciliação gravada, explica quando ela aparece.
export function SecaoConciliacao({ conciliacao }: { conciliacao: Conciliacao | null }) {
  return (
    <section aria-labelledby="folha-conciliacao" className="flex flex-col gap-3 secao">
      <h2 id="folha-conciliacao" className="font-serif text-xl font-semibold">
        Conciliação automática da carga
      </h2>
      {conciliacao === null ? (
        <p className="max-w-3xl text-sm text-suave">
          A conciliação roda no fim de cada carga e aparece aqui depois da próxima.
        </p>
      ) : (
        <ConteudoConciliacao conciliacao={conciliacao} />
      )}
    </section>
  );
}

function ConteudoConciliacao({ conciliacao }: { conciliacao: Conciliacao }) {
  const { partesIncompletas, divergentes, conferidas } = resumirConciliacao(conciliacao);
  const resumo =
    divergentes === 0
      ? `As ${formatarInteiro(conferidas)} verificações conferem.`
      : `${formatarInteiro(divergentes)} de ${formatarInteiro(conferidas)} verificações divergem; o motivo provável está na linha.`;
  return (
    <>
      <p className="max-w-3xl text-sm text-suave">
        Feita em {formatarData(conciliacao.verificadaEm)}. Compara o que a API do ERP devolveu com o que foi gravado
        no banco, e o banco com esta folha. Com tudo conferindo, a diferença que sobrar contra o relatório do ERP vem
        da data de corte ou de algo que a API não entrega.
      </p>
      <p role={divergentes > 0 ? "alert" : undefined} className={divergentes > 0 ? "font-semibold text-alerta" : undefined}>
        {resumo}
        {partesIncompletas > 0 &&
          ` A carga ainda tem ${formatarInteiro(partesIncompletas)} ${partesIncompletas === 1 ? "parte" : "partes"} por terminar, então os totais são do que já foi lido.`}
      </p>
      <TabelaCamada
        titulo="Da API do ERP para o banco"
        rotuloOrigem="Na API"
        rotuloDestino="No banco"
        linhas={linhasDaCamada(conciliacao, "origem_staging")}
      />
      <TabelaCamada
        titulo="Do banco para esta folha"
        rotuloOrigem="No banco"
        rotuloDestino="Na folha"
        linhas={linhasDaCamada(conciliacao, "staging_painel")}
      />
    </>
  );
}
