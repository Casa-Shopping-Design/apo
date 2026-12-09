import { NextResponse, type NextRequest } from "next/server";
import { registrarEventoSessao } from "@/lib/auditoria";
import { lerIdRequisicao, lerIpCliente } from "@/lib/registro-requisicao";
import { cookieDefinirSenha } from "@/lib/senha";
import { criarClienteServidor } from "@/lib/supabase/servidor";
import { apagarCookiesSessao } from "@/lib/supabase/sessao";

// Só POST: um link ou imagem de outro site não consegue deslogar ninguém com um GET. getUser valida o token
// antes de registrar a saída na auditoria; quem já não tem sessão só é mandado para a entrada.
export async function POST(request: NextRequest) {
  const supabase = await criarClienteServidor();
  const { data: dadosUsuario } = await supabase.auth.getUser();
  if (dadosUsuario.user) {
    await registrarEventoSessao(supabase, "saida", lerIpCliente(request.headers), lerIdRequisicao(request.headers));
  }
  const { error: erroSaida } = await supabase.auth.signOut();
  const resposta = NextResponse.redirect(new URL("/entrar", request.url), { status: 303 });
  // Auth fora do ar ou rede caída: o signOut não limpou os cookies, e a pessoa voltaria logada.
  if (erroSaida) {
    apagarCookiesSessao(request.cookies.getAll().map((cookie) => cookie.name)).forEach(({ name, value, options }) =>
      resposta.cookies.set(name, value, options),
    );
  }
  // A marca do link de senha não passa para quem entrar depois no mesmo navegador.
  resposta.cookies.delete(cookieDefinirSenha);
  return resposta;
}
