// Regras puras da tela de usuários (migration 0071): quem abre, perfis, leitura do formulário e das linhas do
// banco e tradução das recusas. Sem Supabase nem Next.
import { mensagens } from "./mensagens";
import { idValido } from "./uuid";

export const perfisCliente = ["diretor", "financeiro", "comercial", "gerente_obra", "leitura"] as const;
export type PerfilCliente = (typeof perfisCliente)[number];

const rotulosPerfil: Record<PerfilCliente, string> = {
  diretor: "Diretor",
  financeiro: "Financeiro",
  comercial: "Comercial",
  gerente_obra: "Gerente de obra",
  leitura: "Leitura",
};

export function rotuloPerfil(perfil: string): string {
  return (rotulosPerfil as Record<string, string>)[perfil] ?? perfil;
}

export function lerPerfil(valor: unknown): PerfilCliente | null {
  return typeof valor === "string" && (perfisCliente as readonly string[]).includes(valor) ? (valor as PerfilCliente) : null;
}

// Diretor e financeiro leem todas as obras (app.obras_permitidas); para eles a lista de obras não vale.
export function perfilVeTodasObras(perfil: string): boolean {
  return perfil === "diretor" || perfil === "financeiro";
}

export function perfilVeUsuarios(perfil: string | null | undefined): boolean {
  return perfil === "diretor";
}

export function sessaoGerenciaUsuarios(perfil: string | null | undefined, aal: string | null | undefined): boolean {
  return perfilVeUsuarios(perfil) && aal === "aal2";
}

// Mesmo limite do banco. O formato é só um filtro de digitação; quem confere o endereço é o Auth.
const formatoEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function lerEmail(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const email = valor.trim().toLowerCase();
  return email.length <= 254 && formatoEmail.test(email) ? email : null;
}

// Obras marcadas no formulário do convite. Qualquer valor fora do formato derruba a lista inteira.
export function lerObras(valores: FormDataEntryValue[]): string[] | null {
  if (valores.length > 500) return null;
  const obras = new Set<string>();
  for (const valor of valores) {
    if (!idValido(valor)) return null;
    obras.add(valor.toLowerCase());
  }
  return [...obras];
}

// Vínculo ativo ou bloqueado, ou convite ainda sem resposta (pendente ou vencido), que não tem conta associada.
export type SituacaoUsuario = "ativo" | "bloqueado" | "pendente" | "vencido";

export type UsuarioCliente = {
  usuarioId: string | null;
  email: string;
  perfil: string;
  situacao: SituacaoUsuario;
  ultimoAcesso: string | null;
  criadoEm: string | null;
  obras: string[];
};

const situacoes: ReadonlySet<string> = new Set(["ativo", "bloqueado", "pendente", "vencido"]);

export function lerUsuarioCliente(linha: Record<string, unknown>): UsuarioCliente {
  return {
    usuarioId: typeof linha.user_id === "string" ? linha.user_id : null,
    email: String(linha.email ?? ""),
    perfil: String(linha.perfil ?? ""),
    situacao: typeof linha.situacao === "string" && situacoes.has(linha.situacao) ? (linha.situacao as SituacaoUsuario) : "bloqueado",
    ultimoAcesso: typeof linha.ultimo_acesso === "string" ? linha.ultimo_acesso : null,
    criadoEm: typeof linha.criado_em === "string" ? linha.criado_em : null,
    obras: Array.isArray(linha.obras) ? linha.obras.map(String) : [],
  };
}

export function eConvite(usuario: Pick<UsuarioCliente, "situacao">): boolean {
  return usuario.situacao === "pendente" || usuario.situacao === "vencido";
}

const rotulosSituacao: Record<SituacaoUsuario, string> = {
  ativo: "Ativo",
  bloqueado: "Bloqueado",
  pendente: "Convite pendente",
  vencido: "Convite vencido",
};

export function rotuloSituacao(usuario: Pick<UsuarioCliente, "situacao">): string {
  return rotulosSituacao[usuario.situacao];
}

export type EstadoUsuarios = { erro: string | null; aviso: string | null };

type ErroBanco = { code?: string | null; hint?: string | null };

// As funções da 0071 levam um código curto no hint. O texto do banco nunca chega à tela.
const mensagemPorDica: Record<string, string> = {
  segundo_fator: mensagens.usuarios.semPermissao,
  perfil: mensagens.usuarios.perfilInvalido,
  email: mensagens.usuarios.emailInvalido,
  obra: mensagens.usuarios.obraInvalida,
  pessoa: mensagens.usuarios.pessoaInvalida,
  situacao: mensagens.usuarios.indisponivel,
  equipe: mensagens.usuarios.contaEquipe,
  ja_tem_acesso: mensagens.usuarios.jaTemAcesso,
  limite: mensagens.usuarios.limitePlano,
  proprio: mensagens.usuarios.proprio,
  ultimo_diretor: mensagens.usuarios.ultimoDiretor,
  outro_cliente: mensagens.usuarios.outroCliente,
  limite_envio: mensagens.usuarios.limiteConvitesHora,
};

export function mensagemRecusa(erro: ErroBanco): string {
  if (erro.code === "PT401") return mensagens.usuarios.semPermissao;
  if (erro.code === "42501" && (erro.hint === "perfil" || erro.hint === "segundo_fator" || !erro.hint)) {
    return mensagens.usuarios.semPermissao;
  }
  if (erro.code?.startsWith("PT") || erro.code === "42501") {
    return (erro.hint && mensagemPorDica[erro.hint]) || mensagens.usuarios.indisponivel;
  }
  return mensagens.usuarios.indisponivel;
}

// Recusa esperada (permissão ou regra) vira "negado" ou "recusada" no log; o resto é erro.
export function resultadoRecusa(erro: ErroBanco): "negado" | "recusada" | "erro" {
  if (erro.code === "PT401" || erro.code === "42501") return "negado";
  return erro.code?.startsWith("PT") ? "recusada" : "erro";
}

// Respostas de app.responder_convite para quem foi convidado. Convite vencido, cancelado ou de outro e-mail dão a
// mesma recusa.
const mensagemConvitePorDica: Record<string, string> = {
  convite: mensagens.convites.naoEncontrado,
  limite: mensagens.convites.limitePlano,
  equipe: mensagens.convites.contaEquipe,
  bloqueado: mensagens.convites.contaBloqueada,
};

export function mensagemRecusaConvite(erro: ErroBanco): string {
  if (erro.code?.startsWith("PT") || erro.code === "42501") {
    return (erro.hint && mensagemConvitePorDica[erro.hint]) || mensagens.convites.indisponivel;
  }
  return mensagens.convites.indisponivel;
}
