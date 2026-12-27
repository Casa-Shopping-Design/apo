import type { Metadata } from "next";
import Link from "next/link";
import { AvisoTelaEmpresa } from "@/componentes/CabecalhoEmpresa";
import { CartaoValor } from "@/componentes/CartaoValor";
import { FiltroCaixa } from "@/componentes/FiltroCaixa";
import { GraficoCaixa } from "@/componentes/GraficoCaixa";
import { QuadroConciliacaoExtrato } from "@/componentes/QuadroConciliacaoExtrato";
import { TabelaConferenciaCaixa } from "@/componentes/TabelaConferenciaCaixa";
import {
  empresasDoFiltro,
  lerFiltroCaixa,
  resumirCaixa,
  type DiaCaixa,
  type EmpresaCaixa,
  type FiltroCaixa as Filtro,
  type ResumoCaixa,
} from "@/lib/caixa";
import { listarConferenciaCaixa, listarDiasCaixa, listarEmpresasCaixa, listarResumoConciliacao } from "@/lib/consultas/caixa";
import { alvoToque } from "@/lib/alvo-toque";
import { lerAcessoEmpresas } from "@/lib/consultas/empresas";
import { formatarData, formatarPercentual, formatarReal } from "@/lib/formatar";
import { mensagensCaixa } from "@/lib/mensagens-caixa";
import { enderecoPendencias } from "@/lib/pendencias-extrato";
import { correcaoPeriodo, dataLegivel, textoCorrecaoPeriodo } from "@/lib/periodo-filtro";

export const metadata: Metadata = { title: "Caixa diário" };

const titulo = "Caixa diário";

function Cabecalho() {
  return (
    <header className="flex flex-col gap-2">
      <h1 className="font-serif text-[28px] font-semibold">{titulo}</h1>
      <p className="max-w-3xl text-suave">
        Quanto o saldo em bancos, caixa e aplicações mudou de um dia para o outro, pelo extrato lançado no ERP.
      </p>
    </header>
  );
}

function Cartoes({ resumo }: { resumo: ResumoCaixa }) {
  const { maiorAlta, maiorQueda } = resumo;
  return (
    <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-4">
      <CartaoValor
        rotulo={`Saldo em ${formatarData(resumo.fim)}`}
        valor={resumo.saldoFinal === null ? "sem dado" : formatarReal(resumo.saldoFinal)}
      />
      <CartaoValor
        rotulo="Variação no período"
        valor={formatarReal(resumo.acumulado)}
        nota={`${formatarData(resumo.inicio)} a ${formatarData(resumo.fim)}`}
      />
      <CartaoValor
        rotulo="Maior alta num dia"
        valor={maiorAlta ? formatarReal(maiorAlta.variacao) : "nenhuma"}
        nota={maiorAlta ? formatarData(maiorAlta.dia) : undefined}
      />
      <CartaoValor
        rotulo="Maior queda num dia"
        valor={maiorQueda ? formatarReal(maiorQueda.variacao) : "nenhuma"}
        nota={maiorQueda ? formatarData(maiorQueda.dia) : undefined}
      />
    </div>
  );
}

function Composicao({ resumo }: { resumo: ResumoCaixa }) {
  const linhas: [string, number][] = [
    ["Entradas", resumo.entradas],
    ["Saídas", -resumo.saidas],
    ...(resumo.transferencias !== 0 ? ([["Transferências com outras empresas", resumo.transferencias]] as [string, number][]) : []),
    ...(resumo.ajustes !== 0 ? ([["Saldo inicial de conta cadastrada no ERP", resumo.ajustes]] as [string, number][]) : []),
  ];
  return (
    <section aria-labelledby="titulo-composicao" className="flex flex-col gap-3 secao">
      <h2 id="titulo-composicao" className="font-serif text-xl font-semibold">De onde veio a variação</h2>
      <table className="w-full max-w-xl border-collapse text-sm tabular-nums">
        <caption className="sr-only">Entradas, saídas e variação do período</caption>
        <tbody>
          {linhas.map(([rotulo, valor]) => (
            <tr key={rotulo} className="border-b border-borda">
              <th scope="row" className="py-2.5 pr-3 text-left font-normal">{rotulo}</th>
              <td className="py-2.5 text-right whitespace-nowrap">{formatarReal(valor)}</td>
            </tr>
          ))}
          <tr className="font-semibold">
            <th scope="row" className="py-2.5 pr-3 text-left">Variação no período</th>
            <td className="py-2.5 text-right whitespace-nowrap">{formatarReal(resumo.acumulado)}</td>
          </tr>
        </tbody>
      </table>
      <p className="text-sm text-suave">Transferência entre contas da mesma empresa não conta como entrada nem como saída.</p>
    </section>
  );
}

// De onde o saldo parte e o que falta nele. Uma empresa tem uma data só; na soma as datas podem variar.
function NotaSaldo({ empresas }: { empresas: EmpresaCaixa[] }) {
  const comSaldo = empresas.filter((empresa) => empresa.saldoEm !== null);
  if (comSaldo.length === 0) return <p className="text-sm text-atencao">{mensagensCaixa.semSaldo}</p>;
  const datas = [...new Set(comSaldo.map((empresa) => empresa.saldoEm as string))].sort();
  const confere = comSaldo.every((empresa) => empresa.saldoConfere);
  return (
    <>
      <p className="text-sm text-suave">
        {datas.length === 1
          ? `O saldo parte do balancete de ${formatarData(datas[0])} e anda com os movimentos do extrato.`
          : "O saldo de cada empresa parte do último balancete que confere com o extrato e anda com os movimentos."}
      </p>
      {!confere && (
        <p className="text-sm text-atencao">
          Em pelo menos uma empresa nenhum mês do extrato confere com a contabilidade. Leia o saldo como aproximado.
        </p>
      )}
      {comSaldo.length < empresas.length && <p className="text-sm text-atencao">{mensagensCaixa.saldoParcial}</p>}
    </>
  );
}

function Periodo({ dias, filtro, empresas }: { dias: DiaCaixa[]; filtro: Filtro; empresas: EmpresaCaixa[] }) {
  const resumo = resumirCaixa(dias);
  if (!resumo) return <p>{mensagensCaixa.periodoVazio}</p>;
  return (
    <>
      <Cartoes resumo={resumo} />
      <section aria-labelledby="titulo-dia-a-dia" className="flex flex-col gap-4 secao">
        <div className="flex flex-col gap-1">
          <h2 id="titulo-dia-a-dia" className="font-serif text-xl font-semibold">Dia a dia</h2>
          <p className="text-sm text-suave">
            {formatarData(resumo.inicio)} a {formatarData(resumo.fim)}. O extrato carregado vai até {formatarData(filtro.ultimoDia)}
            {resumo.conciliado === null ? "." : `; ${formatarPercentual(resumo.conciliado)} dos lançamentos do período estão conciliados no ERP.`}
          </p>
          <NotaSaldo empresas={empresas} />
        </div>
        <GraficoCaixa dias={dias} comSaldo={resumo.saldoFinal !== null} />
      </section>
      <Composicao resumo={resumo} />
    </>
  );
}

// Cada leitura falha sozinha: sem a conferência o caixa continua na tela, e o contrário.
export default async function PaginaCaixa({ searchParams }: PageProps<"/caixa">) {
  const acesso = await lerAcessoEmpresas();
  if (!acesso.ver) return <AvisoTelaEmpresa tela={titulo} mensagem={mensagensCaixa.restrita} />;

  const empresas = await listarEmpresasCaixa().catch(() => null);
  if (empresas === null) return <AvisoTelaEmpresa tela={titulo} mensagem={mensagensCaixa.indisponivel} erro />;
  if (empresas.length === 0) return <AvisoTelaEmpresa tela={titulo} mensagem={mensagensCaixa.semExtrato} />;

  const busca = await searchParams;
  const filtro = lerFiltroCaixa(busca, empresas);
  const correcao = correcaoPeriodo(busca, dataLegivel, filtro.ultimoDia);
  const [dias, meses, conciliacao] = await Promise.all([
    listarDiasCaixa(filtro).catch(() => null),
    listarConferenciaCaixa(filtro.empresaId).catch(() => null),
    listarResumoConciliacao().catch(() => null),
  ]);
  const conciliacaoDoFiltro = conciliacao?.filter((empresa) => !filtro.empresaId || empresa.empresaId === filtro.empresaId);

  return (
    <>
      <Cabecalho />
      {/* A chave refaz os campos quando um atalho muda a URL; sem ela o formulário guardaria o valor antigo. */}
      <FiltroCaixa key={`${filtro.empresaId}|${filtro.de}|${filtro.ate}`} filtro={filtro} empresas={empresas} />
      {correcao && (
        <p role="status" className="text-sm text-atencao">
          {textoCorrecaoPeriodo(correcao, formatarData(filtro.de), formatarData(filtro.ate))}
        </p>
      )}
      {filtro.periodoAjustado && <p className="text-sm text-atencao">{mensagensCaixa.periodoAjustado}</p>}
      {dias === null ? (
        <p role="alert" className="text-alerta">{mensagensCaixa.indisponivel}</p>
      ) : (
        <Periodo dias={dias} filtro={filtro} empresas={empresasDoFiltro(empresas, filtro.empresaId)} />
      )}
      <section aria-labelledby="titulo-conferencia-caixa" className="flex flex-col gap-3 secao">
        <div className="flex flex-col gap-1">
          <h2 id="titulo-conferencia-caixa" className="font-serif text-xl font-semibold">Confere com a contabilidade?</h2>
          <p className="text-sm text-suave">
            Variação de cada mês no extrato contra a das contas de disponível no balancete, nos últimos 12 meses.
          </p>
        </div>
        {meses === null && <p role="alert" className="text-alerta">{mensagensCaixa.conferenciaIndisponivel}</p>}
        {meses?.length === 0 && <p>{mensagensCaixa.semConferencia}</p>}
        {meses && meses.length > 0 && <TabelaConferenciaCaixa meses={meses} />}
      </section>
      <section aria-labelledby="titulo-conciliacao-erp" className="flex flex-col gap-3 secao">
        <div className="flex flex-col gap-1">
          <h2 id="titulo-conciliacao-erp" className="font-serif text-xl font-semibold">Conciliado no ERP?</h2>
          <p className="text-sm text-suave">
            Movimentos do extrato que o financeiro ainda não conciliou no ERP, por idade. Clique no número para ver a lista.
          </p>
        </div>
        {conciliacaoDoFiltro === undefined && <p role="alert" className="text-alerta">{mensagensCaixa.conciliacaoIndisponivel}</p>}
        {conciliacaoDoFiltro && conciliacaoDoFiltro.length === 0 && <p>{mensagensCaixa.conciliacaoSemExtrato}</p>}
        {conciliacaoDoFiltro && conciliacaoDoFiltro.length > 0 && (
          <>
            <QuadroConciliacaoExtrato empresas={conciliacaoDoFiltro} />
            <Link
              href={enderecoPendencias({ empresaId: filtro.empresaId })}
              className={`w-fit text-sm text-destaque-forte underline decoration-destaque-forte/30 underline-offset-4 hover:decoration-current ${alvoToque}`}
            >
              Ver todos os movimentos sem conciliação
            </Link>
          </>
        )}
      </section>
    </>
  );
}
