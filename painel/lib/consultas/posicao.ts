import "server-only";
import { criarClienteServidor } from "@/lib/supabase/servidor";
import type { EmpresaCadastro, EmpresaDaObra } from "@/lib/visao-geral";

// Colunas de marts.posicao_financeira_obra (migrations 0005 e 0007). Tipo escrito à mão até a geração automática.
export type PosicaoObra = {
  tenant_id: string;
  centro_custo_id: string;
  obra: string;
  recebido_direto: number;
  recebido_repasse: number;
  a_receber_direto: number;
  a_receber_repasse: number;
  vencido_direto: number;
  repasse_atrasado: number;
  estoque_a_vender: number;
  pago: number;
  a_pagar: number;
  custo_orcado: number;
  custo_a_incorrer: number;
  estouro_orcamento: number;
  caixa_atual: number;
  exposicao_maxima: number;
  resultado_contratado: number;
  resultado_projetado: number;
  vgv_vendido: number;
  vgv_total: number;
  // Fração de 0 a 1; nula quando a obra não tem unidade com preço.
  pct_vgv_vendido: number | null;
};

export type ValoresVgv = Pick<PosicaoObra, "vgv_total" | "vgv_vendido" | "estoque_a_vender" | "pct_vgv_vendido">;

export class ErroConsulta extends Error {}

// Uma linha por obra liberada ao usuário; o RLS filtra, a consulta não repete o filtro. A lista é somada na
// tela, então resposta cortada pelo teto da API vira erro em vez de soma pela metade.
export async function listarPosicaoObras(): Promise<PosicaoObra[]> {
  const supabase = await criarClienteServidor();
  const { data, error, count } = await supabase
    .schema("marts")
    .from("posicao_financeira_obra")
    .select("*", { count: "exact" })
    .order("obra");
  if (error) throw new ErroConsulta(error.code);
  const linhas = data as PosicaoObra[];
  if (count !== null && linhas.length < count) throw new ErroConsulta("leitura_incompleta");
  return linhas;
}

// Obra de outro tenant ou fora das obras do usuário volta nula pelo RLS, igual a uma obra que não existe.
export async function buscarPosicaoObra(centroCustoId: string): Promise<PosicaoObra | null> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase
    .schema("marts")
    .from("posicao_financeira_obra")
    .select("*")
    .eq("centro_custo_id", centroCustoId)
    .maybeSingle<PosicaoObra>();
  if (error) throw new ErroConsulta(error.code);
  return data;
}

// Empresa de cada obra pelo cadastro do ERP (cost-centers.idCompany) e o nome das empresas que o perfil lê.
// Duas consultas pequenas em paralelo; o RLS esconde a empresa de quem não vê todas as obras dela, e a obra
// fica sem seção de empresa na tela.
export async function listarEmpresasDasObras(): Promise<{ vinculos: EmpresaDaObra[]; empresas: EmpresaCadastro[] }> {
  const supabase = await criarClienteServidor();
  const [centros, empresas] = await Promise.all([
    supabase.schema("app").from("centro_custo").select("id, empresa_id"),
    supabase.schema("app").from("empresa").select("id, id_origem, nome, nome_fantasia"),
  ]);
  if (centros.error) throw new ErroConsulta(centros.error.code);
  if (empresas.error) throw new ErroConsulta(empresas.error.code);
  return {
    vinculos: (centros.data as { id: string; empresa_id: number | null }[]).map((linha) => ({
      centroCustoId: linha.id,
      empresaId: linha.empresa_id,
    })),
    empresas: (empresas.data as { id: string; id_origem: number; nome: string; nome_fantasia: string | null }[]).map((linha) => ({
      id: linha.id,
      idOrigem: linha.id_origem,
      nome: linha.nome,
      nomeFantasia: linha.nome_fantasia,
    })),
  };
}
