import type { Metadata } from "next";
import Link from "next/link";
import { AvisoTelaEmpresa } from "@/componentes/CabecalhoEmpresa";
import { ContasAClassificar } from "@/componentes/ContasAClassificar";
import { FormularioMapaContas, type ContaFormulario } from "@/componentes/FormularioMapaContas";
import { alvoToque } from "@/lib/alvo-toque";
import { lerAcessoEmpresas, listarEmpresas } from "@/lib/consultas/empresas";
import { listarContasAClassificar, listarLinhasConta, listarMapaContas } from "@/lib/consultas/mapa-contas";
import { nomeExibido } from "@/lib/empresa";
import {
  contasPorPagina,
  enderecoMapa,
  grupoContaDe,
  gruposConta,
  lerFiltroMapa,
  opcoesPorGrupo,
  type FiltroMapa,
} from "@/lib/mapa-contas";
import { mensagensMapa } from "@/lib/mensagens-empresa";

export const metadata: Metadata = { title: "Mapa de contas" };

const tela = "Mapa de contas";

const classeCampo =
  "min-h-11 rounded-lg border border-borda bg-superficie px-3 text-[15px] text-texto focus-visible:border-destaque-forte";

// Quatro leituras em paralelo: a página do plano de contas, o catálogo de linhas do tipo conta, as contas a
// classificar e os nomes das empresas. A lista de contas a classificar falha sozinha, sem derrubar o mapa.
async function carregar(filtro: FiltroMapa) {
  try {
    const [pagina, catalogo, aClassificar, empresas] = await Promise.all([
      listarMapaContas(filtro),
      listarLinhasConta(),
      listarContasAClassificar().catch(() => []),
      listarEmpresas().catch(() => []),
    ]);
    return { pagina, catalogo, aClassificar, empresas };
  } catch {
    return null;
  }
}

// Formulário GET: o filtro fica na URL e a página refaz a consulta no servidor.
function FiltroContas({ filtro }: { filtro: FiltroMapa }) {
  return (
    <form method="get" className="flex flex-wrap items-end gap-4 secao">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="filtro-grupo" className="text-sm font-medium">
          Grupo
        </label>
        <select id="filtro-grupo" name="grupo" defaultValue={filtro.grupo ?? ""} className={classeCampo}>
          <option value="">Todos</option>
          {gruposConta.map((grupo) => (
            <option key={grupo.id} value={grupo.id}>
              {grupo.rotulo}
            </option>
          ))}
        </select>
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-borda px-3">
        <input type="checkbox" name="sem_mapa" value="1" defaultChecked={filtro.semMapa} className="size-4 accent-menu" />
        Só contas sem mapa
      </label>
      <button type="submit" className="min-h-11 cursor-pointer rounded-lg bg-menu px-5 text-base font-semibold text-menu-texto">
        Filtrar
      </button>
    </form>
  );
}

function Paginacao({ filtro, total }: { filtro: FiltroMapa; total: number }) {
  const paginas = Math.max(1, Math.ceil(total / contasPorPagina));
  if (paginas === 1) return null;
  return (
    <nav aria-label="Páginas do plano de contas" className="flex flex-wrap items-center gap-4 text-sm">
      {filtro.pagina > 1 && (
        <Link href={enderecoMapa(filtro, { pagina: filtro.pagina - 1 })} className="text-destaque-forte underline decoration-destaque-forte/30 underline-offset-4 hover:decoration-current">
          Página anterior
        </Link>
      )}
      <span className="text-suave">
        Página {filtro.pagina} de {paginas}
      </span>
      {filtro.pagina < paginas && (
        <Link href={enderecoMapa(filtro, { pagina: filtro.pagina + 1 })} className="text-destaque-forte underline decoration-destaque-forte/30 underline-offset-4 hover:decoration-current">
          Próxima página
        </Link>
      )}
    </nav>
  );
}

// Só diretor e financeiro; os outros perfis recebem o aviso antes de qualquer leitura. A Server Action e a
// função do banco conferem de novo, com o segundo fator.
export default async function PaginaMapaContas({ searchParams }: PageProps<"/empresas/mapa-contas">) {
  const acesso = await lerAcessoEmpresas();
  if (!acesso.editarMapa) return <AvisoTelaEmpresa tela={tela} mensagem={mensagensMapa.restrita} />;

  const filtro = lerFiltroMapa(await searchParams);
  const dados = await carregar(filtro);

  const opcoes = dados ? Object.fromEntries(opcoesPorGrupo(dados.catalogo)) : {};
  const rotulosLinha = dados ? Object.fromEntries(dados.catalogo.map((item) => [item.linha, item.rotulo])) : {};
  const contas: ContaFormulario[] =
    dados?.pagina.contas.map((conta) => ({
      conta: conta.conta,
      nome: conta.nome,
      analitica: conta.analitica,
      grupoConta: grupoContaDe(conta.conta),
      linha: conta.linha,
      linhaEfetiva: conta.linhaEfetiva,
    })) ?? [];

  return (
    <>
      <header className="flex flex-col gap-2">
        <Link href="/empresas" className={`w-fit text-sm text-suave underline decoration-borda underline-offset-4 hover:text-texto hover:decoration-current ${alvoToque}`}>
          Voltar para as empresas
        </Link>
        <h1 className="font-serif text-[28px] font-semibold">{tela}</h1>
        <p className="max-w-3xl text-suave">
          Em que linha do balanço, da DRE ou do custo incorrido cada conta contábil entra; a DFC usa as linhas do
          balanço. O mapa vale para todas as empresas da construtora. Conta analítica com linha própria vence; sem ela, vale a linha da conta sintética
          mais próxima. Cada gravação cria uma versão nova e a anterior fica guardada.
        </p>
      </header>
      {dados && (
        <ContasAClassificar
          contas={dados.aClassificar}
          nomesEmpresa={Object.fromEntries(dados.empresas.map((empresa) => [empresa.empresaId, nomeExibido(empresa)]))}
          rotulosLinha={rotulosLinha}
        />
      )}
      <FiltroContas filtro={filtro} />
      {dados === null && (
        <p role="alert" className="text-alerta">
          {mensagensMapa.indisponivel}
        </p>
      )}
      {dados && contas.length === 0 && <p>{mensagensMapa.semContas}</p>}
      {dados && contas.length > 0 && (
        <>
          <p className="text-sm text-suave">
            {dados.pagina.total === 1 ? "1 conta" : `${dados.pagina.total} contas`} neste filtro. As opções de cada conta
            são as linhas do mesmo grupo contábil.
          </p>
          <FormularioMapaContas
            key={enderecoMapa(filtro)}
            contas={contas}
            opcoesPorGrupo={opcoes}
            rotulosLinha={rotulosLinha}
          />
          <Paginacao filtro={filtro} total={dados.pagina.total} />
        </>
      )}
    </>
  );
}
