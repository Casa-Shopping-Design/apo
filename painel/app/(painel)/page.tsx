import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { IndicadoresObra } from "@/componentes/CartaoIndicador";
import { FaixaCarteira } from "@/componentes/FaixaCarteira";
import { FaixaResultado } from "@/componentes/FaixaResultado";
import { IndicadorVgv } from "@/componentes/IndicadorVgv";
import { SecaoAlertas } from "@/componentes/ListaAlertas";
import { TabelaObras } from "@/componentes/TabelaObras";
import type { AlertaObra } from "@/lib/alertas";
import { ExplicacaoIndicador } from "@/componentes/ExplicacaoIndicador";
import { lerAcessoCarga } from "@/lib/consultas/carga-pedido";
import { buscarCarteira, listarAlertas, type PosicaoCarteira } from "@/lib/consultas/carteira";
import { buscarResumoCarteira, listarResumoDre } from "@/lib/consultas/dre";
import { listarEmpresas } from "@/lib/consultas/empresas";
import { listarEmpresasDasObras, listarPosicaoObras, type PosicaoObra } from "@/lib/consultas/posicao";
import { contarUnidadesSemValor } from "@/lib/consultas/unidades";
import { percentualOuSemBase, type ResumoCarteiraDre, type ResumoDre } from "@/lib/dre";
import type { ResumoEmpresa } from "@/lib/empresa";
import { mesDe, rotuloMes } from "@/lib/empresa-periodo";
import { formatarReal } from "@/lib/formatar";
import { colunasDoGrupo, ordenarGruposParaGrade } from "@/lib/grade-obras";
import { mensagens } from "@/lib/mensagens";
import { somarSemValor, semPendenciaDeValor, type UnidadesSemValor } from "@/lib/unidades-sem-preco";
import { agruparPorEmpresa, obraComMovimento, type EmpresaCadastro, type EmpresaDaObra } from "@/lib/visao-geral";

export const metadata: Metadata = { title: "Visão geral" };

// Cada bloco falha sozinho: sem alertas, sem carteira, sem resultado ou sem empresas, as obras continuam na tela.
async function carregarVisaoGeral(): Promise<{
  obras: PosicaoObra[] | null;
  carteira: PosicaoCarteira | null;
  alertas: AlertaObra[] | null;
  resultado: ResumoCarteiraDre | null;
  empresas: { vinculos: EmpresaDaObra[]; empresas: EmpresaCadastro[] } | null;
  contabilidade: ResumoEmpresa[];
  semValor: Record<string, UnidadesSemValor>;
  margens: Map<string, ResumoDre>;
}> {
  const [obras, carteira, alertas, resultado, empresas, contabilidade, semValor, margens] = await Promise.all([
    listarPosicaoObras().catch(() => null),
    buscarCarteira().catch(() => null),
    listarAlertas().catch(() => null),
    buscarResumoCarteira().catch(() => null),
    listarEmpresasDasObras().catch(() => null),
    listarEmpresas().catch(() => []),
    contarUnidadesSemValor().catch(() => ({})),
    listarResumoDre().catch(() => [] as ResumoDre[]),
  ]);
  return {
    obras,
    carteira,
    alertas,
    resultado,
    empresas,
    contabilidade,
    semValor,
    margens: new Map(margens.map((linha) => [linha.centroCustoId, linha])),
  };
}

// O caixa da empresa vem do balanço, não dos títulos da obra. Sem balancete carregado, a linha não aparece.
function CaixaEmpresa({ resumo }: { resumo: ResumoEmpresa | undefined }) {
  if (!resumo?.ultimaCompetencia || resumo.caixaEquivalentes === null) return null;
  return (
    <p className="text-sm text-suave">
      Caixa e equivalentes <ExplicacaoIndicador chave="caixa_empresa" rotulo="Caixa e equivalentes da empresa" />{" "}
      <span className="font-semibold text-texto tabular-nums">{formatarReal(resumo.caixaEquivalentes)}</span> em{" "}
      {rotuloMes(mesDe(resumo.ultimaCompetencia))}, pela contabilidade.{" "}
      <Link href={`/empresas/${resumo.empresaId}`} className="text-destaque-forte underline decoration-destaque-forte/30 underline-offset-4 hover:decoration-current">
        Ver balanço
      </Link>
    </p>
  );
}

// O resultado da obra é DRE, não caixa: fica numa linha à parte, com o caminho para a DRE de viabilidade.
// A linha encosta no pé do cartão, para ficar na mesma altura nos cartões da mesma fileira.
function MargemObra({ margem, centroCustoId }: { margem: ResumoDre; centroCustoId: string }) {
  return (
    <p className="mt-auto border-t border-borda pt-4 text-sm text-suave">
      Margem operacional{" "}
      <span className="font-semibold text-texto tabular-nums">
        {percentualOuSemBase(margem.margemOperacionalViabilidade)}
      </span>{" "}
      no estudo e{" "}
      <span className="font-semibold text-texto tabular-nums">
        {percentualOuSemBase(margem.margemOperacionalTendencia)}
      </span>{" "}
      na tendência.{" "}
      <Link href={`/obras/${centroCustoId}/dre`} className="text-destaque-forte underline decoration-destaque-forte/30 underline-offset-4 hover:decoration-current">
        Ver DRE
      </Link>
    </p>
  );
}

function CartaoObra({
  obra,
  nivelTitulo,
  semValor,
  margem,
}: {
  obra: PosicaoObra;
  nivelTitulo: "h2" | "h3";
  semValor: UnidadesSemValor;
  margem: ResumoDre | undefined;
}) {
  const Titulo = nivelTitulo;
  // O nome é o caminho para a tela da obra: leva a cor de link e a altura de toque, sem aumentar o cartão.
  // Os indicadores ficam lado a lado só quando o cartão tem largura para dois valores em reais.
  return (
    <article aria-labelledby={`obra-${obra.centro_custo_id}`} className="@container flex h-full flex-col gap-5 secao">
      <Titulo id={`obra-${obra.centro_custo_id}`} className="font-serif text-xl font-semibold">
        <Link
          href={`/obras/${obra.centro_custo_id}`}
          className="-my-2 inline-flex min-h-11 items-center text-destaque-forte underline-offset-4 hover:underline"
        >
          {obra.obra}
        </Link>
      </Titulo>
      <div className="grid grid-cols-1 gap-5 @sm:grid-cols-2">
        <div className="@sm:col-span-2">
          <IndicadorVgv valores={obra} semValor={semValor} />
        </div>
        <IndicadoresObra posicao={obra} />
      </div>
      {margem && <MargemObra margem={margem} centroCustoId={obra.centro_custo_id} />}
    </article>
  );
}

// A grade mede a largura da área de conteúdo, não a da janela: duas colunas a partir de 768 px e três a partir
// de 1024 px, com o menu lateral aberto ou não.
const colunasGrade = "grid grid-cols-1 gap-x-8 @3xl:grid-cols-2 @5xl:grid-cols-3";

const larguraGrupo: Record<1 | 2 | 3, string> = {
  1: "",
  2: "@3xl:col-span-2",
  3: "@3xl:col-span-2 @5xl:col-span-3",
};

// Centros de custo do ERP sem nenhum valor no painel ficam numa lista recolhida, com link, para não esconder
// nada de quem procura um deles.
function CentrosSemMovimento({ centros }: { centros: PosicaoObra[] }) {
  if (centros.length === 0) return null;
  return (
    <details className="flex flex-col gap-3 text-sm">
      <summary className="w-fit cursor-pointer font-semibold">
        {centros.length === 1
          ? "1 centro de custo sem valor no painel"
          : `${centros.length} centros de custo sem valor no painel`}
      </summary>
      <p className="mt-3 max-w-3xl text-suave">{mensagens.posicao.semMovimento}</p>
      <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {centros.map((centro) => (
          <li key={centro.centro_custo_id}>
            <Link href={`/obras/${centro.centro_custo_id}`} className="text-destaque-forte underline decoration-destaque-forte/30 underline-offset-4 hover:decoration-current">
              {centro.obra}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

// Seis consultas em paralelo, todas em views somadas no banco ou tabelas pequenas; o fluxo mensal fica para a
// tela de cada obra. As obras saem agrupadas pela empresa do cadastro do ERP, como o Braga separa: empresa (SPE
// ou incorporadora) e, embaixo, os empreendimentos.
// A faixa de resultado só aparece para quem o RLS deixa ler a DRE (diretor e financeiro com segundo fator, e
// leitura).
export default async function PaginaVisaoGeral() {
  // O operador da plataforma não lê dado de negócio: a tela dele é a de carga.
  if ((await lerAcessoCarga()).operador) redirect("/carga");
  const { obras, carteira, alertas, resultado, empresas, contabilidade, semValor, margens } = await carregarVisaoGeral();
  const resumoPorEmpresa = new Map(contabilidade.map((resumo) => [resumo.empresaId, resumo]));
  const comMovimento = obras?.filter(obraComMovimento) ?? [];
  const semMovimento = obras?.filter((obra) => !obraComMovimento(obra)) ?? [];
  const grupos = agruparPorEmpresa(comMovimento, empresas?.vinculos ?? [], empresas?.empresas ?? []);
  const comSecoes = grupos.some((grupo) => grupo.empresa !== null);

  return (
    <>
      <h1 className="font-serif text-[28px] font-semibold">Visão geral</h1>
      {resultado && <FaixaResultado resumo={resultado} />}
      {obras === null && (
        <p role="alert" className="text-alerta">
          {mensagens.posicao.indisponivel}
        </p>
      )}
      {obras?.length === 0 && <p>{mensagens.posicao.semObras}</p>}
      {obras && obras.length > 0 && (
        <>
          {/* Centro de custo zerado não muda soma nenhuma, mas não conta como obra somada. */}
          {carteira && comMovimento.length > 1 && (
            <FaixaCarteira carteira={{ ...carteira, obras: comMovimento.length }} semValor={somarSemValor(semValor)} />
          )}
          <SecaoAlertas alertas={alertas} mostrarObra={comMovimento.length > 1} />
          {comMovimento.length === 0 && <p>{mensagens.posicao.semObrasComValor}</p>}
          {comSecoes ? (
            // Cada empresa ocupa na grade tantas colunas quantas obras tem; o título e os cartões seguem as
            // linhas da grade de fora, então empresas vizinhas ficam alinhadas mesmo com títulos de alturas
            // diferentes. A margem negativa tira do primeiro bloco o respiro que separa uma fileira da outra.
            <div className="@container">
              <div className={`-mt-6 gap-y-4 ${colunasGrade}`}>
                {ordenarGruposParaGrade(grupos).map((grupo) => (
                  <section
                    key={grupo.empresa ?? "sem-empresa"}
                    aria-label={grupo.empresa ?? "Obras sem empresa no cadastro"}
                    className={`row-span-2 grid grid-cols-subgrid grid-rows-subgrid ${larguraGrupo[colunasDoGrupo(grupo.obras.length)]}`}
                  >
                    <div className="col-span-full flex flex-col gap-1 border-b border-borda pt-6 pb-2">
                      <h2 className="font-serif text-xl font-semibold">{grupo.empresa ?? "Sem empresa no cadastro"}</h2>
                      {grupo.empresaId && <CaixaEmpresa resumo={resumoPorEmpresa.get(grupo.empresaId)} />}
                    </div>
                    <ul
                      aria-label={`Obras de ${grupo.empresa ?? "empresa não identificada"}`}
                      className="col-span-full grid grid-cols-subgrid gap-y-8"
                    >
                      {grupo.obras.map((obra) => (
                        <li key={obra.centro_custo_id}>
                          <CartaoObra
                            obra={obra}
                            nivelTitulo="h3"
                            semValor={semValor[obra.centro_custo_id] ?? semPendenciaDeValor}
                            margem={margens.get(obra.centro_custo_id)}
                          />
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            </div>
          ) : (
            comMovimento.length > 0 && (
              <div className="@container">
                <ul aria-label="Obras" className={`gap-y-8 ${colunasGrade}`}>
                  {comMovimento.map((obra) => (
                    <li key={obra.centro_custo_id}>
                      <CartaoObra
                        obra={obra}
                        nivelTitulo="h2"
                        semValor={semValor[obra.centro_custo_id] ?? semPendenciaDeValor}
                        margem={margens.get(obra.centro_custo_id)}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            )
          )}
          {comMovimento.length > 0 && <TabelaObras obras={comMovimento} />}
          <CentrosSemMovimento centros={semMovimento} />
        </>
      )}
    </>
  );
}
