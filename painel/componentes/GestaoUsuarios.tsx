"use client";

import { useActionState, useState } from "react";
import { alterarPerfil, alterarSituacao, cancelarConvite, convidarUsuario, liberarObra } from "@/app/(painel)/usuarios/acoes";
import { mensagens } from "@/lib/mensagens";
import { formatarInstante } from "@/lib/monitor";
import {
  eConvite,
  perfilVeTodasObras,
  perfisCliente,
  rotuloPerfil,
  rotuloSituacao,
  type EstadoUsuarios,
  type UsuarioCliente,
} from "@/lib/usuarios-cliente";

type ObraCliente = { id: string; nome: string };

const estadoInicial: EstadoUsuarios = { erro: null, aviso: null };

const classeCampo =
  "min-h-11 rounded-lg border border-borda bg-superficie px-3.5 text-[15px] text-texto focus-visible:border-destaque-forte";
const classeBotao =
  "min-h-11 cursor-pointer rounded-lg border border-borda px-4 text-sm font-semibold hover:border-texto disabled:cursor-not-allowed disabled:opacity-60";
const celula = "px-3 py-2.5 align-top";
const cabecalho = `${celula} border-b border-borda text-left font-medium`;

function Retorno({ estado }: { estado: EstadoUsuarios }) {
  if (estado.erro) {
    return (
      <p role="alert" className="rounded-lg border border-alerta px-3.5 py-2.5 text-sm text-alerta">
        {estado.erro}
      </p>
    );
  }
  if (estado.aviso) {
    return (
      <p role="status" className="rounded-lg border border-entrada px-3.5 py-2.5 text-sm text-entrada">
        {estado.aviso}
      </p>
    );
  }
  return null;
}

export function ConviteUsuario({ obras }: { obras: ObraCliente[] }) {
  const [estado, acao, enviando] = useActionState(convidarUsuario, estadoInicial);
  const [perfil, setPerfil] = useState<string>("gerente_obra");

  return (
    <form action={acao} className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="convite-email" className="text-sm font-medium">
            E-mail
          </label>
          <input id="convite-email" name="email" type="email" autoComplete="off" required maxLength={254} className={classeCampo} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="convite-perfil" className="text-sm font-medium">
            Perfil
          </label>
          <select id="convite-perfil" name="perfil" value={perfil} onChange={(evento) => setPerfil(evento.target.value)} className={classeCampo}>
            {perfisCliente.map((opcao) => (
              <option key={opcao} value={opcao}>
                {rotuloPerfil(opcao)}
              </option>
            ))}
          </select>
        </div>
      </div>
      {perfilVeTodasObras(perfil) ? (
        <p className="text-sm text-suave">Diretor e financeiro veem todas as obras da construtora.</p>
      ) : (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium">Obras liberadas</legend>
          {obras.length === 0 && <p className="text-sm text-suave">Nenhuma obra carregada ainda.</p>}
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {obras.map((obra) => (
              <label key={obra.id} className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" name="obras" value={obra.id} className="size-4" />
                {obra.nome}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <Retorno estado={estado} />
      <button
        type="submit"
        disabled={enviando}
        className="min-h-12 w-fit cursor-pointer rounded-lg bg-menu px-6 text-base font-semibold text-menu-texto disabled:cursor-wait disabled:opacity-70"
      >
        {enviando ? "Enviando..." : "Enviar convite"}
      </button>
    </form>
  );
}

// As ações da tabela dividem um retorno só, para a mensagem da última mudança aparecer num lugar.
async function despacharMudanca(estado: EstadoUsuarios, formulario: FormData): Promise<EstadoUsuarios> {
  const operacao = formulario.get("operacao");
  if (operacao === "perfil") return alterarPerfil(estado, formulario);
  if (operacao === "obra") return liberarObra(estado, formulario);
  if (operacao === "situacao") return alterarSituacao(estado, formulario);
  if (operacao === "cancelar") return cancelarConvite(estado, formulario);
  return { erro: mensagens.usuarios.indisponivel, aviso: null };
}

type AcaoFormulario = (formulario: FormData) => void;

// Bloquear tira a pessoa de todos os aparelhos, então pede um segundo clique. Reativar vai direto.
function AcaoSituacao({ usuario, acao, enviando }: { usuario: UsuarioCliente; acao: AcaoFormulario; enviando: boolean }) {
  const [confirmando, setConfirmando] = useState(false);
  const bloqueado = usuario.situacao === "bloqueado";

  if (!bloqueado && !confirmando) {
    return (
      <button type="button" onClick={() => setConfirmando(true)} aria-label={`Bloquear ${usuario.email}`} className={classeBotao}>
        Bloquear
      </button>
    );
  }
  return (
    <form action={acao} onSubmit={() => setConfirmando(false)} className="flex flex-col gap-2">
      <input type="hidden" name="operacao" value="situacao" />
      <input type="hidden" name="usuario" value={usuario.usuarioId ?? ""} />
      <input type="hidden" name="situacao" value={bloqueado ? "ativo" : "bloqueado"} />
      {!bloqueado && <p className="max-w-56 text-sm">A pessoa sai de todos os aparelhos e não entra mais. Confirma?</p>}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={enviando}
          aria-label={`${bloqueado ? "Reativar" : "Confirmar bloqueio de"} ${usuario.email}`}
          className={classeBotao}
        >
          {bloqueado ? "Reativar" : "Confirmar bloqueio"}
        </button>
        {!bloqueado && (
          <button type="button" onClick={() => setConfirmando(false)} className={classeBotao}>
            Voltar
          </button>
        )}
      </div>
    </form>
  );
}

function LinhaConvite({ usuario, nomesObra, acao, enviando }: {
  usuario: UsuarioCliente;
  nomesObra: Map<string, string>;
  acao: AcaoFormulario;
  enviando: boolean;
}) {
  return (
    <tr className="border-b border-borda last:border-b-0">
      <th scope="row" className={`${celula} text-left font-normal`}>
        {usuario.email}
      </th>
      <td className={celula}>{rotuloPerfil(usuario.perfil)}</td>
      <td className={celula}>
        {perfilVeTodasObras(usuario.perfil) ? "Todas" : usuario.obras.map((id) => nomesObra.get(id) ?? id).join(", ") || "Nenhuma"}
      </td>
      <td className={celula}>{rotuloSituacao(usuario)}</td>
      <td className={`${celula} whitespace-nowrap`}>Ainda não aceitou</td>
      <td className={celula}>
        <form action={acao}>
          <input type="hidden" name="operacao" value="cancelar" />
          <input type="hidden" name="email" value={usuario.email} />
          <button type="submit" disabled={enviando} aria-label={`Cancelar convite de ${usuario.email}`} className={classeBotao}>
            Cancelar convite
          </button>
        </form>
      </td>
    </tr>
  );
}

export function TabelaUsuarios({
  usuarios,
  obras,
  usuarioAtual,
}: {
  usuarios: UsuarioCliente[];
  obras: ObraCliente[];
  usuarioAtual: string;
}) {
  const [estado, acao, enviando] = useActionState(despacharMudanca, estadoInicial);
  const nomesObra = new Map(obras.map((obra) => [obra.id, obra.nome]));

  if (usuarios.length === 0) return <p>{mensagens.usuarios.semUsuarios}</p>;

  return (
    <div className="flex flex-col gap-3">
      <Retorno estado={estado} />
      <div className="overflow-x-auto quadro">
        <table className="w-full min-w-[880px] border-collapse text-sm">
          <caption className="sr-only">Pessoas com acesso a esta construtora e convites ainda sem resposta.</caption>
          <thead>
            <tr className="text-suave">
              <th scope="col" className={cabecalho}>
                Pessoa
              </th>
              <th scope="col" className={cabecalho}>
                Perfil
              </th>
              <th scope="col" className={cabecalho}>
                Obras
              </th>
              <th scope="col" className={cabecalho}>
                Situação
              </th>
              <th scope="col" className={cabecalho}>
                Último acesso
              </th>
              <th scope="col" className={cabecalho}>
                <span className="sr-only">Ação</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {usuarios.map((usuario) => {
              if (eConvite(usuario)) {
                return <LinhaConvite key={`convite:${usuario.email}`} usuario={usuario} nomesObra={nomesObra} acao={acao} enviando={enviando} />;
              }
              const proprio = usuario.usuarioId === usuarioAtual;
              const liberadas = new Set(usuario.obras);
              return (
                <tr key={usuario.usuarioId ?? usuario.email} className="border-b border-borda last:border-b-0">
                  <th scope="row" className={`${celula} text-left font-normal`}>
                    {usuario.email}
                    {proprio && <span className="ml-2 text-suave">(você)</span>}
                  </th>
                  <td className={celula}>
                    {proprio ? (
                      rotuloPerfil(usuario.perfil)
                    ) : (
                      <form action={acao} className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="operacao" value="perfil" />
                        <input type="hidden" name="usuario" value={usuario.usuarioId ?? ""} />
                        <select
                          name="perfil"
                          defaultValue={usuario.perfil}
                          aria-label={`Perfil de ${usuario.email}`}
                          className={classeCampo}
                        >
                          {perfisCliente.map((opcao) => (
                            <option key={opcao} value={opcao}>
                              {rotuloPerfil(opcao)}
                            </option>
                          ))}
                        </select>
                        <button type="submit" disabled={enviando} aria-label={`Salvar perfil de ${usuario.email}`} className={classeBotao}>
                          Salvar
                        </button>
                      </form>
                    )}
                  </td>
                  <td className={celula}>
                    {perfilVeTodasObras(usuario.perfil) ? (
                      "Todas"
                    ) : proprio ? (
                      usuario.obras.map((id) => nomesObra.get(id) ?? id).join(", ") || "Nenhuma"
                    ) : (
                      <details>
                        <summary className="min-h-11 cursor-pointer leading-[44px]">
                          {liberadas.size} de {obras.length} {obras.length === 1 ? "obra" : "obras"}
                        </summary>
                        <ul className="flex flex-col gap-1 pt-1">
                          {obras.map((obra) => {
                            const liberada = liberadas.has(obra.id);
                            return (
                              <li key={obra.id}>
                                <form action={acao} className="flex items-center justify-between gap-3">
                                  <input type="hidden" name="operacao" value="obra" />
                                  <input type="hidden" name="usuario" value={usuario.usuarioId ?? ""} />
                                  <input type="hidden" name="obra" value={obra.id} />
                                  <input type="hidden" name="liberar" value={liberada ? "0" : "1"} />
                                  <span>{obra.nome}</span>
                                  <button
                                    type="submit"
                                    disabled={enviando}
                                    aria-label={`${liberada ? "Retirar" : "Liberar"} ${obra.nome} para ${usuario.email}`}
                                    className={classeBotao}
                                  >
                                    {liberada ? "Retirar" : "Liberar"}
                                  </button>
                                </form>
                              </li>
                            );
                          })}
                        </ul>
                      </details>
                    )}
                  </td>
                  <td className={celula}>{rotuloSituacao(usuario)}</td>
                  <td className={`${celula} whitespace-nowrap`}>
                    {usuario.ultimoAcesso ? formatarInstante(usuario.ultimoAcesso) : "Nunca entrou"}
                  </td>
                  <td className={celula}>
                    {!proprio && <AcaoSituacao usuario={usuario} acao={acao} enviando={enviando} />}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
