import type { Metadata } from "next";
import Link from "next/link";
import { AvisoTelaEmpresa } from "@/componentes/CabecalhoEmpresa";
import { alvoToque } from "@/lib/alvo-toque";
import { listarPendencias, listarResumoConciliacao } from "@/lib/consultas/caixa";
import { lerAcessoEmpresas } from "@/lib/consultas/empresas";
import { formatarData, formatarInteiro, formatarReal } from "@/lib/formatar";
import { mensagensCaixa } from "@/lib/mensagens-caixa";
import {
  enderecoPendencias,
  faixasIdade,
  lerFiltroPendencias,
  rotuloFaixa,
  textoTitulo,
  totalDePaginas,
  type FiltroPendencias,
  type PendenciaExtrato,
  type ResumoConciliacaoEmpresa,
} from "@/lib/pendencias-extrato";

export const metadata: Metadata = { title: "Movimentos sem conciliação" };

const titulo = "Movimentos sem conciliação";
const classeCampo =
  "min-h-11 rounded-lg border border-borda bg-superficie px-3 text-[15px] text-texto focus-visible:border-destaque-forte";
const celula = "px-3 py-2.5 whitespace-nowrap";

function Filtro({ filtro, empresas }: { filtro: FiltroPendencias; empresas: ResumoConciliacaoEmpresa[] }) {
  return (
    <form method="get" className="flex flex-wrap items-end gap-4 secao print:hidden">
      <div className="flex min-w-0 flex-col gap-1.5">
        <label htmlFor="pendencias-empresa" className="text-sm font-medium">Empresa</label>
        <select id="pendencias-empresa" name="empresa" defaultValue={filtro.empresaId ?? ""} className={`${classeCampo} max-w-full`}>
          <option value="">Todas as empresas</option>
          {empresas.map((empresa) => (
            <option key={empresa.empresaId} value={empresa.empresaId}>{empresa.empresa}</option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="pendencias-faixa" className="text-sm font-medium">Há quanto tempo</label>
        <select id="pendencias-faixa" name="faixa" defaultValue={filtro.faixa ?? ""} className={classeCampo}>
          <option value="">Qualquer idade</option>
          {faixasIdade.map((faixa) => (
            <option key={faixa} value={faixa}>{rotuloFaixa[faixa]}</option>
          ))}
        </select>
      </div>
      <button type="submit" className="min-h-11 cursor-pointer rounded-lg bg-menu px-5 text-base font-semibold text-menu-texto">
        Aplicar
      </button>
    </form>
  );
}

function Tabela({ linhas, comEmpresa }: { linhas: PendenciaExtrato[]; comEmpresa: boolean }) {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Movimentos sem conciliação">
      <table className="w-full border-collapse text-sm tabular-nums">
        <caption className="sr-only">Movimentos do extrato do ERP sem data de conciliação, do mais antigo para o mais novo</caption>
        <thead>
          <tr className="border-b border-borda text-suave">
            <th scope="col" className={`${celula} text-left font-medium`}>Dia</th>
            {comEmpresa && <th scope="col" className={`${celula} text-left font-medium`}>Empresa</th>}
            <th scope="col" className={`${celula} text-left font-medium`}>Operação</th>
            <th scope="col" className={`${celula} text-left font-medium`}>Título</th>
            <th scope="col" className={`${celula} text-right font-medium`}>Movimento no ERP</th>
            <th scope="col" className={`${celula} text-right font-medium`}>Valor</th>
            <th scope="col" className={`${celula} text-right font-medium`}>Dias sem conciliar</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((linha) => (
            <tr key={linha.idOrigem} className="border-b border-borda last:border-0">
              <th scope="row" className={`${celula} text-left font-normal`}>{formatarData(linha.dia)}</th>
              {comEmpresa && <td className={celula}>{linha.empresa}</td>}
              <td className={celula}>{linha.operacao ?? "sem nome"}</td>
              <td className={celula}>{textoTitulo(linha)}</td>
              <td className={`${celula} text-right`}>{linha.idOrigem}</td>
              <td className={`${celula} text-right`}>{formatarReal(linha.efeito)}</td>
              <td className={`${celula} text-right`}>{formatarInteiro(linha.idadeDias)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Paginas({ filtro, total }: { filtro: FiltroPendencias; total: number }) {
  const ultima = totalDePaginas(total);
  if (ultima === 1) return null;
  const classe = "flex min-h-11 items-center rounded-lg border border-borda bg-superficie px-3 text-[15px] hover:border-suave";
  return (
    <nav aria-label="Páginas da lista" className="flex flex-wrap items-center gap-3 print:hidden">
      {filtro.pagina > 1 && (
        <Link href={enderecoPendencias({ ...filtro, pagina: filtro.pagina - 1 })} className={classe}>Página anterior</Link>
      )}
      <p className="text-sm text-suave">Página {filtro.pagina} de {ultima}</p>
      {filtro.pagina < ultima && (
        <Link href={enderecoPendencias({ ...filtro, pagina: filtro.pagina + 1 })} className={classe}>Próxima página</Link>
      )}
    </nav>
  );
}

export default async function PaginaPendencias({ searchParams }: PageProps<"/caixa/sem-conciliacao">) {
  const acesso = await lerAcessoEmpresas();
  if (!acesso.ver) return <AvisoTelaEmpresa tela={titulo} mensagem={mensagensCaixa.restrita} />;

  const empresas = await listarResumoConciliacao().catch(() => null);
  if (empresas === null) return <AvisoTelaEmpresa tela={titulo} mensagem={mensagensCaixa.pendenciasIndisponiveis} erro />;
  if (empresas.length === 0) return <AvisoTelaEmpresa tela={titulo} mensagem={mensagensCaixa.semExtrato} />;

  const filtro = lerFiltroPendencias(await searchParams, empresas);
  const resultado = await listarPendencias(filtro).catch(() => null);

  return (
    <>
      <header className="flex flex-col gap-2">
        <Link href="/caixa" className={`w-fit text-sm text-suave underline decoration-borda underline-offset-4 hover:text-texto hover:decoration-current print:hidden ${alvoToque}`}>
          Voltar para o caixa diário
        </Link>
        <h1 className="font-serif text-[28px] font-semibold">{titulo}</h1>
        <p className="max-w-3xl text-suave">
          Lançamentos do extrato do ERP que ainda não têm data de conciliação. Procure cada um no ERP pelo número do
          movimento ou pelo título.
        </p>
        <p className="max-w-3xl text-sm text-suave">{mensagensCaixa.avisoContas}</p>
      </header>
      <Filtro key={`${filtro.empresaId}|${filtro.faixa}`} filtro={filtro} empresas={empresas} />
      {resultado === null && <p role="alert" className="text-alerta">{mensagensCaixa.pendenciasIndisponiveis}</p>}
      {resultado && resultado.total === 0 && <p>{mensagensCaixa.semPendencias}</p>}
      {resultado && resultado.total > 0 && resultado.linhas.length === 0 && (
        <p>
          {mensagensCaixa.paginaVazia}{" "}
          <Link href={enderecoPendencias({ ...filtro, pagina: 1 })} className="underline underline-offset-4">Primeira página</Link>
        </p>
      )}
      {resultado && resultado.linhas.length > 0 && (
        <section aria-labelledby="titulo-lista" className="flex flex-col gap-4 secao">
          <h2 id="titulo-lista" className="font-serif text-xl font-semibold">
            {resultado.total === 1 ? "1 movimento" : `${formatarInteiro(resultado.total)} movimentos`}
          </h2>
          <Tabela linhas={resultado.linhas} comEmpresa={!filtro.empresaId} />
          <Paginas filtro={filtro} total={resultado.total} />
        </section>
      )}
    </>
  );
}
