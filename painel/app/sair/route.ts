import { NextResponse, type NextRequest } from "next/server";
import { registrarEventoSessao } from "@/lib/auditoria";
import { mensagens } from "@/lib/mensagens";
import { requisicaoDeOutraOrigem } from "@/lib/origem-requisicao";
import { lerIdRequisicao, lerIpCliente } from "@/lib/registro-requisicao";
import { cookieDefinirSenha } from "@/lib/senha";
import { criarClienteServidor } from "@/lib/supabase/servidor";
import { apagarCookiesSessao } from "@/lib/supabase/sessao";

// Só POST: um link ou imagem de outro site não consegue deslogar ninguém com um GET. getUser valida o token
// antes de registrar a saída na auditoria; quem já não tem sessão só é mandado para a entrada. O POST disparado
// do endereço de outro cliente é recusado antes de tocar na sessão.
export async function POST(request: NextRequest) {
  if (requisicaoDeOutraOrigem(request)) {
    return NextResponse.json({ ok: false, erro: mensagens.paginas.origemRecusada }, { status: 403 });
  }
  const supabase = await criarClienteServidor();
  const { data: dadosUsuario } = await supabase.auth.getUser();
  if (dadosUsuario.user) {
    await registrarEventoSessao(supabase, "saida", lerIpCliente(request.headers), lerIdRequisicao(request.headers));
  }
  // Só esta sessão: quem usa o painel em dois aparelhos, ou no endereço de dois clientes, não cai nos outros.
  // Derrubar todas é a ação "Encerrar sessões" da auditoria.
  const { error: erroSaida } = await supabase.auth.signOut({ scope: "local" });
  // Location relativo: fora da Vercel request.url traz o endereço em que o servidor escuta, e o redirecionamento
  // absoluto tiraria a pessoa do endereço do cliente.
  const resposta = new NextResponse(null, { status: 303, headers: { location: "/entrar" } });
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
