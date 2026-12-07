import "server-only";
import { createClient } from "@supabase/supabase-js";
import { lerConfiguracaoSupabase } from "./configuracao";

// Único ponto do painel com a chave de serviço, que passa por cima do RLS. Ela só cria a conta no Auth e manda o
// e-mail do convite, depois que app.convidar_usuario gravou o convite com o JWT do diretor. Para conta ainda sem
// senha o Auth manda o e-mail de novo; para conta com senha responde conta_existente e não manda nada. O cliente
// não sai deste arquivo e não guarda sessão.
export type ResultadoConvite = "enviado" | "conta_existente" | "limite_envio" | "indisponivel" | "sem_chave";

function chaveServico(): string | null {
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return chave ? chave : null;
}

export async function enviarConvite(email: string): Promise<{ resultado: ResultadoConvite; codigo: string | null }> {
  const chave = chaveServico();
  if (!chave) return { resultado: "sem_chave", codigo: null };
  const { url } = lerConfiguracaoSupabase();
  const administrador = createClient(url, chave, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error } = await administrador.auth.admin.inviteUserByEmail(email);
  if (!error) return { resultado: "enviado", codigo: null };
  const codigo = error.code ?? String(error.status ?? "");
  if (codigo === "email_exists" || codigo === "user_already_exists") return { resultado: "conta_existente", codigo };
  if (codigo === "over_email_send_rate_limit" || error.status === 429) return { resultado: "limite_envio", codigo };
  return { resultado: "indisponivel", codigo };
}
