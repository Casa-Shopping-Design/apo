import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { NextRequest, NextResponse } from "next/server";
import { subdominioValido } from "../endereco-cliente";
import { lerConfiguracaoSupabase, opcoesCookieSessao } from "./configuracao";
import { perfilOperador, sessaoExigeSegundoFator } from "./nivel-acesso";

type CookieRenovado = { name: string; value: string; options: Parameters<NextResponse["cookies"]["set"]>[2] };

export type NivelSessao = {
  usuarioId: string | null;
  perfil: string | null;
  perfilLido: boolean;
  exigeSegundoFator: boolean | null;
  aal: string | null;
  temFator: boolean;
  // Subdomínio do cliente ativo, do claim que o hook grava em app_metadata (0056). Nulo com o hook desligado.
  subdominio: string | null;
};

type VinculoSessao = Pick<NivelSessao, "perfil" | "perfilLido" | "exigeSegundoFator">;

export type SessaoRenovada = NivelSessao & {
  cookiesRenovados: CookieRenovado[];
  cabecalhosSemCache: Record<string, string>;
};

// Lê sub, perfil, exigência do segundo fator e aal do JWT validado por getClaims. listFactors chama o Auth,
// então só roda para quem ainda precisa do segundo fator; nos outros casos a resposta não muda o destino.
// O claim fica velho até o JWT vencer: quem foi promovido a um perfil que exige o segundo fator passaria sem
// ele e veria todas as telas vazias. Com conferirNoBanco (o layout, não o proxy), quem está em aal1 e cujo
// claim diz que não exige pergunta ao banco, que é quem o RLS usa.
export async function lerNivelSessao(supabase: SupabaseClient, conferirNoBanco = false): Promise<NivelSessao> {
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  const usuarioId = claims?.sub ?? null;
  const aal = typeof claims?.aal === "string" ? claims.aal : null;
  const appMetadata = claims?.app_metadata as { perfil?: unknown; exige_segundo_fator?: unknown; subdominio?: unknown } | undefined;
  const subdominio = usuarioId !== null && subdominioValido(appMetadata?.subdominio) ? appMetadata.subdominio : null;
  let vinculo = await lerVinculo(supabase, usuarioId, appMetadata);
  if (
    conferirNoBanco &&
    usuarioId !== null &&
    aal !== "aal2" &&
    !sessaoExigeSegundoFator(vinculo.perfil, vinculo.perfilLido, vinculo.exigeSegundoFator)
  ) {
    vinculo = await conferirVinculoNoBanco(supabase, vinculo);
  }
  const { perfil, perfilLido, exigeSegundoFator } = vinculo;

  const precisaConsultarFator =
    usuarioId !== null && sessaoExigeSegundoFator(perfil, perfilLido, exigeSegundoFator) && aal !== "aal2";
  const temFator = precisaConsultarFator ? await temFatorVerificado(supabase) : false;
  return { usuarioId, perfil, perfilLido, exigeSegundoFator, aal, temFator, subdominio };
}

// Os claims vêm do hook app.claims_jwt. Com o hook desligado o JWT chega sem perfil, e quem responde é
// app.perfil_atual e app.exige_segundo_fator, as funções que o RLS usa. As consultas só rodam quando o claim
// falta. Quem não tem vínculo nenhum pode ser o operador da plataforma, que mora em app.operador_plataforma:
// essa consulta só roda nesse caso, então diretor e demais perfis não pagam por ela.
async function lerVinculo(
  supabase: SupabaseClient,
  usuarioId: string | null,
  appMetadata: { perfil?: unknown; exige_segundo_fator?: unknown } | undefined,
): Promise<VinculoSessao> {
  const perfilClaim = appMetadata?.perfil;
  const exigeClaim = appMetadata?.exige_segundo_fator;
  if (typeof perfilClaim === "string" && perfilClaim !== "") {
    return { perfil: perfilClaim, perfilLido: true, exigeSegundoFator: typeof exigeClaim === "boolean" ? exigeClaim : null };
  }
  if (usuarioId === null) return { perfil: null, perfilLido: true, exigeSegundoFator: null };

  const { data, error } = await supabase.schema("app").rpc("perfil_atual");
  if (error) return { perfil: null, perfilLido: false, exigeSegundoFator: null };
  if (typeof data === "string" && data !== "") {
    // Exigência que o banco não respondeu cai na regra por perfil, que é o que valia antes da 0049.
    const exigencia = await supabase.schema("app").rpc("exige_segundo_fator");
    const exigeSegundoFator = !exigencia.error && typeof exigencia.data === "boolean" ? exigencia.data : null;
    return { perfil: data, perfilLido: true, exigeSegundoFator };
  }

  const operador = await supabase.schema("app").rpc("e_operador");
  if (operador.error) return { perfil: null, perfilLido: false, exigeSegundoFator: null };
  return { perfil: operador.data === true ? perfilOperador : null, perfilLido: true, exigeSegundoFator: null };
}

// Perfil e exigência vigentes no banco, para o claim que ficou velho. Erro em qualquer das duas consultas
// marca o perfil como não lido, e a barreira fecha. Banco sem perfil (vínculo removido) mantém o do claim.
async function conferirVinculoNoBanco(supabase: SupabaseClient, claim: VinculoSessao): Promise<VinculoSessao> {
  const [perfilBanco, exigenciaBanco] = await Promise.all([
    supabase.schema("app").rpc("perfil_atual"),
    supabase.schema("app").rpc("exige_segundo_fator"),
  ]);
  if (perfilBanco.error || exigenciaBanco.error) return { perfil: null, perfilLido: false, exigeSegundoFator: null };
  const perfil = typeof perfilBanco.data === "string" && perfilBanco.data !== "" ? perfilBanco.data : claim.perfil;
  const exigeSegundoFator = typeof exigenciaBanco.data === "boolean" ? exigenciaBanco.data : null;
  return { perfil, perfilLido: true, exigeSegundoFator };
}

// Sem resposta do Auth, assume que há fator: manda verificar em vez de abrir o cadastro de outro aparelho.
async function temFatorVerificado(supabase: SupabaseClient): Promise<boolean> {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error || !data) return true;
  return data.totp.length > 0;
}

// Cookies da sessão do Auth: o token, os pedaços .0, .1 quando ele é grande e o verificador do PKCE.
export const padraoCookieSessao = /^sb-.+-auth-token(-code-verifier)?(\.\d+)?$/;

// Só o token conta como sinal de que a pessoa já entrou neste navegador; o verificador do PKCE existe sem sessão.
const padraoCookieToken = /^sb-.+-auth-token(\.\d+)?$/;

export function temCookieSessao(nomesCookies: string[]): boolean {
  return nomesCookies.some((nome) => padraoCookieToken.test(nome));
}

export function apagarCookiesSessao(nomesCookies: string[]): CookieRenovado[] {
  return nomesCookies
    .filter((nome) => padraoCookieSessao.test(nome))
    .map((name) => ({ name, value: "", options: { ...opcoesCookieSessao, maxAge: 0 } }));
}

// getClaims só confere a assinatura, e o JWT de quem foi bloqueado ou excluído segue válido até vencer. Na
// entrada o proxy pergunta ao Auth antes de mandar a pessoa ao painel; sem isso o layout, que usa getUser,
// devolve para /entrar e o proxy para /, em laço. Recusada, a sessão sai dos cookies e a tela de entrada abre.
// Devolve null quando o Auth confirma. Falha de rede ou 5xx do Auth não prova que a sessão é inválida: a
// requisição segue sem usuário (lista vazia) e os cookies ficam, para a pessoa não refazer senha e segundo fator.
export async function conferirSessaoNoAuth(supabase: SupabaseClient, nomesCookies: string[]): Promise<CookieRenovado[] | null> {
  const { data, error } = await supabase.auth.getUser();
  if (!error && data.user) return null;
  const status = error?.status;
  const recusada = !error || (typeof status === "number" && status >= 400 && status < 500 && status !== 429);
  return recusada ? apagarCookiesSessao(nomesCookies) : [];
}

// Renova o token vencido antes de a página renderizar. getClaims valida a assinatura do JWT;
// aqui só decide redirecionamento, a autorização de dado fica no RLS e em cada rota.
export async function renovarSessao(request: NextRequest, conferirNoAuth = false): Promise<SessaoRenovada> {
  const sessao: SessaoRenovada = {
    usuarioId: null,
    perfil: null,
    perfilLido: true,
    exigeSegundoFator: null,
    aal: null,
    temFator: false,
    subdominio: null,
    cookiesRenovados: [],
    cabecalhosSemCache: {},
  };

  const supabase = criarClienteDaRequisicao(request, sessao);
  Object.assign(sessao, await lerNivelSessao(supabase));
  if (conferirNoAuth && sessao.usuarioId) {
    const cookiesApagados = await conferirSessaoNoAuth(supabase, request.cookies.getAll().map((cookie) => cookie.name));
    if (cookiesApagados) {
      Object.assign(sessao, { usuarioId: null, perfil: null, exigeSegundoFator: null, aal: null, temFator: false, subdominio: null });
      if (cookiesApagados.length > 0) sessao.cookiesRenovados = cookiesApagados;
    }
  }
  return sessao;
}

// O cookie novo entra na requisição, para a página já ler o token renovado, e fica guardado para a resposta.
// Gravação posterior do mesmo cookie substitui a anterior: a troca pelo endereço renova depois da primeira leitura.
function criarClienteDaRequisicao(request: NextRequest, sessao: SessaoRenovada): SupabaseClient {
  const { url, chavePublica } = lerConfiguracaoSupabase();
  return createServerClient(url, chavePublica, {
    cookieOptions: opcoesCookieSessao,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesParaGravar, cabecalhos) {
        cookiesParaGravar.forEach(({ name, value }) => request.cookies.set(name, value));
        const nomesNovos = new Set(cookiesParaGravar.map((cookie) => cookie.name));
        sessao.cookiesRenovados = [...sessao.cookiesRenovados.filter((cookie) => !nomesNovos.has(cookie.name)), ...cookiesParaGravar];
        sessao.cabecalhosSemCache = cabecalhos;
      },
    },
  });
}

// Só roda quando o endereço pedido e o claim divergem. app.escolher_tenant_do_endereco confere o vínculo vivo
// com o JWT de quem pede, e refreshSession troca o JWT por um que o hook já emite com o cliente do endereço.
// O claim relido precisa bater com o rótulo: com o hook desligado a troca se repetiria a cada requisição.
// Qualquer falha devolve false e a sessão fica como estava.
export async function trocarClienteDoEndereco(request: NextRequest, sessao: SessaoRenovada, rotulo: string): Promise<boolean> {
  const supabase = criarClienteDaRequisicao(request, sessao);
  const escolha = await supabase.schema("app").rpc("escolher_tenant_do_endereco", { p_subdominio: rotulo });
  if (escolha.error) return false;
  const renovacao = await supabase.auth.refreshSession();
  if (renovacao.error) return false;
  const nivel = await lerNivelSessao(supabase);
  if (nivel.usuarioId === null || nivel.subdominio !== rotulo) return false;
  Object.assign(sessao, nivel);
  return true;
}

// Resposta que grava cookie de sessão não pode ficar em cache de CDN, senão o token de um usuário vai para outro.
export function aplicarSessao(resposta: NextResponse, sessao: SessaoRenovada): NextResponse {
  sessao.cookiesRenovados.forEach(({ name, value, options }) => resposta.cookies.set(name, value, options));
  Object.entries(sessao.cabecalhosSemCache).forEach(([nome, valor]) => resposta.headers.set(nome, valor));
  return resposta;
}
