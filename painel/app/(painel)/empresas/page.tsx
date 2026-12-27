import type { Metadata } from "next";
import Link from "next/link";
import { AvisoTelaEmpresa } from "@/componentes/CabecalhoEmpresa";
import { alvoToque } from "@/lib/alvo-toque";
import { lerAcessoEmpresas, listarEmpresas } from "@/lib/consultas/empresas";
import { listarContasAClassificar } from "@/lib/consultas/mapa-contas";
import { nomeExibido, situacaoIdentidade, type ResumoEmpresa } from "@/lib/empresa";
import { mesDe, rotuloMes } from "@/lib/empresa-periodo";
import { formatarReal } from "@/lib/formatar";
import { mensagensEmpresa } from "@/lib/mensagens-empresa";

export const metadata: Metadata = { title: "Empresas" };

const titulo = "Empresas";

async function carregar(): Promise<ResumoEmpresa[] | null> {
  try {
    return await listarEmpresas();
  } catch {
    return null;
  }
}

function textoObras(obras: number): string {
  if (obras === 0) return "Sem obra (holding)";
  return obras === 1 ? "1 obra" : `${obras} obras`;
}

function valorOuTraco(valor: number | null): string {
  return valor === null ? "sem dado" : formatarReal(valor);
}

function SeloIdentidade({ empresa }: { empresa: ResumoEmpresa }) {
  const situacao = situacaoIdentidade(empresa.diferencaIdentidade);
  if (situacao === "sem_dado") return null;
  const fecha = situacao === "fecha";
  return (
    <span
      className={`w-fit rounded-sm border px-2 py-0.5 text-sm font-semibold ${
        fecha ? "border-entrada text-entrada" : "border-atencao text-atencao"
      }`}
    >
      {fecha ? "Fecha com o caixa" : `Diferença de ${formatarReal(empresa.diferencaIdentidade ?? 0)}`}
    </span>
  );
}

function CartaoEmpresa({ empresa }: { empresa: ResumoEmpresa }) {
  const idTitulo = `empresa-${empresa.empresaId}`;
  const carregada = empresa.ultimaCompetencia !== null;
  return (
    <article aria-labelledby={idTitulo} className="flex h-full flex-col gap-4 secao">
      <header className="flex flex-col gap-1">
        <h2 id={idTitulo} className="font-serif text-xl font-semibold">
          <Link
            href={`/empresas/${empresa.empresaId}`}
            className="-my-2 inline-flex min-h-11 items-center text-destaque-forte underline-offset-4 hover:underline"
          >
            {nomeExibido(empresa)}
          </Link>
        </h2>
        <p className="text-sm text-suave">
          {textoObras(empresa.obras)}
          {carregada && empresa.ultimaCompetencia && `. Contabilidade até ${rotuloMes(mesDe(empresa.ultimaCompetencia))}`}
        </p>
      </header>
      {carregada ? (
        <>
          {/* Três valores na casa dos milhões não cabem lado a lado no cartão de meia largura; o que sobra desce de linha. */}
          <dl className="flex flex-wrap gap-x-8 gap-y-3">
            <div className="flex flex-col gap-1">
              <dt className="text-sm text-suave">Caixa e equivalentes</dt>
              <dd className="text-lg font-semibold whitespace-nowrap tabular-nums">{valorOuTraco(empresa.caixaEquivalentes)}</dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-sm text-suave">Patrimônio líquido</dt>
              <dd className="text-lg font-semibold whitespace-nowrap tabular-nums">{valorOuTraco(empresa.patrimonioLiquido)}</dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-sm text-suave">Lucro líquido</dt>
              <dd className="text-lg font-semibold whitespace-nowrap tabular-nums">{valorOuTraco(empresa.lucroLiquido)}</dd>
            </div>
          </dl>
          <div className="flex flex-wrap items-center gap-3">
            <SeloIdentidade empresa={empresa} />
            {empresa.contasSemMapa > 0 && (
              <span className="text-sm text-atencao">
                {empresa.contasSemMapa === 1 ? "1 conta sem mapa" : `${empresa.contasSemMapa} contas sem mapa`}
              </span>
            )}
          </div>
        </>
      ) : (
        <p>{mensagensEmpresa.semContabilidade}</p>
      )}
    </article>
  );
}

// O perfil é conferido antes da leitura; o RLS também esconderia as empresas, mas a tela diz por quê.
export default async function PaginaEmpresas() {
  const acesso = await lerAcessoEmpresas();
  if (!acesso.ver) return <AvisoTelaEmpresa tela={titulo} mensagem={mensagensEmpresa.restrita} />;

  const [empresas, aClassificar] = await Promise.all([
    carregar(),
    acesso.editarMapa ? listarContasAClassificar().catch(() => []) : Promise.resolve([]),
  ]);

  return (
    <>
      <header className="flex flex-col gap-2">
        <h1 className="font-serif text-[28px] font-semibold">{titulo}</h1>
        <p className="max-w-3xl text-suave">
          Balanço, DRE, DFC e custo incorrido de cada empresa, montados a partir do balancete do ERP nas linhas do CPC.
          Os valores são acumulados até o último mês carregado.
        </p>
        {acesso.editarMapa && (
          <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
            <Link
              href="/empresas/mapa-contas"
              className={`w-fit font-medium text-destaque-forte underline decoration-destaque-forte/30 underline-offset-4 hover:decoration-current ${alvoToque}`}
            >
              Mapa de contas
            </Link>
            {aClassificar.length > 0 && (
              <span className="font-semibold text-atencao">
                {aClassificar.length === 1 ? "1 conta a classificar" : `${aClassificar.length} contas a classificar`}
              </span>
            )}
          </p>
        )}
      </header>
      {empresas === null && (
        <p role="alert" className="text-alerta">
          {mensagensEmpresa.indisponivel}
        </p>
      )}
      {/* Diretor e financeiro já enxergam todas as empresas: lista vazia para eles é falta de carga, não de acesso. */}
      {empresas?.length === 0 && (
        <p>{acesso.editarMapa ? mensagensEmpresa.semContabilidadeCliente : mensagensEmpresa.semEmpresas}</p>
      )}
      {empresas && empresas.length > 0 && (
        <ul aria-label="Empresas" className="grid grid-cols-1 gap-x-10 gap-y-10 xl:grid-cols-2">
          {empresas.map((empresa) => (
            <li key={empresa.empresaId}>
              <CartaoEmpresa empresa={empresa} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
