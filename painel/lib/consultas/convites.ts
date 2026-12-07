import "server-only";
import { criarClienteServidor } from "@/lib/supabase/servidor";

export type ConviteRecebido = { tenantId: string; razaoSocial: string; perfil: string; expiraEm: string | null };

// app.listar_meus_convites devolve só convites vivos para o e-mail confirmado de quem entrou. Falha na leitura
// esconde a faixa em vez de derrubar a página: o convite continua lá na próxima tela.
export async function listarMeusConvites(): Promise<ConviteRecebido[]> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.schema("app").rpc("listar_meus_convites");
  if (error || !Array.isArray(data)) return [];
  return (data as Record<string, unknown>[]).map((linha) => ({
    tenantId: String(linha.tenant_id),
    razaoSocial: String(linha.razao_social ?? ""),
    perfil: String(linha.perfil ?? ""),
    expiraEm: typeof linha.expira_em === "string" ? linha.expira_em : null,
  }));
}
