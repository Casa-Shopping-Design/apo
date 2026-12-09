import "server-only";
import { cache } from "react";
import { criarClienteServidor } from "@/lib/supabase/servidor";

// getClaims valida o JWT. O perfil sai de app.perfil_atual, a mesma função que o RLS usa, que lê
// app_metadata ou a tabela de vínculo. Nunca user_metadata. Falha de leitura devolve nulo, que nenhuma
// regra de tela aceita. O cache vale só para a requisição: a tela e as abas da obra leem o perfil uma vez.
export const lerPerfilAtual = cache(async (): Promise<string | null> => {
  const supabase = await criarClienteServidor();
  const { data: sessao } = await supabase.auth.getClaims();
  if (!sessao?.claims?.sub) return null;
  const { data, error } = await supabase.schema("app").rpc("perfil_atual");
  if (error) return null;
  return typeof data === "string" ? data : null;
});

// Finalidade do cliente ativo (cliente, demo ou teste). O RLS de app.tenant deixa ler só a linha do tenant da
// sessão. Falha de leitura devolve nulo, tratado como cliente real.
export const lerFinalidadeTenant = cache(async (): Promise<string | null> => {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.schema("app").from("tenant").select("finalidade").maybeSingle<{ finalidade: string }>();
  if (error) return null;
  return data?.finalidade ?? null;
});
