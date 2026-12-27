import { colunaPresa, MolduraTabelaLarga } from "@/componentes/MolduraTabelaLarga";
import { classeCelulaValor, classeLinha, classeRotulo, rotuloComQuebras, textoValor } from "@/componentes/TabelaDemonstrativo";
import type { LinhaGrade } from "@/lib/empresa";
import { formatarMes } from "@/lib/formatar";

type Propriedades = {
  id: string;
  titulo: string;
  legenda: string;
  meses: string[];
  linhas: LinhaGrade[];
};

// Uma coluna por mês, até doze. O nome da linha fica fixo e a tabela rola para o lado dentro do contêiner, mês
// a mês: a largura da coluna presa e o encaixe da rolagem vêm de .moldura-colunas-iguais, no globals.css.
export function TabelaDemonstrativoMensal({ id, titulo, legenda, meses, linhas }: Propriedades) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="font-serif text-xl font-semibold">
        {titulo}
      </h2>
      <MolduraTabelaLarga dica="Arraste a tabela para o lado para ver todos os meses." colunasIguais>
        <table className="w-full min-w-[960px] border-collapse text-sm tabular-nums tela-estreita:min-w-0 print:min-w-0 print:text-[7pt]">
          <caption className="sr-only">{legenda}</caption>
          <thead>
            <tr className="text-suave">
              <th
                scope="col"
                className={`${colunaPresa} border-b border-borda bg-superficie px-3 py-3 text-left align-bottom font-medium`}
              >
                Linha
              </th>
              {meses.map((mes) => (
                <th
                  key={mes}
                  scope="col"
                  className="border-b border-borda px-3 py-3 text-right align-bottom font-medium"
                >
                  {formatarMes(mes)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {linhas.map((linha) => (
              <tr key={linha.linha} className={`border-b border-borda last:border-b-0 ${classeLinha(linha.tipo)}`}>
                <th scope="row" className={`${classeRotulo(linha.nivel, linha.tipo)} min-w-64`}>
                  {rotuloComQuebras(linha.rotulo)}
                </th>
                {linha.valores.map((valor, indice) => (
                  <td key={meses[indice]} className={classeCelulaValor}>
                    {textoValor(valor)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </MolduraTabelaLarga>
    </section>
  );
}
