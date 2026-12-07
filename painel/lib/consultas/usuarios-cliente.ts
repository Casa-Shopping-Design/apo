import "server-only";
import { ErroConsulta } from "@/lib/consultas/posicao";
import { criarClienteServidor } from "@/lib/supabase/servidor";
import { lerUsuarioCliente, type UsuarioCliente } from "@/lib/usuarios-cliente";

export type ObraCliente = { id: string; nome: string };

// app.listar_usuarios_cliente confere diretor e aal2 e devolve só o cliente ativo.
export async function listarUsuariosCliente(): Promise<UsuarioCliente[]> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.schema("app").rpc("listar_usuarios_cliente");
  if (error) throw new ErroConsulta(error.code);
  return ((data ?? []) as Record<string, unknown>[]).map(lerUsuarioCliente);
}

// O RLS de app.centro_custo entrega ao diretor todas as obras do cliente ativo, e só elas.
export async function listarObrasCliente(): Promise<ObraCliente[]> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.schema("app").from("centro_custo").select("id, nome").order("nome").limit(500);
  if (error) throw new ErroConsulta(error.code);
  return ((data ?? []) as Record<string, unknown>[]).map((linha) => ({ id: String(linha.id), nome: String(linha.nome ?? "") }));
}
