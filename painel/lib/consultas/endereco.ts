import "server-only";
import { createClient } from "@supabase/supabase-js";
import { lerConfiguracaoSupabase } from "@/lib/supabase/configuracao";

const limiteConsultaMs = 2000;
const tamanhoMaximoNome = 120;

// A tela de entrar não tem usuário: chama como anônimo public.nome_cliente_do_endereco, que devolve só a razão
// social de cliente ativo. Endereço desconhecido, banco fora do ar e demora devolvem null, e a tela abre sem nome.
export async function lerNomeClienteDoEndereco(rotulo: string): Promise<string | null> {
  try {
    const { url, chavePublica } = lerConfiguracaoSupabase();
    const supabase = createClient(url, chavePublica, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data, error } = await supabase
      .rpc("nome_cliente_do_endereco", { p_subdominio: rotulo })
      .abortSignal(AbortSignal.timeout(limiteConsultaMs));
    if (error || typeof data !== "string") return null;
    const nome = data.trim().slice(0, tamanhoMaximoNome);
    return nome === "" ? null : nome;
  } catch {
    return null;
  }
}
