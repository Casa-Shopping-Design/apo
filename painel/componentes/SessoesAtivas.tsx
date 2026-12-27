"use client";

import { encerrarSessoes, type EstadoSessoes } from "@/app/(painel)/auditoria/acoes";
import { BotaoComConfirmacao } from "@/componentes/BotaoComConfirmacao";
import { useEnvioSemPerda } from "@/lib/envio-sem-perda";
import { formatarInstante } from "@/lib/monitor";
import { mensagens } from "@/lib/mensagens";
import type { SessaoAtiva } from "@/lib/trilha-auditoria";
import { rotuloPerfil } from "@/lib/usuarios-cliente";

const estadoInicial: EstadoSessoes = { erro: null, aviso: null };

const celula = "px-3 py-2.5 align-middle";
const cabecalho = `${celula} border-b border-borda text-left font-medium`;

type PropriedadesEncerrar = {
  sessao: SessaoAtiva;
  clienteId: string | null;
  acao: (formulario: FormData) => void;
  enviando: boolean;
};

// Encerrar derruba a pessoa de todos os aparelhos, então pede o mesmo segundo clique de Bloquear.
function EncerrarSessoes({ sessao, clienteId, acao, enviando }: PropriedadesEncerrar) {
  return (
    <BotaoComConfirmacao
      acao={acao}
      enviando={enviando}
      rotulo="Encerrar sessões"
      rotuloAcessivel={`Encerrar sessões de ${sessao.email}`}
      pergunta="A pessoa sai de todos os aparelhos e precisa entrar de novo. Confirma?"
      rotuloConfirmar="Confirmar encerramento"
      rotuloConfirmarAcessivel={`Confirmar encerramento das sessões de ${sessao.email}`}
    >
      <input type="hidden" name="usuario" value={sessao.usuarioId} />
      {clienteId && <input type="hidden" name="cliente" value={clienteId} />}
    </BotaoComConfirmacao>
  );
}

// Uma linha por pessoa com sessão aberta. O botão apaga todas as sessões dela; o banco confere de novo quem
// está pedindo. clienteId só vem para o administrador da plataforma, que escolheu o cliente no filtro.
// Cartões até 1280 px e tabela dali em diante, como na tela de usuários.
export function SessoesAtivas({ sessoes, clienteId }: { sessoes: SessaoAtiva[]; clienteId: string | null }) {
  const { estado, acao, enviando } = useEnvioSemPerda(encerrarSessoes, estadoInicial);

  return (
    <div className="flex flex-col gap-3">
      {estado.erro && (
        <p role="alert" className="rounded-lg border border-alerta px-3.5 py-2.5 text-sm text-alerta">
          {estado.erro}
        </p>
      )}
      {!estado.erro && estado.aviso && (
        <p role="status" className="rounded-lg border border-entrada px-3.5 py-2.5 text-sm text-entrada">
          {estado.aviso}
        </p>
      )}
      {sessoes.length === 0 ? (
        <p>{mensagens.auditoria.semSessoes}</p>
      ) : (
        <>
          <ul aria-label="Pessoas com sessão aberta no painel" className="flex flex-col divide-y divide-borda text-[15px] xl:hidden">
            {sessoes.map((sessao) => (
              <li
                key={sessao.usuarioId}
                className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:grid sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-x-6"
              >
                <div className="flex flex-col gap-1">
                  <p className="font-medium break-all">{sessao.email}</p>
                  <p className="text-sm text-suave">
                    {rotuloPerfil(sessao.perfil)}, {sessao.sessoes === 1 ? "1 sessão aberta" : `${sessao.sessoes} sessões abertas`}
                  </p>
                </div>
                <dl className="grid grid-cols-2 gap-3 text-sm sm:col-start-1 sm:max-w-sm">
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-suave">Última atividade</dt>
                    <dd>{sessao.ultimaAtividade ? formatarInstante(sessao.ultimaAtividade) : "Sem registro"}</dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-suave">Aberta desde</dt>
                    <dd>{sessao.maisAntiga ? formatarInstante(sessao.maisAntiga) : "Sem registro"}</dd>
                  </div>
                </dl>
                <div className="sm:col-start-2 sm:row-span-2 sm:row-start-1">
                  <EncerrarSessoes sessao={sessao} clienteId={clienteId} acao={acao} enviando={enviando} />
                </div>
              </li>
            ))}
          </ul>
          {/* relative: o texto sr-only do cabeçalho é absoluto e, sem ele, escapa da moldura e alarga a página. */}
          <div className="relative hidden overflow-x-auto quadro xl:block">
            <table className="w-full min-w-[720px] border-collapse text-sm">
              <caption className="sr-only">Pessoas com sessão aberta no painel.</caption>
              <thead>
                <tr className="text-suave">
                  <th scope="col" className={cabecalho}>
                    Pessoa
                  </th>
                  <th scope="col" className={cabecalho}>
                    Perfil
                  </th>
                  <th scope="col" className={`${cabecalho} text-right`}>
                    Sessões
                  </th>
                  <th scope="col" className={cabecalho}>
                    Última atividade
                  </th>
                  <th scope="col" className={cabecalho}>
                    Aberta desde
                  </th>
                  <th scope="col" className={cabecalho}>
                    <span className="sr-only">Ação</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sessoes.map((sessao) => (
                  <tr key={sessao.usuarioId} className="border-b border-borda last:border-b-0">
                    <td className={`${celula} max-w-64 break-words`}>{sessao.email}</td>
                    <td className={celula}>{rotuloPerfil(sessao.perfil)}</td>
                    <td className={`${celula} text-right tabular-nums`}>{sessao.sessoes}</td>
                    <td className={`${celula} whitespace-nowrap`}>
                      {sessao.ultimaAtividade ? formatarInstante(sessao.ultimaAtividade) : ""}
                    </td>
                    <td className={`${celula} whitespace-nowrap`}>{sessao.maisAntiga ? formatarInstante(sessao.maisAntiga) : ""}</td>
                    <td className={celula}>
                      <EncerrarSessoes sessao={sessao} clienteId={clienteId} acao={acao} enviando={enviando} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
