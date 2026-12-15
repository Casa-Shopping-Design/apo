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
import { hojeSaoPaulo } from "@/lib/periodo-filtro";
import {
  colunasPendencia,
  colunasResumoConciliacao,
  diasDaFaixa,
  lerPendencia,
  lerResumoConciliacao,
  pendenciasPorPagina,
  type FiltroPendencias,
  type PendenciaExtrato,
  type ResumoConciliacaoEmpresa,
} from "@/lib/pendencias-extrato";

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

export async function listarResumoConciliacao(): Promise<ResumoConciliacaoEmpresa[]> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.schema("marts").from("extrato_conciliacao_empresa").select(colunasResumoConciliacao).order("empresa");
  if (error) throw new ErroConsulta(error.code);
  return (data as Record<string, unknown>[]).map(lerResumoConciliacao);
}

// Uma página por vez, a mais antiga primeiro, com o total para a paginação.
export async function listarPendencias(filtro: FiltroPendencias): Promise<{ linhas: PendenciaExtrato[]; total: number }> {
  const supabase = await criarClienteServidor();
  let consulta = supabase.schema("marts").from("extrato_pendente").select(colunasPendencia, { count: "exact" });
  if (filtro.empresaId) consulta = consulta.eq("empresa_id", filtro.empresaId);
  if (filtro.faixa) {
    const { de, ate } = diasDaFaixa(filtro.faixa, hojeSaoPaulo(new Date()));
    if (ate) consulta = consulta.lte("dia", ate);
    if (de) consulta = consulta.gte("dia", de);
  }
  const inicio = (filtro.pagina - 1) * pendenciasPorPagina;
  const { data, error, count } = await consulta
    .order("dia")
    .order("id_origem")
    .range(inicio, inicio + pendenciasPorPagina - 1);
  // Página além do fim (link antigo, ou o financeiro conciliou entre um clique e outro) volta vazia, não como erro.
  if (error?.code === "PGRST103") return { linhas: [], total: Math.max(count ?? 0, inicio + 1) };
  if (error) throw new ErroConsulta(error.code);
  return { linhas: ((data ?? []) as Record<string, unknown>[]).map(lerPendencia), total: count ?? 0 };
}
