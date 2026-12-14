import "server-only";
import { criarClienteServidor } from "@/lib/supabase/servidor";
import { ErroConsulta } from "@/lib/consultas/posicao";
import {
  colunasEmpresaCaixa,
  lerDiaCaixa,
  lerEmpresaCaixa,
  lerMesConferencia,
  type DiaCaixa,
  type EmpresaCaixa,
  type FiltroCaixa,
  type MesConferencia,
} from "@/lib/caixa";

// O RLS (app.empresas_permitidas) decide quais empresas entram, aqui e nas duas funções abaixo.
export async function listarEmpresasCaixa(): Promise<EmpresaCaixa[]> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.schema("marts").from("caixa_empresa").select(colunasEmpresaCaixa).order("empresa");
  if (error) throw new ErroConsulta(error.code);
  return (data as Record<string, unknown>[]).map(lerEmpresaCaixa);
}

// Uma linha por dia; o período de no máximo 366 dias cabe no teto de linhas do PostgREST.
export async function listarDiasCaixa(filtro: FiltroCaixa): Promise<DiaCaixa[]> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase
    .schema("marts")
    .rpc("caixa_periodo", { p_empresa: filtro.empresaId, p_inicio: filtro.de, p_fim: filtro.ate })
    .order("dia");
  if (error) throw new ErroConsulta(error.code);
  return ((data ?? []) as Record<string, unknown>[]).map(lerDiaCaixa);
}

export async function listarConferenciaCaixa(empresaId: string | null): Promise<MesConferencia[]> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase
    .schema("marts")
    .rpc("caixa_conferencia", { p_empresa: empresaId })
    .order("competencia", { ascending: false })
    .limit(12);
  if (error) throw new ErroConsulta(error.code);
  return ((data ?? []) as Record<string, unknown>[]).map(lerMesConferencia);
}
