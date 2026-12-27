import Link from "next/link";
import { formatarInstante } from "@/lib/monitor";
import { mensagens } from "@/lib/mensagens";
import {
  descreverDetalhes,
  enderecoAuditoria,
  nomePessoa,
  rotuloEvento,
  type FiltroAuditoria,
  type PaginaAuditoria,
  type Pessoa,
} from "@/lib/trilha-auditoria";

const celula = "px-3 py-2 align-top";
const cabecalho = `${celula} border-b border-borda text-left font-medium`;
// Link de página com 44 px de altura, para o toque no celular.
const classeLink =
  "inline-flex min-h-11 items-center text-destaque-forte underline decoration-destaque-forte/30 underline-offset-4 hover:decoration-current";

// Lista da trilha e a navegação por chave, como no monitor: "Mais antigos" leva a chave da última linha.
// No celular cada registro vira um bloco empilhado; a tabela de sete colunas fica para md em diante.
export function TabelaAuditoria({
  pagina,
  filtro,
  operador,
  pessoas,
  nomesCliente,
}: {
  pagina: PaginaAuditoria;
  filtro: FiltroAuditoria;
  operador: boolean;
  pessoas: Map<string, Pessoa>;
  nomesCliente: Map<string, string>;
}) {
  if (pagina.linhas.length === 0 && !filtro.antesEm) return <p>{mensagens.auditoria.semLinhas}</p>;

  return (
    <div className="flex flex-col gap-3">
      <ul aria-label="Registros da auditoria, do mais recente para o mais antigo" className="flex flex-col divide-y divide-borda md:hidden">
        {pagina.linhas.map((linha) => {
          const detalhe = descreverDetalhes(linha);
          return (
            <li key={`${linha.origem}-${linha.id}`} className="flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0">
              <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <span className="font-medium">{rotuloEvento(linha.evento)}</span>
                <span className="text-sm whitespace-nowrap text-suave">{formatarInstante(linha.registradoEm)}</span>
              </p>
              <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-sm">
                {operador && (
                  <>
                    <dt className="text-suave">Cliente</dt>
                    <dd>{linha.tenantId ? (nomesCliente.get(linha.tenantId) ?? "cliente") : "sem cliente"}</dd>
                  </>
                )}
                <dt className="text-suave">Quem</dt>
                <dd className="break-all">{nomePessoa(pessoas, linha.atorId, linha.atorPapel)}</dd>
                {linha.alvoId && (
                  <>
                    <dt className="text-suave">Sobre quem</dt>
                    <dd className="break-all">{nomePessoa(pessoas, linha.alvoId)}</dd>
                  </>
                )}
                {detalhe && (
                  <>
                    <dt className="text-suave">Detalhe</dt>
                    <dd className="break-words">{detalhe}</dd>
                  </>
                )}
                {linha.ip && (
                  <>
                    <dt className="text-suave">IP</dt>
                    <dd className="font-mono text-xs leading-5 break-all">{linha.ip}</dd>
                  </>
                )}
              </dl>
            </li>
          );
        })}
      </ul>
      {/* relative: a legenda sr-only é absoluta e, sem ele, escapa da moldura e alarga a página. */}
      <div className="relative hidden overflow-x-auto quadro md:block">
        <table className="w-full min-w-[880px] border-collapse text-sm">
          <caption className="sr-only">Registros da auditoria, do mais recente para o mais antigo.</caption>
          <thead>
            <tr className="text-suave">
              <th scope="col" className={cabecalho}>
                Quando
              </th>
              {operador && (
                <th scope="col" className={cabecalho}>
                  Cliente
                </th>
              )}
              <th scope="col" className={cabecalho}>
                Evento
              </th>
              <th scope="col" className={cabecalho}>
                Quem
              </th>
              <th scope="col" className={cabecalho}>
                Sobre quem
              </th>
              <th scope="col" className={cabecalho}>
                Detalhe
              </th>
              <th scope="col" className={cabecalho}>
                IP
              </th>
            </tr>
          </thead>
          <tbody>
            {pagina.linhas.map((linha) => (
              <tr key={`${linha.origem}-${linha.id}`} className="border-b border-borda last:border-b-0">
                <td className={`${celula} whitespace-nowrap`}>{formatarInstante(linha.registradoEm)}</td>
                {operador && (
                  <td className={celula}>{linha.tenantId ? (nomesCliente.get(linha.tenantId) ?? "cliente") : "sem cliente"}</td>
                )}
                <td className={celula}>{rotuloEvento(linha.evento)}</td>
                <td className={`${celula} max-w-52 break-words`}>{nomePessoa(pessoas, linha.atorId, linha.atorPapel)}</td>
                <td className={`${celula} max-w-52 break-words`}>{linha.alvoId ? nomePessoa(pessoas, linha.alvoId) : ""}</td>
                <td className={`${celula} max-w-[22rem] break-words`}>{descreverDetalhes(linha)}</td>
                <td className={`${celula} font-mono text-xs`}>
                  {/* Largura fixa: IPv4 cabe numa linha e IPv6 quebra em três, sem alargar a tabela. */}
                  <span className="block w-32 break-all">{linha.ip ?? ""}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <nav aria-label="Páginas da auditoria" className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-suave">
        <span>
          {pagina.linhas.length === 1 ? "1 registro nesta página." : `${pagina.linhas.length} registros nesta página.`}
          {!pagina.proxima && " Fim dos registros deste filtro."}
        </span>
        {filtro.antesEm && (
          <Link href={enderecoAuditoria(filtro, { antesEm: null, antesOrigem: null, antesId: null })} className={classeLink}>
            Primeira página
          </Link>
        )}
        {pagina.proxima && (
          <Link href={enderecoAuditoria(filtro, pagina.proxima)} className={classeLink}>
            Mais antigos
          </Link>
        )}
      </nav>
    </div>
  );
}
