"use server";

import { refresh } from "next/cache";
import { lerAcessoCarga } from "@/lib/consultas/carga-pedido";
import { registrar, type CamposLog } from "@/lib/log";
import { mensagens } from "@/lib/mensagens";
import { comRegistroAcao, lerContextoRequisicao, rotaAcao, type ContextoRequisicao } from "@/lib/registro-requisicao";
import { enviarConvite } from "@/lib/supabase/administrador";
import { criarClienteServidor } from "@/lib/supabase/servidor";
import {
  lerEmail,
  lerObras,
  lerPerfil,
  mensagemRecusa,
  perfilVeTodasObras,
  resultadoRecusa,
  sessaoGerenciaUsuarios,
  type EstadoUsuarios,
} from "@/lib/usuarios-cliente";
import { idValido } from "@/lib/uuid";

type CamposBase = Pick<CamposLog, "id_requisicao" | "rota" | "user_id" | "tenant_id">;
type ClienteServidor = Awaited<ReturnType<typeof criarClienteServidor>>;
type ErroBanco = { code?: string | null; hint?: string | null };
type Sessao = { supabase: ClienteServidor; campos: CamposBase; contexto: ContextoRequisicao };

const pagina = "/usuarios";

function recusa(erro: string): EstadoUsuarios {
  return { erro, aviso: null };
}

function sucesso(aviso: string): EstadoUsuarios {
  refresh();
  return { erro: null, aviso };
}

export async function convidarUsuario(_estado: EstadoUsuarios, formulario: FormData): Promise<EstadoUsuarios> {
  return comRegistroAcao(rotaAcao(pagina, "convidarUsuario"), () => executarConvite(formulario));
}

export async function cancelarConvite(_estado: EstadoUsuarios, formulario: FormData): Promise<EstadoUsuarios> {
  return comRegistroAcao(rotaAcao(pagina, "cancelarConvite"), () => executarCancelamento(formulario));
}

export async function alterarPerfil(_estado: EstadoUsuarios, formulario: FormData): Promise<EstadoUsuarios> {
  return comRegistroAcao(rotaAcao(pagina, "alterarPerfil"), () => executarPerfil(formulario));
}

export async function liberarObra(_estado: EstadoUsuarios, formulario: FormData): Promise<EstadoUsuarios> {
  return comRegistroAcao(rotaAcao(pagina, "liberarObra"), () => executarObra(formulario));
}

export async function alterarSituacao(_estado: EstadoUsuarios, formulario: FormData): Promise<EstadoUsuarios> {
  return comRegistroAcao(rotaAcao(pagina, "alterarSituacao"), () => executarSituacao(formulario));
}

// Cada Server Action é uma rota própria: confere usuário, perfil e segundo fator aqui, e as funções da 0071
// conferem de novo no banco, onde a regra vale de fato.
async function abrirSessao(rota: string): Promise<Sessao | EstadoUsuarios> {
  const contexto = await lerContextoRequisicao();
  const campos: CamposBase = { id_requisicao: contexto.idRequisicao, rota, user_id: null, tenant_id: null };
  const supabase = await criarClienteServidor();
  const { data } = await supabase.auth.getUser();
  if (!data.user) {
    registrar("warn", "gestão de usuários sem usuário", { ...campos, resultado: "negado", motivo: "sem_usuario" });
    return recusa(mensagens.usuarios.semPermissao);
  }
  campos.user_id = data.user.id;
  const acesso = await lerAcessoCarga();
  campos.tenant_id = acesso.tenantId;
  if (!sessaoGerenciaUsuarios(acesso.perfil, acesso.aal)) {
    registrar("warn", "gestão de usuários fora do perfil ou sem segundo fator", {
      ...campos,
      resultado: "negado",
      motivo: acesso.aal === "aal2" ? "perfil" : "segundo_fator",
    });
    return recusa(mensagens.usuarios.semPermissao);
  }
  return { supabase, campos, contexto };
}

function falhaBanco(campos: CamposBase, mensagem: string, erro: ErroBanco, inicio: number): EstadoUsuarios {
  registrar("warn", mensagem, {
    ...campos,
    resultado: resultadoRecusa(erro),
    codigo_erro: erro.code ?? undefined,
    motivo: erro.hint ?? undefined,
    duracao_ms: Date.now() - inicio,
  });
  return recusa(mensagemRecusa(erro));
}

function lerPessoa(formulario: FormData, campos: CamposBase): string | EstadoUsuarios {
  const usuario = formulario.get("usuario");
  if (idValido(usuario)) return usuario;
  registrar("warn", "gestão de usuários sem pessoa", { ...campos, resultado: "recusada", motivo: "sem_pessoa" });
  return recusa(mensagens.usuarios.pessoaInvalida);
}

// O convite entra no banco antes de o Auth admin agir, então a chave de serviço só cria conta para convite que
// passou por todas as conferências. O Auth responde conta_existente sem mandar e-mail para quem já tem senha; o
// aviso ao diretor é o mesmo nos dois casos, para a tela não contar quem já é cliente do APO.
async function executarConvite(formulario: FormData): Promise<EstadoUsuarios> {
  const sessao = await abrirSessao("usuarios/convidar");
  if (!("supabase" in sessao)) return sessao;
  const { supabase, campos, contexto } = sessao;

  const email = lerEmail(formulario.get("email"));
  const perfil = lerPerfil(formulario.get("perfil"));
  const obras = lerObras(formulario.getAll("obras"));
  if (!email || !perfil || !obras) {
    const motivo = !email ? "email" : !perfil ? "perfil" : "obra";
    registrar("warn", "convite com campo inválido", { ...campos, resultado: "recusada", motivo });
    return recusa(!email ? mensagens.usuarios.emailInvalido : !perfil ? mensagens.usuarios.perfilInvalido : mensagens.usuarios.obraInvalida);
  }

  const inicio = Date.now();
  const { error } = await supabase.schema("app").rpc("convidar_usuario", {
    p_email: email,
    p_perfil: perfil,
    p_obras: perfilVeTodasObras(perfil) ? [] : obras,
    p_ip: contexto.ip,
  });
  if (error) return falhaBanco(campos, "convite recusado", error, inicio);

  const convite = await enviarConvite(email);
  if (convite.resultado === "limite_envio" || convite.resultado === "sem_chave" || convite.resultado === "indisponivel") {
    registrar(convite.resultado === "limite_envio" ? "warn" : "error", "convite gravado sem e-mail do Auth", {
      ...campos,
      resultado: convite.resultado === "limite_envio" ? "limite" : "indisponivel",
      motivo: convite.resultado,
      codigo_erro: convite.codigo ?? undefined,
      duracao_ms: Date.now() - inicio,
    });
    refresh();
    return recusa(convite.resultado === "limite_envio" ? mensagens.usuarios.limiteEnvio : mensagens.usuarios.conviteIndisponivel);
  }
  registrar("info", "convite gravado", { ...campos, resultado: "ok", motivo: convite.resultado, duracao_ms: Date.now() - inicio });
  const semObra = !perfilVeTodasObras(perfil) && obras.length === 0;
  return sucesso(semObra ? mensagens.usuarios.conviteEnviadoSemObra : mensagens.usuarios.conviteEnviado);
}

async function executarCancelamento(formulario: FormData): Promise<EstadoUsuarios> {
  const sessao = await abrirSessao("usuarios/cancelar");
  if (!("supabase" in sessao)) return sessao;
  const { supabase, campos } = sessao;
  const email = lerEmail(formulario.get("email"));
  if (!email) return recusa(mensagens.usuarios.pessoaInvalida);

  const inicio = Date.now();
  const { error } = await supabase.schema("app").rpc("cancelar_convite", { p_email: email });
  if (error) return falhaBanco(campos, "convite não cancelado", error, inicio);
  registrar("info", "convite cancelado", { ...campos, resultado: "ok", duracao_ms: Date.now() - inicio });
  return sucesso(mensagens.usuarios.conviteCancelado);
}

async function executarPerfil(formulario: FormData): Promise<EstadoUsuarios> {
  const sessao = await abrirSessao("usuarios/perfil");
  if (!("supabase" in sessao)) return sessao;
  const { supabase, campos } = sessao;
  const usuario = lerPessoa(formulario, campos);
  if (typeof usuario !== "string") return usuario;
  const perfil = lerPerfil(formulario.get("perfil"));
  if (!perfil) return recusa(mensagens.usuarios.perfilInvalido);

  const inicio = Date.now();
  const { error } = await supabase.schema("app").rpc("alterar_perfil_usuario", { p_usuario: usuario, p_perfil: perfil });
  if (error) return falhaBanco(campos, "troca de perfil recusada", error, inicio);
  registrar("info", "perfil alterado", { ...campos, resultado: "ok", duracao_ms: Date.now() - inicio });
  return sucesso(mensagens.usuarios.perfilAlterado);
}

async function executarObra(formulario: FormData): Promise<EstadoUsuarios> {
  const sessao = await abrirSessao("usuarios/obra");
  if (!("supabase" in sessao)) return sessao;
  const { supabase, campos } = sessao;
  const usuario = lerPessoa(formulario, campos);
  if (typeof usuario !== "string") return usuario;
  const obra = formulario.get("obra");
  const liberar = formulario.get("liberar");
  if (!idValido(obra) || (liberar !== "1" && liberar !== "0")) return recusa(mensagens.usuarios.obraInvalida);

  const inicio = Date.now();
  const { error } = await supabase
    .schema("app")
    .rpc("liberar_obra_usuario", { p_usuario: usuario, p_centro_custo: obra, p_liberar: liberar === "1" });
  if (error) return falhaBanco(campos, "obra não alterada", error, inicio);
  registrar("info", liberar === "1" ? "obra liberada" : "obra retirada", {
    ...campos,
    resultado: "ok",
    centro_custo_id: obra,
    duracao_ms: Date.now() - inicio,
  });
  return sucesso(liberar === "1" ? mensagens.usuarios.obraLiberada : mensagens.usuarios.obraRetirada);
}

async function executarSituacao(formulario: FormData): Promise<EstadoUsuarios> {
  const sessao = await abrirSessao("usuarios/situacao");
  if (!("supabase" in sessao)) return sessao;
  const { supabase, campos } = sessao;
  const usuario = lerPessoa(formulario, campos);
  if (typeof usuario !== "string") return usuario;
  const situacao = formulario.get("situacao");
  if (situacao !== "ativo" && situacao !== "bloqueado") return recusa(mensagens.usuarios.indisponivel);

  const inicio = Date.now();
  const { error } = await supabase.schema("app").rpc("alterar_situacao_usuario", { p_usuario: usuario, p_situacao: situacao });
  if (error) {
    const estado = falhaBanco(campos, "situação da conta não alterada", error, inicio);
    // O gatilho da 0087 recusa com esta dica a reativação de conta que a plataforma bloqueou.
    const daPlataforma = error.code === "42501" && error.hint === "bloqueio_plataforma";
    return daPlataforma ? recusa(mensagens.usuarios.bloqueioPlataforma) : estado;
  }
  registrar("info", situacao === "bloqueado" ? "conta bloqueada" : "conta reativada", {
    ...campos,
    resultado: "ok",
    duracao_ms: Date.now() - inicio,
  });
  return sucesso(situacao === "bloqueado" ? mensagens.usuarios.contaBloqueada : mensagens.usuarios.contaReativada);
}
