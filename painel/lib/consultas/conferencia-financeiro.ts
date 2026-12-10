import "server-only";
import { criarClienteServidor } from "@/lib/supabase/servidor";
import { ErroConsulta } from "@/lib/consultas/posicao";
import { numeroOuNulo } from "@/lib/consultas/resumo-origem";
import { colunasConciliacao, lerConciliacao, type Conciliacao } from "@/lib/conciliacao";
import {
  colunasConferenciaFinanceiro,
  colunasConferenciaTotal,
  lerObraConferencia,
  lerTotalConferencia,
  type ObraConferencia,
  type TotalTenantConferencia,
} from "@/lib/conferencia-financeiro";

// Linhas da última conciliação do tenant (0079); o RLS escolhe o tenant e exige diretor ou financeiro.
export async function buscarConciliacao(): Promise<Conciliacao | null> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase
    .schema("marts")
    .from("conciliacao_ultima")
    .select(colunasConciliacao)
    .order("camada")
    .order("verificacao");
  if (error) throw new ErroConsulta(error.code);
  return lerConciliacao(data as Record<string, unknown>[]);
}

export type CaixaEmpresa ={ empresaId: string; nome: string; competencia: string | null; caixaEquivalentes: number | null };

// Uma linha por obra; o RLS do usuário escolhe tenant e obras. A tela confere o perfil antes de chamar.
export async function listarConferenciaFinanceiro(): Promise<ObraConferencia[]> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase
    .schema("marts")
    .from("conferencia_financeiro")
    .select(colunasConferenciaFinanceiro)
    .order("obra");
  if (error) throw new ErroConsulta(error.code);
  return (data as Record<string, unknown>[]).map(lerObraConferencia);
}

// Uma linha por tenant: títulos distintos e o que está fora das obras. O RLS escolhe o tenant.
export async function buscarTotalConferencia(): Promise<TotalTenantConferencia> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase
    .schema("marts")
    .from("conferencia_financeiro_total")
    .select(colunasConferenciaTotal)
    .maybeSingle();
  if (error) throw new ErroConsulta(error.code);
  return lerTotalConferencia(data as Record<string, unknown> | null);
}

// Caixa do balancete por empresa, no último mês carregado; empresa sem contabilidade fica fora.
export async function listarCaixaEmpresas(): Promise<CaixaEmpresa[]> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase
    .schema("marts")
    .from("empresa_resumo")
    .select("empresa_id, nome, ultima_competencia, caixa_equivalentes")
    .not("ultima_competencia", "is", null)
    .order("nome");
  if (error) throw new ErroConsulta(error.code);
  return (data as Record<string, unknown>[]).map((linha) => ({
    empresaId: String(linha.empresa_id),
    nome: String(linha.nome ?? ""),
    competencia: linha.ultima_competencia ? String(linha.ultima_competencia) : null,
    caixaEquivalentes: numeroOuNulo(linha.caixa_equivalentes),
  }));
}
