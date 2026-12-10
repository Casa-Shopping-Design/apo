// Regras puras da configuração do assistente por cliente (migration 0081): quem configura, leitura do nome e
// tradução das recusas do banco. Sem Supabase nem Next.
import { mensagens } from "./mensagens";

export const nomePadraoAssistente = "Assistente";
export const nomeMaximoAssistente = 40;

export type ConfiguracaoAssistente = { nome: string; avatarUrl: string | null };

export const configuracaoPadraoAssistente: ConfiguracaoAssistente = { nome: nomePadraoAssistente, avatarUrl: null };

export function perfilConfiguraAssistente(perfil: string | null | undefined): boolean {
  return perfil === "diretor";
}

export function sessaoConfiguraAssistente(perfil: string | null | undefined, aal: string | null | undefined): boolean {
  return perfilConfiguraAssistente(perfil) && aal === "aal2";
}

// Mesmo limite do check do banco, contado depois de tirar os espaços das pontas.
export function lerNomeAssistente(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const nome = valor.trim();
  return nome.length >= 1 && [...nome].length <= nomeMaximoAssistente ? nome : null;
}

// Linha lida do banco: nome fora do formato volta ao padrão, para a tela nunca mostrar um rótulo vazio.
export function lerNomeGravado(valor: unknown): string {
  return lerNomeAssistente(valor) ?? nomePadraoAssistente;
}

export type EstadoConfiguracaoAssistente = { erro: string | null; aviso: string | null };

type ErroBanco = { code?: string | null };

export function mensagemRecusaAssistente(erro: ErroBanco): string {
  if (erro.code === "42501" || erro.code === "PT401") return mensagens.assistenteConfiguracao.semPermissao;
  if (erro.code === "22023" || erro.code === "23514") return mensagens.assistenteConfiguracao.dadosInvalidos;
  return mensagens.assistenteConfiguracao.indisponivel;
}

export function resultadoRecusaAssistente(erro: ErroBanco): "negado" | "recusada" | "erro" {
  if (erro.code === "42501" || erro.code === "PT401") return "negado";
  return erro.code === "22023" || erro.code === "23514" ? "recusada" : "erro";
}
