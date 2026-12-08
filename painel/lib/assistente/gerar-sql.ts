import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { UsoModelo } from "@/lib/assistente/executar";
import { registrarRequisicaoPainel, rotaModelo } from "@/lib/registro-requisicao";
import type { MotivoRecusa } from "@/lib/validador-sql";
import {
  calcularUso,
  formatosColuna,
  modeloAssistente,
  montarMensagemGeracao,
  montarSistemaGeracaoSql,
  type FormatoColunaLivre,
} from "@/lib/assistente/prompt";

export type ClienteModelo = {
  messages: {
    create(parametros: Anthropic.MessageCreateParamsNonStreaming, opcoes?: Anthropic.RequestOptions): Promise<Anthropic.Message>;
  };
};

// Prazo de uma chamada ao modelo, em milissegundos; sem ele vale o do cliente.
export type OpcoesChamada = { timeout?: number };

export type FormatoDevolvido = { coluna: string; formato: FormatoColunaLivre };

// parada é o stop_reason quando o modelo não terminou a resposta (refusal, max_tokens): a falha é do modelo, e
// não do catálogo. Nula quer dizer resposta completa que o catálogo não cobre.
export type SqlGerado =
  | { ok: true; sql: string; formatos: FormatoDevolvido[]; uso: UsoModelo }
  | { ok: false; uso: UsoModelo; parada: string | null };

const esquemaSaida = {
  type: "object",
  properties: {
    sql: { type: "string" },
    formatos: {
      type: "array",
      items: {
        type: "object",
        properties: {
          coluna: { type: "string" },
          formato: { type: "string", enum: [...formatosColuna] },
        },
        required: ["coluna", "formato"],
        additionalProperties: false,
      },
    },
  },
  required: ["sql", "formatos"],
  additionalProperties: false,
};

// Prazo da chamada sem retentativa: duas gerações e a redação cabem nos 60 s da rota (conta em route.ts).
export const prazoChamadaModeloMs = 20_000;

// Chave só no servidor; sem ela o assistente de texto livre fica fora do ar e as perguntas prontas seguem.
export function criarClienteModelo(): ClienteModelo | null {
  const chave = process.env.ANTHROPIC_API_KEY;
  if (!chave) return null;
  return new Anthropic({ apiKey: chave, timeout: prazoChamadaModeloMs, maxRetries: 0 });
}

// Status da resposta que falhou; sem resposta (rede, tempo esgotado) fica nulo e a classe do erro diz o que foi.
export function statusDoErro(erro: unknown): number | null {
  return erro instanceof Anthropic.APIError && typeof erro.status === "number" ? erro.status : null;
}

// Nome fixo para o log: o SDK não define name nas classes de erro, e todas chegavam como "Error".
export function classificarErro(erro: unknown): string {
  if (erro instanceof Anthropic.APIConnectionTimeoutError) return "modelo_tempo_esgotado";
  if (erro instanceof Anthropic.APIUserAbortError) return "modelo_cancelado";
  if (erro instanceof Anthropic.APIConnectionError) return "modelo_conexao";
  if (erro instanceof Anthropic.AuthenticationError) return "modelo_autenticacao";
  if (erro instanceof Anthropic.PermissionDeniedError) return "modelo_permissao";
  if (erro instanceof Anthropic.NotFoundError) return "modelo_nao_encontrado";
  if (erro instanceof Anthropic.RateLimitError) return "modelo_limite";
  if (erro instanceof Anthropic.BadRequestError) return "modelo_requisicao_invalida";
  if (erro instanceof Anthropic.APIError) return "modelo_api";
  return "interno";
}

// Resposta 4xx quer dizer que a API recusou a chamada antes de gerar: nada foi cobrado. Tempo esgotado, rede e
// 5xx podem ter gerado tokens, e a conta fica no teto por pergunta.
export function falhaSemCusto(erro: unknown): boolean {
  const status = statusDoErro(erro);
  return status !== null && status >= 400 && status < 500;
}

// Uma chamada ao modelo com a linha de saída no monitor: rota fixa, status, duração e classe do erro, nunca o
// conteúdo. A falha ao registrar não chega aqui; a exceção do modelo segue para quem chamou.
export async function criarMensagemRegistrada(
  cliente: ClienteModelo,
  parametros: Anthropic.MessageCreateParamsNonStreaming,
  opcoes?: OpcoesChamada,
): Promise<Anthropic.Message> {
  const inicio = performance.now();
  const registro = { sistema: "anthropic", direcao: "saida", metodo: "POST", rota: rotaModelo } as const;
  try {
    const resposta = opcoes?.timeout ? await cliente.messages.create(parametros, { timeout: opcoes.timeout }) : await cliente.messages.create(parametros);
    registrarRequisicaoPainel({ ...registro, statusHttp: 200, duracaoMs: Math.round(performance.now() - inicio) });
    return resposta;
  } catch (erro) {
    registrarRequisicaoPainel({
      ...registro,
      statusHttp: statusDoErro(erro),
      duracaoMs: Math.round(performance.now() - inicio),
      classeErro: classificarErro(erro),
    });
    throw erro;
  }
}

export function lerTexto(resposta: Anthropic.Message): string | null {
  if (resposta.stop_reason !== "end_turn") return null;
  const bloco = resposta.content.find((parte) => parte.type === "text");
  return bloco?.type === "text" ? bloco.text : null;
}

function lerSaida(texto: string | null): { sql: string; formatos: FormatoDevolvido[] } | null {
  if (!texto) return null;
  try {
    const saida: unknown = JSON.parse(texto);
    if (typeof saida !== "object" || saida === null) return null;
    const { sql, formatos } = saida as { sql?: unknown; formatos?: unknown };
    if (typeof sql !== "string" || !Array.isArray(formatos)) return null;
    const validos = formatos.filter(
      (item): item is FormatoDevolvido =>
        typeof item?.coluna === "string" && (formatosColuna as readonly string[]).includes(item?.formato),
    );
    return { sql: sql.trim(), formatos: validos };
  } catch {
    return null;
  }
}

// Uma chamada: catálogo do perfil em cache no bloco de sistema, pergunta como dado na mensagem do usuário.
// Sql vazio quer dizer que o catálogo não responde à pergunta.
export async function gerarSql(
  cliente: ClienteModelo,
  pergunta: string,
  perfil: string | null,
  motivoRecusa?: MotivoRecusa,
  opcoes?: OpcoesChamada,
): Promise<SqlGerado> {
  const resposta = await criarMensagemRegistrada(cliente, {
    model: modeloAssistente,
    max_tokens: 4000,
    system: [{ type: "text", text: montarSistemaGeracaoSql(perfil), cache_control: { type: "ephemeral" } }],
    output_config: { effort: "low", format: { type: "json_schema", schema: esquemaSaida } },
    messages: [{ role: "user", content: montarMensagemGeracao(pergunta, motivoRecusa) }],
  }, opcoes);
  const uso = calcularUso(resposta.usage);
  if (resposta.stop_reason !== "end_turn") return { ok: false, uso, parada: resposta.stop_reason ?? "sem_parada" };
  const saida = lerSaida(lerTexto(resposta));
  if (!saida || saida.sql === "") return { ok: false, uso, parada: null };
  return { ok: true, sql: saida.sql, formatos: saida.formatos, uso };
}
