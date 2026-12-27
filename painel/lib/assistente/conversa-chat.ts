import { formatarValor, formatosColuna, type FormatoColunaLivre } from "@/lib/assistente/formato-valor";

// A tabela já vai formatada: o chat só mostra, e o que fica guardado na aba é o mesmo texto que estava na tela.
export type TabelaCompacta = { rotulos: string[]; linhas: string[][]; total: number };

export type MensagemChat = { tipo: "usuario" | "assistente"; texto: string; erro?: boolean; tabela?: TabelaCompacta };

export type ConversaChat = { mensagens: MensagemChat[]; rascunho: string };

export const maximoMensagensGuardadas = 20;
export const maximoLinhasTabelaChat = 5;
export const tamanhoMaximoPergunta = 500;
const tamanhoMaximoCelula = 200;

export const conversaVazia: ConversaChat = { mensagens: [], rascunho: "" };

function ehObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}

function cortar(texto: string): string {
  return texto.length > tamanhoMaximoCelula ? `${texto.slice(0, tamanhoMaximoCelula)}...` : texto;
}

// Lê a tabela da resposta de /api/assistente sem confiar no formato: coluna ou linha fora do esperado sai, e
// sem coluna ou sem linha não há tabela. O(l·c) nas primeiras linhas e nas colunas.
export function montarTabelaCompacta(tabela: unknown): TabelaCompacta | null {
  if (!ehObjeto(tabela) || !Array.isArray(tabela.colunas) || !Array.isArray(tabela.linhas)) return null;
  const colunas = tabela.colunas.flatMap((coluna: unknown) => {
    if (!ehObjeto(coluna) || typeof coluna.chave !== "string" || typeof coluna.rotulo !== "string") return [];
    const formato = (formatosColuna as readonly unknown[]).includes(coluna.formato) ? (coluna.formato as FormatoColunaLivre) : "texto";
    return [{ chave: coluna.chave, rotulo: coluna.rotulo, formato }];
  });
  const linhas = tabela.linhas.filter(ehObjeto);
  if (colunas.length === 0 || linhas.length === 0) return null;
  return {
    rotulos: colunas.map((coluna) => coluna.rotulo),
    linhas: linhas
      .slice(0, maximoLinhasTabelaChat)
      .map((linha) => colunas.map((coluna) => cortar(formatarValor(Object.hasOwn(linha, coluna.chave) ? linha[coluna.chave] : null, coluna.formato)))),
    total: linhas.length,
  };
}

function lerTabelaGuardada(tabela: unknown): TabelaCompacta | undefined {
  if (!ehObjeto(tabela) || !Array.isArray(tabela.rotulos) || !Array.isArray(tabela.linhas)) return undefined;
  const textos = (lista: unknown): lista is string[] => Array.isArray(lista) && lista.every((item) => typeof item === "string");
  if (!textos(tabela.rotulos) || !tabela.linhas.every(textos) || typeof tabela.total !== "number") return undefined;
  return { rotulos: tabela.rotulos, linhas: tabela.linhas.slice(0, maximoLinhasTabelaChat), total: tabela.total };
}

function lerMensagemGuardada(mensagem: unknown): MensagemChat[] {
  if (!ehObjeto(mensagem) || typeof mensagem.texto !== "string") return [];
  if (mensagem.tipo !== "usuario" && mensagem.tipo !== "assistente") return [];
  const tabela = lerTabelaGuardada(mensagem.tabela);
  return [{ tipo: mensagem.tipo, texto: mensagem.texto, ...(mensagem.erro === true ? { erro: true } : {}), ...(tabela ? { tabela } : {}) }];
}

// O texto guardado na aba pode estar cortado, ser de outra versão do painel ou ter sido mexido à mão:
// o que não tiver o formato esperado é descartado em vez de quebrar a tela.
export function lerConversaGuardada(texto: string | null): ConversaChat {
  if (!texto) return conversaVazia;
  try {
    const guardada: unknown = JSON.parse(texto);
    if (!ehObjeto(guardada) || !Array.isArray(guardada.mensagens)) return conversaVazia;
    return {
      mensagens: guardada.mensagens.flatMap(lerMensagemGuardada).slice(-maximoMensagensGuardadas),
      rascunho: typeof guardada.rascunho === "string" ? guardada.rascunho.slice(0, tamanhoMaximoPergunta) : "",
    };
  } catch {
    return conversaVazia;
  }
}

export function acrescentarMensagem(conversa: ConversaChat, mensagem: MensagemChat): ConversaChat {
  return { ...conversa, mensagens: [...conversa.mensagens, mensagem].slice(-maximoMensagensGuardadas) };
}

// A conversa vive no sessionStorage: sobrevive à recarga e some com a aba. A chave leva o usuário para quem
// entrar depois na mesma aba não ler a conversa de quem saiu; com usuário conhecido, as outras chaves são
// apagadas na leitura. Sem usuário (o esqueleto que aparece antes da configuração) nada é apagado.
const prefixoChave = "apo.chat-assistente.";
const ouvintes = new Set<() => void>();
// Uma leitura por chave: o React compara o que a leitura devolve e precisa receber o mesmo objeto até a conversa mudar.
const conversasLidas = new Map<string, ConversaChat>();

const chaveDaConversa = (idUsuario: string | null) => `${prefixoChave}${idUsuario ?? "aba"}`;

// Navegador com armazenamento bloqueado lança ao tocar em sessionStorage; a conversa fica só na memória.
function armazenamentoDaAba(): Storage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

function chavesGuardadas(aba: Storage | null): string[] {
  return Object.keys(aba ?? {}).filter((nome) => nome.startsWith(prefixoChave));
}

export function lerConversaDaAba(idUsuario: string | null): ConversaChat {
  const chave = chaveDaConversa(idUsuario);
  const lida = conversasLidas.get(chave);
  if (lida) return lida;
  let conversa = conversaVazia;
  try {
    const aba = armazenamentoDaAba();
    if (idUsuario) chavesGuardadas(aba).filter((nome) => nome !== chave).forEach((nome) => aba?.removeItem(nome));
    conversa = lerConversaGuardada(aba?.getItem(chave) ?? null);
  } catch {
    conversa = conversaVazia;
  }
  conversasLidas.set(chave, conversa);
  return conversa;
}

export function gravarConversaDaAba(idUsuario: string | null, conversa: ConversaChat): void {
  const chave = chaveDaConversa(idUsuario);
  conversasLidas.set(chave, conversa);
  try {
    armazenamentoDaAba()?.setItem(chave, JSON.stringify(conversa));
  } catch {
    // Cota cheia ou armazenamento bloqueado: a conversa segue na memória desta página.
  }
  ouvintes.forEach((avisar) => avisar());
}

export function apagarConversaDaAba(): void {
  conversasLidas.clear();
  try {
    const aba = armazenamentoDaAba();
    chavesGuardadas(aba).forEach((nome) => aba?.removeItem(nome));
  } catch {
    // Sem armazenamento não há o que apagar.
  }
  ouvintes.forEach((avisar) => avisar());
}

export function assinarConversaDaAba(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte);
  return () => ouvintes.delete(ouvinte);
}
