import type { ErrorEvent } from "@sentry/nextjs";

const cabecalhosSensiveis = ["cookie", "authorization", "x-supabase-auth"];

// O CRM não assina o disparo: o token dele vem no caminho da URL (app/api/origem/crm/[chave]) e valeria como
// credencial para quem lesse o evento no Sentry.
const caminhoComChave = /(\/api\/origem\/crm\/)[^/?#\s"'<>]+/g;
const rotasDeOrigem = "/api/origem/";
const taxaDeAmostragem = 0.2;
const profundidadeMaxima = 12;

function ehObjetoSimples(valor: object): boolean {
  const prototipo = Object.getPrototypeOf(valor);
  return Array.isArray(valor) || prototipo === Object.prototype || prototipo === null;
}

// Troca o token pelo nome do parâmetro em todo texto do valor, no lugar: URL da requisição, nome da transação,
// breadcrumb, atributo de trecho, mensagem de erro. sdkProcessingMetadata não é enviado e guarda objetos do SDK.
// O(tamanho do evento).
export function ocultarChaveDaOrigem<T>(valor: T, profundidade = 0): T {
  if (typeof valor === "string") return valor.replace(caminhoComChave, "$1[chave]") as T;
  if (typeof valor !== "object" || valor === null || profundidade > profundidadeMaxima || !ehObjetoSimples(valor)) return valor;
  const campos = valor as Record<string, unknown>;
  for (const nome of Object.keys(campos)) {
    if (nome !== "sdkProcessingMetadata") campos[nome] = ocultarChaveDaOrigem(campos[nome], profundidade + 1);
  }
  return valor;
}

type ContextoAmostragem = {
  name: string;
  attributes?: Record<string, unknown>;
  normalizedRequest?: { url?: string };
  inheritOrSampleWith: (taxa: number) => number;
};

// Requisição das rotas de origem não vira trecho: o caminho leva o token do CRM, e um evento por disparo de
// webhook não ajuda a achar erro do painel. As demais seguem a decisão de quem iniciou o rastro, ou a taxa.
export function amostrarRastro(contexto: ContextoAmostragem): number {
  const textos = [contexto.name, contexto.normalizedRequest?.url, ...Object.values(contexto.attributes ?? {})];
  if (textos.some((texto) => typeof texto === "string" && texto.includes(rotasDeOrigem))) return 0;
  return contexto.inheritOrSampleWith(taxaDeAmostragem);
}

// Usuário vai ao Sentry só pelo UUID. E-mail, nome, IP, cookie, token de sessão e token do webhook do CRM
// ficam de fora, mesmo que alguma integração do SDK os preencha.
export function removerDadosPessoais(evento: ErrorEvent): ErrorEvent {
  if (evento.user) {
    delete evento.user.email;
    delete evento.user.username;
    delete evento.user.ip_address;
  }
  if (evento.request) {
    delete evento.request.cookies;
    const cabecalhos = evento.request.headers;
    if (cabecalhos) {
      for (const nome of Object.keys(cabecalhos)) {
        if (cabecalhosSensiveis.includes(nome.toLowerCase())) delete cabecalhos[nome];
      }
    }
  }
  return ocultarChaveDaOrigem(evento);
}

// O SDK coleta cabeçalho, cookie, corpo, query e variável local por padrão. Aqui entra só o que ajuda
// a achar o erro: o id_requisicao e o navegador. Corpo e variável local podem carregar nome de comprador.
export const coletaDeDados = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: { allow: ["x-id-requisicao", "user-agent"] }, response: false },
  httpBodies: [],
  urlQueryParams: false,
  databaseQueryData: false,
  stackFrameVariables: false,
  genAI: { inputs: false, outputs: false },
};
