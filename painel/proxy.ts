import { NextResponse, type NextRequest } from "next/server";
import { origemDesafioAtiva } from "@/lib/desafio-entrada";
import {
  cabecalhoOrigemPedida,
  caminhoConfereEndereco,
  caminhoEnderecoErrado,
  decidirEndereco,
  lerDominioBase,
  subdominioDoHost,
} from "@/lib/endereco-cliente";
import { caminhoManutencao, decidirManutencao, manutencaoLigada } from "@/lib/manutencao";
import { mensagens } from "@/lib/mensagens";
import { caminhosAcesso, decidirDestino } from "@/lib/supabase/nivel-acesso";
import { aplicarSessao, renovarSessao, temCookieSessao, trocarClienteDoEndereco, type SessaoRenovada } from "@/lib/supabase/sessao";
import { montarPoliticaConteudo } from "@/lib/politica-conteudo";
import { avisoSessaoExpirada, montarVolta } from "@/lib/volta-entrada";

// Tempo sugerido ao navegador e ao monitor antes de tentar de novo durante a manutenção, em segundos.
const novaTentativaManutencao = "300";

// Host que o navegador pediu. Depois de uma Server Action com redirect, o Next busca a página de destino por
// dentro, pelo endereço em que o servidor escuta, e o host original só chega em x-forwarded-host; por isso ele
// vem primeiro. O valor pode ser escrito por quem chama, e não faz mal: o host só é comparado com o claim
// assinado. Forjá-lo pula ou provoca a conferência do endereço para a própria requisição, e o dado devolvido
// continua sendo o do cliente do JWT, porque quem decide acesso é o RLS.
function hostPedido(request: NextRequest): string {
  const encaminhado = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  return encaminhado || request.headers.get("host") || request.nextUrl.host;
}

// A página lê o nonce da CSP e o id da requisição destes cabeçalhos. O caminho vai em x-caminho porque o layout
// não enxerga a URL e precisa dele para registrar a entrada no monitor; a origem pedida serve para as páginas
// montarem o link do endereço de cada cliente. O proxy sobrescreve o que vier de fora.
function cabecalhosPagina(request: NextRequest, idRequisicao: string, nonce: string, politicaConteudo: string): Headers {
  const cabecalhos = new Headers(request.headers);
  cabecalhos.set("x-id-requisicao", idRequisicao);
  cabecalhos.set("x-nonce", nonce);
  cabecalhos.set("x-caminho", request.nextUrl.pathname);
  cabecalhos.set(cabecalhoOrigemPedida, `${request.nextUrl.protocol}//${hostPedido(request)}`);
  cabecalhos.set("content-security-policy", politicaConteudo);
  return cabecalhos;
}

// Quem ainda deve o segundo fator não troca de cliente, como na troca pelo menu: a conferência do endereço
// espera a barreira ser cumprida.
function barreiraCumprida(sessao: SessaoRenovada): boolean {
  return sessao.usuarioId !== null && decidirDestino({ ...sessao, caminho: "/" }) === "liberado";
}

// Quem já tinha entrado neste navegador volta para a tela em que estava; quem nunca entrou não vê aviso.
function enderecoEntrar(request: NextRequest, tinhaSessao: boolean): URL {
  const endereco = new URL(caminhosAcesso.entrar, request.url);
  if (!tinhaSessao || request.method !== "GET") return endereco;
  endereco.searchParams.set("aviso", avisoSessaoExpirada);
  const volta = montarVolta(request.nextUrl.pathname, request.nextUrl.search);
  if (volta !== "/") endereco.searchParams.set("voltar", volta);
  return endereco;
}

// O proxy só redireciona. A checagem de verdade se repete no layout do painel e em cada rota.
export async function proxy(request: NextRequest) {
  const idRequisicao = crypto.randomUUID();
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const politicaConteudo = montarPoliticaConteudo(nonce, origemDesafioAtiva());
  const caminho = request.nextUrl.pathname;

  // Antes da sessão: durante a manutenção o painel não chama o Auth nem o banco.
  const manutencao = decidirManutencao(caminho, manutencaoLigada(process.env.MODO_MANUTENCAO));
  if (manutencao === "api") {
    const resposta = NextResponse.json({ ok: false, erro: mensagens.paginas.manutencaoApi }, { status: 503 });
    resposta.headers.set("retry-after", novaTentativaManutencao);
    resposta.headers.set("x-id-requisicao", idRequisicao);
    return resposta;
  }
  if (manutencao === "pagina") {
    const resposta = NextResponse.rewrite(new URL(caminhoManutencao, request.url), {
      status: 503,
      request: { headers: cabecalhosPagina(request, idRequisicao, nonce, politicaConteudo) },
    });
    resposta.headers.set("retry-after", novaTentativaManutencao);
    resposta.headers.set("content-security-policy", politicaConteudo);
    resposta.headers.set("x-id-requisicao", idRequisicao);
    return resposta;
  }

  // Lido antes da renovação, que apaga da requisição o cookie da sessão que o Auth recusou.
  const tinhaSessao = temCookieSessao(request.cookies.getAll().map((cookie) => cookie.name));
  const sessao = await renovarSessao(request, caminho === "/entrar");
  let destino = decidirDestino({ ...sessao, caminho });

  // Endereço de cliente com sessão de outro cliente. Host e claim iguais não custam ida ao banco. A troca só
  // vale para quem tem vínculo vivo com o cliente do endereço; o perfil lá pode exigir o segundo fator, então
  // o destino é decidido de novo com o JWT novo.
  const rotulo = subdominioDoHost(hostPedido(request), lerDominioBase());
  let enderecoRecusado = false;
  const endereco = decidirEndereco({ rotulo, subdominioClaim: sessao.subdominio, temSessao: sessao.usuarioId !== null });
  if (rotulo !== null && endereco === "trocar" && destino === "liberado" && caminhoConfereEndereco(caminho) && barreiraCumprida(sessao)) {
    enderecoRecusado = !(await trocarClienteDoEndereco(request, sessao, rotulo));
    if (!enderecoRecusado) destino = decidirDestino({ ...sessao, caminho });
  }

  let resposta: NextResponse;
  if (enderecoRecusado && caminho.startsWith("/api/")) {
    resposta = NextResponse.json({ ok: false, erro: mensagens.endereco.apiRecusada }, { status: 403 });
  } else if (enderecoRecusado) {
    // 303 para o POST de Server Action não ser repetido contra a página de aviso.
    const semCorpo = request.method === "GET" || request.method === "HEAD";
    resposta = NextResponse.redirect(new URL(caminhoEnderecoErrado, request.url), semCorpo ? 307 : 303);
  } else if (destino === "entrar") {
    resposta = NextResponse.redirect(enderecoEntrar(request, tinhaSessao));
  } else if (destino !== "liberado") {
    resposta = NextResponse.redirect(new URL(caminhosAcesso[destino], request.url));
  } else if (sessao.usuarioId && caminho === "/entrar") {
    resposta = NextResponse.redirect(new URL("/", request.url));
  } else {
    // Cabeçalhos montados depois da renovação, para a página já ler o cookie novo.
    resposta = NextResponse.next({ request: { headers: cabecalhosPagina(request, idRequisicao, nonce, politicaConteudo) } });
  }

  resposta.headers.set("content-security-policy", politicaConteudo);
  resposta.headers.set("x-id-requisicao", idRequisicao);
  return aplicarSessao(resposta, sessao);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|robots.txt).*)"],
};
