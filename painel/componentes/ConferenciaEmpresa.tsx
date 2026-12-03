import Link from "next/link";
import type { ReactNode } from "react";
import { situacaoIdentidade, type ContaSemMapa, type ControleEmpresa } from "@/lib/empresa";
import { rotuloMes } from "@/lib/empresa-periodo";
import { formatarReal } from "@/lib/formatar";
import { mensagensEmpresa } from "@/lib/mensagens-empresa";

const celula = "px-3 py-2.5 text-right align-top whitespace-nowrap";
const rotulo = "py-2.5 pr-3 pl-3 text-left align-top font-normal";

function Selo({ fecha, textoFecha, textoDiferenca }: { fecha: boolean; textoFecha: string; textoDiferenca: string }) {
  return (
    <p
      className={`w-fit rounded-sm border px-2 py-0.5 text-sm font-semibold ${
        fecha ? "border-entrada text-entrada" : "border-atencao text-atencao"
      }`}
    >
      {fecha ? textoFecha : textoDiferenca}
    </p>
  );
}

function Quadro({ id, titulo, children }: { id: string; titulo: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 secao">
      <h2 id={id} className="font-serif text-xl font-semibold">
        {titulo}
      </h2>
      {children}
    </section>
  );
}

function TabelaTresNumeros({ legenda, linhas }: { legenda: string; linhas: [string, number][] }) {
  return (
    <table className="w-full border-collapse text-sm tabular-nums">
      <caption className="sr-only">{legenda}</caption>
      <tbody>
        {linhas.map(([texto, valor], indice) => {
          const ultima = indice === linhas.length - 1;
          return (
            <tr key={texto} className={ultima ? "font-semibold" : "border-b border-borda"}>
              <th scope="row" className={ultima ? `${rotulo} font-semibold` : rotulo}>
                {texto}
              </th>
              <td className={celula}>{formatarReal(valor)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// Os três números de cada quadro vêm prontos da view de controle; a tela não subtrai nada.
export function QuadrosControle({ controle }: { controle: ControleEmpresa }) {
  const fechaCaixa = situacaoIdentidade(controle.diferencaIdentidade) === "fecha";
  const fechaBalanco = situacaoIdentidade(controle.diferencaBalanco) === "fecha";
  const semAjuste = situacaoIdentidade(controle.ajusteExerciciosAnteriores) === "fecha";
  const mes = rotuloMes(controle.competencia.slice(0, 7));
  return (
    <div className="grid grid-cols-1 gap-x-10 gap-y-8 xl:grid-cols-2">
      <Quadro id="titulo-identidade" titulo="DFC contra o caixa">
        <p className="text-sm text-suave">Posição acumulada no fim de {mes}.</p>
        <TabelaTresNumeros
          legenda="Caixa apurado pela DFC, caixa e equivalentes no balanço e a diferença entre os dois."
          linhas={[
            ["Caixa apurado pela DFC (1+2+3-4-5)", controle.caixaApuradoAcumulado],
            ["Caixa e equivalentes de caixa no balanço", controle.caixaEquivalentesAcumulado],
            ["Diferença", controle.diferencaIdentidade],
          ]}
        />
        <Selo fecha={fechaCaixa} textoFecha="Fecha com o caixa" textoDiferenca="Não fecha: confira as contas sem mapa abaixo" />
      </Quadro>
      <Quadro id="titulo-balanco" titulo="Ativo contra passivo e PL">
        <p className="text-sm text-suave">Posição acumulada no fim de {mes}.</p>
        <TabelaTresNumeros
          legenda="Total do ativo, total do passivo mais patrimônio líquido e a diferença entre os dois."
          linhas={[
            ["Total do ativo", controle.totalAtivo],
            ["Total do passivo e PL", controle.totalPassivoPl],
            ["Diferença", controle.diferencaBalanco],
          ]}
        />
        <Selo
          fecha={fechaBalanco}
          textoFecha="O balanço fecha"
          textoDiferenca="Não fecha: confira as contas sem mapa e se o resultado do mês foi apurado"
        />
      </Quadro>
      <Quadro id="titulo-lucros" titulo="Lucro da DRE contra lucros acumulados">
        <p className="text-sm text-suave">A diferença fica como linha própria e não é corrigida.</p>
        <TabelaTresNumeros
          legenda="Lucro líquido acumulado da DRE, bloco de lucros acumulados da DFC e os ajustes de exercícios anteriores."
          linhas={[
            ["Lucro líquido da DRE", controle.lucroLiquidoDre],
            ["Lucros acumulados (bloco 1 da DFC)", controle.lucrosAcumulados],
            ["Ajustes de exercícios anteriores", controle.ajusteExerciciosAnteriores],
          ]}
        />
        <Selo
          fecha={semAjuste}
          textoFecha="Sem ajuste de exercícios anteriores"
          textoDiferenca="Há ajuste de exercícios anteriores"
        />
      </Quadro>
    </div>
  );
}

export function ListaContasSemMapa({ contas, podeMapear }: { contas: ContaSemMapa[] | null; podeMapear: boolean }) {
  return (
    <Quadro id="titulo-sem-mapa" titulo="Contas sem mapa">
      {contas === null && (
        <p role="alert" className="text-alerta">
          {mensagensEmpresa.contasSemMapaIndisponivel}
        </p>
      )}
      {contas?.length === 0 && <p>{mensagensEmpresa.semContasSemMapa}</p>}
      {contas && contas.length > 0 && (
        <>
          <p className="text-sm text-suave">
            Contas com saldo ou movimento que não caem em nenhuma linha dos relatórios. Enquanto ficarem assim, o balanço e
            a DFC podem não fechar.
          </p>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-sm tabular-nums">
              <caption className="sr-only">Contas contábeis com saldo ou movimento e sem linha de relatório.</caption>
              <thead>
                <tr className="text-suave">
                  <th scope="col" className="border-b border-borda px-3 py-2.5 text-left font-medium">
                    Conta
                  </th>
                  <th scope="col" className="border-b border-borda px-3 py-2.5 text-left font-medium">
                    Nome
                  </th>
                  <th scope="col" className="border-b border-borda px-3 py-2.5 text-right font-medium">
                    Saldo final
                  </th>
                  <th scope="col" className="border-b border-borda px-3 py-2.5 text-right font-medium">
                    Movimento
                  </th>
                </tr>
              </thead>
              <tbody>
                {contas.map((conta) => (
                  <tr key={conta.conta} className="border-b border-borda last:border-b-0">
                    <th scope="row" className="px-3 py-2.5 text-left align-top font-normal whitespace-nowrap">
                      {conta.conta}
                    </th>
                    <td className="px-3 py-2.5 align-top">{conta.nome}</td>
                    <td className={celula}>{formatarReal(conta.saldoFinal)}</td>
                    <td className={celula}>{formatarReal(conta.movimento)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {podeMapear ? (
            <Link
              href="/empresas/mapa-contas?sem_mapa=1"
              className="w-fit text-sm font-medium text-destaque-forte underline decoration-destaque-forte/30 underline-offset-4 hover:decoration-current print:hidden"
            >
              Mapear estas contas
            </Link>
          ) : (
            <p className="text-sm text-suave">{mensagensEmpresa.pecaMapeamento}</p>
          )}
        </>
      )}
    </Quadro>
  );
}
