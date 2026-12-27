"use client";

import { useEffect, useRef, useState } from "react";
import { alterarPerfil, alterarSituacao, cancelarConvite, convidarUsuario, liberarObra } from "@/app/(painel)/usuarios/acoes";
import { BotaoComConfirmacao, classeBotaoSecundario } from "@/componentes/BotaoComConfirmacao";
import { useEnvioSemPerda } from "@/lib/envio-sem-perda";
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
type AcaoFormulario = (formulario: FormData) => void;
type PropriedadesAcao = { usuario: UsuarioCliente; acao: AcaoFormulario; enviando: boolean };

const estadoInicial: EstadoUsuarios = { erro: null, aviso: null };

const classeCampo =
  "min-h-11 rounded-lg border border-borda bg-superficie px-3.5 text-[15px] text-texto focus-visible:border-destaque-forte";
const celula = "px-3 py-2.5 align-top";
const cabecalho = `${celula} border-b border-borda text-left font-medium`;

// Na lista de pessoas a mensagem sai no topo, longe do botão tocado: trazerParaVista rola até ela.
function Retorno({ estado, id, trazerParaVista = false }: { estado: EstadoUsuarios; id?: string; trazerParaVista?: boolean }) {
  const paragrafo = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (trazerParaVista && (estado.erro || estado.aviso)) paragrafo.current?.scrollIntoView({ block: "center" });
  }, [estado, trazerParaVista]);

  if (estado.erro) {
    return (
      <p ref={paragrafo} id={id} role="alert" className="rounded-lg border border-alerta px-3.5 py-2.5 text-sm text-alerta">
        {estado.erro}
      </p>
    );
  }
  if (estado.aviso) {
    return (
      <p ref={paragrafo} id={id} role="status" className="rounded-lg border border-entrada px-3.5 py-2.5 text-sm text-entrada">
        {estado.aviso}
      </p>
    );
  }
  return null;
}

// A caixa nativa tem 16 px. Aqui o campo cobre a linha inteira, invisível, e o quadrado é desenhado ao lado
// do nome: o toque vale em qualquer ponto da linha, que passa de 44 px de altura.
function CaixaObra({ obra }: { obra: ObraCliente }) {
  return (
    <label className="group relative flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-borda px-3 py-2 text-sm transition-colors hover:border-texto has-checked:border-menu has-checked:bg-fundo has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-destaque motion-reduce:transition-none">
      <input type="checkbox" name="obras" value={obra.id} className="absolute inset-0 size-full cursor-pointer opacity-0" />
      <span
        aria-hidden="true"
        className="flex size-5 shrink-0 items-center justify-center rounded border border-suave bg-superficie group-has-checked:border-menu group-has-checked:bg-menu"
      >
        <svg viewBox="0 0 16 16" className="hidden size-3.5 text-menu-texto group-has-checked:block">
          <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span className="min-w-0 break-words">{obra.nome}</span>
    </label>
  );
}

function limparConvite(formulario: HTMLFormElement) {
  formulario.reset();
}

// O e-mail e as obras marcadas ficam na tela quando o servidor recusa; só o convite enviado limpa o formulário.
export function ConviteUsuario({ obras }: { obras: ObraCliente[] }) {
  const { estado, acao, aoEnviar, enviando } = useEnvioSemPerda(convidarUsuario, estadoInicial, limparConvite);
  const [perfil, setPerfil] = useState<string>("gerente_obra");
  const idRetorno = estado.erro || estado.aviso ? "retorno-convite" : undefined;

  return (
    <form action={acao} onSubmit={aoEnviar} className="flex flex-col gap-4" aria-describedby={idRetorno}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="convite-email" className="text-sm font-medium">
            E-mail
          </label>
          <input
            id="convite-email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            maxLength={254}
            className={`${classeCampo} w-full`}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="convite-perfil" className="text-sm font-medium">
            Perfil
          </label>
          <select
            id="convite-perfil"
            name="perfil"
            value={perfil}
            onChange={(evento) => setPerfil(evento.target.value)}
            className={`${classeCampo} w-full`}
          >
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
        <fieldset className="flex min-w-0 flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">Obras liberadas</legend>
          {obras.length === 0 && <p className="text-sm text-suave">Nenhuma obra carregada ainda.</p>}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {obras.map((obra) => (
              <CaixaObra key={obra.id} obra={obra} />
            ))}
          </div>
        </fieldset>
      )}
      <Retorno estado={estado} id={idRetorno} />
      <button
        type="submit"
        disabled={enviando}
        className="min-h-12 w-full cursor-pointer rounded-lg bg-menu px-6 text-base font-semibold text-menu-texto transition-colors enabled:hover:bg-menu-ativo disabled:cursor-wait disabled:bg-trilho disabled:text-suave motion-reduce:transition-none sm:w-fit"
      >
        {enviando ? "Enviando..." : "Enviar convite"}
      </button>
    </form>
  );
}

// As ações da lista dividem um retorno só, para a mensagem da última mudança aparecer num lugar.
async function despacharMudanca(estado: EstadoUsuarios, formulario: FormData): Promise<EstadoUsuarios> {
  const operacao = formulario.get("operacao");
  if (operacao === "perfil") return alterarPerfil(estado, formulario);
  if (operacao === "obra") return liberarObra(estado, formulario);
  if (operacao === "situacao") return alterarSituacao(estado, formulario);
  if (operacao === "cancelar") return cancelarConvite(estado, formulario);
  return { erro: mensagens.usuarios.indisponivel, aviso: null };
}

function textoObras(usuario: UsuarioCliente, nomesObra: Map<string, string>): string {
  if (perfilVeTodasObras(usuario.perfil)) return "Todas";
  return usuario.obras.map((id) => nomesObra.get(id) ?? id).join(", ") || "Nenhuma";
}

function textoUltimoAcesso(usuario: UsuarioCliente): string {
  if (eConvite(usuario)) return "Ainda não aceitou";
  return usuario.ultimoAcesso ? formatarInstante(usuario.ultimoAcesso) : "Nunca entrou";
}

// Sem aoEnviar de propósito: se o servidor recusa a troca, o seletor volta ao perfil que está valendo.
function FormularioPerfil({ usuario, acao, enviando }: PropriedadesAcao) {
  return (
    <form action={acao} className="flex items-center gap-2 sm:max-w-sm">
      <input type="hidden" name="operacao" value="perfil" />
      <input type="hidden" name="usuario" value={usuario.usuarioId ?? ""} />
      {/* A chave remonta o seletor quando o perfil gravado chega: sem ela o React repõe o valor antigo depois de salvar. */}
      <select
        key={usuario.perfil}
        name="perfil"
        defaultValue={usuario.perfil}
        aria-label={`Perfil de ${usuario.email}`}
        className={`${classeCampo} min-w-36 flex-1`}
      >
        {perfisCliente.map((opcao) => (
          <option key={opcao} value={opcao}>
            {rotuloPerfil(opcao)}
          </option>
        ))}
      </select>
      <button type="submit" disabled={enviando} aria-label={`Salvar perfil de ${usuario.email}`} className={classeBotaoSecundario}>
        Salvar
      </button>
    </form>
  );
}

function ObrasLiberadas({ usuario, obras, acao, enviando }: PropriedadesAcao & { obras: ObraCliente[] }) {
  const liberadas = new Set(usuario.obras);
  return (
    <details>
      <summary className="cursor-pointer py-3 underline-offset-4 hover:underline">
        {liberadas.size} de {obras.length} {obras.length === 1 ? "obra" : "obras"}
      </summary>
      <ul className="flex flex-col gap-2 pt-1">
        {obras.map((obra) => {
          const liberada = liberadas.has(obra.id);
          return (
            <li key={obra.id}>
              <form action={acao} className="flex items-center justify-between gap-3">
                <input type="hidden" name="operacao" value="obra" />
                <input type="hidden" name="usuario" value={usuario.usuarioId ?? ""} />
                <input type="hidden" name="obra" value={obra.id} />
                <input type="hidden" name="liberar" value={liberada ? "0" : "1"} />
                <span className="min-w-0 break-words">
                  {obra.nome}
                  <span className="block text-xs text-suave">{liberada ? "Liberada" : "Sem acesso"}</span>
                </span>
                <button
                  type="submit"
                  disabled={enviando}
                  aria-label={`${liberada ? "Retirar" : "Liberar"} ${obra.nome} para ${usuario.email}`}
                  className={`${classeBotaoSecundario} shrink-0`}
                >
                  {liberada ? "Retirar" : "Liberar"}
                </button>
              </form>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

// Bloquear tira a pessoa de todos os aparelhos, então pede um segundo clique. Reativar vai direto.
function AcaoSituacao({ usuario, acao, enviando }: PropriedadesAcao) {
  const campos = (
    <>
      <input type="hidden" name="operacao" value="situacao" />
      <input type="hidden" name="usuario" value={usuario.usuarioId ?? ""} />
    </>
  );

  if (usuario.situacao === "bloqueado") {
    return (
      <form action={acao}>
        {campos}
        <input type="hidden" name="situacao" value="ativo" />
        <button type="submit" disabled={enviando} aria-label={`Reativar ${usuario.email}`} className={`${classeBotaoSecundario} w-full sm:w-auto`}>
          Reativar
        </button>
      </form>
    );
  }
  return (
    <BotaoComConfirmacao
      acao={acao}
      enviando={enviando}
      rotulo="Bloquear"
      rotuloAcessivel={`Bloquear ${usuario.email}`}
      pergunta="A pessoa sai de todos os aparelhos e não entra mais. Confirma?"
      rotuloConfirmar="Confirmar bloqueio"
      rotuloConfirmarAcessivel={`Confirmar bloqueio de ${usuario.email}`}
    >
      {campos}
      <input type="hidden" name="situacao" value="bloqueado" />
    </BotaoComConfirmacao>
  );
}

// rotulo curto na tabela, para a coluna de ação caber; o nome acessível é sempre o completo.
function AcaoCancelarConvite({ usuario, acao, enviando, rotulo }: PropriedadesAcao & { rotulo: string }) {
  return (
    <form action={acao}>
      <input type="hidden" name="operacao" value="cancelar" />
      <input type="hidden" name="email" value={usuario.email} />
      <button
        type="submit"
        disabled={enviando}
        aria-label={`Cancelar convite de ${usuario.email}`}
        className={`${classeBotaoSecundario} w-full sm:w-auto`}
      >
        {rotulo}
      </button>
    </form>
  );
}

type PropriedadesPessoa = PropriedadesAcao & { obras: ObraCliente[]; nomesObra: Map<string, string>; proprio: boolean };

// Cartão da pessoa em tela estreita, onde a tabela exigiria rolagem lateral para chegar em Bloquear.
function CartaoPessoa({ usuario, obras, nomesObra, proprio, acao, enviando }: PropriedadesPessoa) {
  const convite = eConvite(usuario);
  const editavel = !convite && !proprio;
  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:grid sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-x-6">
      <div className="flex flex-col gap-1">
        <p className="font-medium break-all">
          {usuario.email}
          {proprio && <span className="ml-2 font-normal text-suave">(você)</span>}
        </p>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-suave">
          <span>{rotuloSituacao(usuario)}</span>
          <span>{convite ? textoUltimoAcesso(usuario) : `Último acesso: ${textoUltimoAcesso(usuario)}`}</span>
        </p>
      </div>
      <dl className="flex flex-col gap-3 text-sm sm:col-start-1">
        <div className="flex flex-col gap-1.5">
          <dt className="text-suave">Perfil</dt>
          <dd>{editavel ? <FormularioPerfil usuario={usuario} acao={acao} enviando={enviando} /> : rotuloPerfil(usuario.perfil)}</dd>
        </div>
        <div className="flex flex-col gap-1.5">
          <dt className="text-suave">Obras liberadas</dt>
          <dd>
            {editavel && !perfilVeTodasObras(usuario.perfil) ? (
              <ObrasLiberadas usuario={usuario} obras={obras} acao={acao} enviando={enviando} />
            ) : (
              textoObras(usuario, nomesObra)
            )}
          </dd>
        </div>
      </dl>
      {/* No celular a ação fecha o cartão; de sm em diante sobe para o canto direito. */}
      {(convite || editavel) && (
        <div className="sm:col-start-2 sm:row-span-2 sm:row-start-1">
          {convite && <AcaoCancelarConvite usuario={usuario} acao={acao} enviando={enviando} rotulo="Cancelar convite" />}
          {editavel && <AcaoSituacao usuario={usuario} acao={acao} enviando={enviando} />}
        </div>
      )}
    </li>
  );
}

function LinhaPessoa({ usuario, obras, nomesObra, proprio, acao, enviando }: PropriedadesPessoa) {
  const convite = eConvite(usuario);
  const editavel = !convite && !proprio;
  return (
    <tr className="border-b border-borda last:border-b-0">
      <th scope="row" className={`${celula} max-w-60 text-left font-normal break-words`}>
        {usuario.email}
        {proprio && <span className="ml-2 text-suave">(você)</span>}
      </th>
      <td className={celula}>
        {editavel ? <FormularioPerfil usuario={usuario} acao={acao} enviando={enviando} /> : rotuloPerfil(usuario.perfil)}
      </td>
      <td className={celula}>
        {editavel && !perfilVeTodasObras(usuario.perfil) ? (
          <ObrasLiberadas usuario={usuario} obras={obras} acao={acao} enviando={enviando} />
        ) : (
          textoObras(usuario, nomesObra)
        )}
      </td>
      <td className={celula}>
        {rotuloSituacao(usuario)}
        <span className="block text-xs whitespace-nowrap text-suave">{textoUltimoAcesso(usuario)}</span>
      </td>
      <td className={celula}>
        {convite && <AcaoCancelarConvite usuario={usuario} acao={acao} enviando={enviando} rotulo="Cancelar" />}
        {editavel && <AcaoSituacao usuario={usuario} acao={acao} enviando={enviando} />}
      </td>
    </tr>
  );
}

// As duas formas saem no HTML e a largura da tela escolhe: cartões até 1280 px, tabela dali em diante, que é
// quando as cinco colunas cabem ao lado do menu sem rolagem lateral.
export function TabelaUsuarios({
  usuarios,
  obras,
  usuarioAtual,
}: {
  usuarios: UsuarioCliente[];
  obras: ObraCliente[];
  usuarioAtual: string;
}) {
  const { estado, acao, enviando } = useEnvioSemPerda(despacharMudanca, estadoInicial);
  const nomesObra = new Map(obras.map((obra) => [obra.id, obra.nome]));

  if (usuarios.length === 0) return <p>{mensagens.usuarios.semUsuarios}</p>;

  const pessoas = usuarios.map((usuario) => ({
    chave: eConvite(usuario) ? `convite:${usuario.email}` : (usuario.usuarioId ?? usuario.email),
    usuario,
    proprio: !eConvite(usuario) && usuario.usuarioId === usuarioAtual,
  }));

  return (
    <div className="flex flex-col gap-3">
      <Retorno estado={estado} trazerParaVista />
      <ul aria-label="Pessoas com acesso e convites sem resposta" className="flex flex-col divide-y divide-borda text-[15px] xl:hidden">
        {pessoas.map(({ chave, usuario, proprio }) => (
          <CartaoPessoa key={chave} usuario={usuario} obras={obras} nomesObra={nomesObra} proprio={proprio} acao={acao} enviando={enviando} />
        ))}
      </ul>
      {/* relative: os textos sr-only são absolutos e, sem ele, escapam da moldura e alargam a página. */}
      <div className="relative hidden overflow-x-auto quadro xl:block">
        <table className="w-full min-w-[840px] border-collapse text-sm">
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
                Situação e último acesso
              </th>
              <th scope="col" className={cabecalho}>
                <span className="sr-only">Ação</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {pessoas.map(({ chave, usuario, proprio }) => (
              <LinhaPessoa key={chave} usuario={usuario} obras={obras} nomesObra={nomesObra} proprio={proprio} acao={acao} enviando={enviando} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
