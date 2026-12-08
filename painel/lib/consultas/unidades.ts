import { idValido } from "@/lib/uuid";
import "server-only";
import { criarClienteServidor } from "@/lib/supabase/servidor";
import { ErroConsulta, type ValoresVgv } from "@/lib/consultas/posicao";
import { normalizarSituacao, type UnidadeMapa } from "@/lib/grade-unidades";
import { ErroPagina, lerEmPaginas } from "@/lib/paginar";
import type { UnidadesSemValor } from "@/lib/unidades-sem-preco";

export type ObraResumo = { id: string; nome: string };

// Endereço com id malformado não chega ao banco; para o usuário é o mesmo que obra sem permissão.
export function idObraValido(id: string): boolean {
  return idValido(id);
}

// Só as obras com unidade carregada (marts.unidades_por_obra, migration 0074): administrativo e terreno sem
// unidade abririam um mapa vazio e tirariam o atalho de quem tem uma obra só.
export async function listarObrasComUnidades(): Promise<ObraResumo[]> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase
    .schema("marts")
    .from("unidades_por_obra")
    .select("centro_custo_id, obra")
    .order("obra");
  if (error) throw new ErroConsulta(error.code);
  return (data as { centro_custo_id: string; obra: string }[]).map((linha) => ({ id: linha.centro_custo_id, nome: linha.obra }));
}

export async function buscarObra(centroCustoId: string): Promise<ObraResumo | null> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase
    .schema("app")
    .from("centro_custo")
    .select("id, nome")
    .eq("id", centroCustoId)
    .maybeSingle<ObraResumo>();
  if (error) throw new ErroConsulta(error.code);
  return data;
}

type LinhaMapa = Omit<UnidadeMapa, "situacao"> & { situacao: string | null };

const colunasMapa =
  "unidade_id, unidade, tipologia, area_privativa, situacao, valor, origem_valor, valor_m2, tabela, indice, indice_referencia, indice_valor";

// Teto de segurança da grade: dez páginas da API. Loteamento maior mostra as primeiras e avisa quantas faltam.
export const tetoUnidadesMapa = 10_000;

export type MapaLido = { unidades: UnidadeMapa[]; total: number };

// O índice por obra e o distinct on da view ficam no Postgres (migration 0004). A ordem termina no id da unidade
// para as páginas não repetirem nem pularem unidade com o mesmo nome.
export async function listarMapaUnidades(centroCustoId: string): Promise<MapaLido> {
  const supabase = await criarClienteServidor();
  try {
    const { linhas, total } = await lerEmPaginas<LinhaMapa>(
      (de, ate, contar) =>
        supabase
          .schema("marts")
          .from("mapa_unidades")
          .select(colunasMapa, contar ? { count: "exact" } : undefined)
          .eq("centro_custo_id", centroCustoId)
          .order("tipologia")
          .order("unidade")
          .order("unidade_id")
          .range(de, ate),
      tetoUnidadesMapa,
    );
    return { unidades: linhas.map((linha) => ({ ...linha, situacao: normalizarSituacao(linha.situacao) })), total };
  } catch (erro) {
    throw new ErroConsulta(erro instanceof ErroPagina ? erro.codigo : undefined);
  }
}

// VGV e estoque vêm prontos da posição financeira, com a mesma regra da visão geral
// (vendida pelo contrato; disponível, reservada e proposta a preço de hoje).
export async function buscarVgvObra(centroCustoId: string): Promise<ValoresVgv | null> {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase
    .schema("marts")
    .from("posicao_financeira_obra")
    .select("vgv_total, vgv_vendido, estoque_a_vender, pct_vgv_vendido")
    .eq("centro_custo_id", centroCustoId)
    .maybeSingle<ValoresVgv>();
  if (error) throw new ErroConsulta(error.code);
  return data;
}

// Uma linha por obra com pendência, contada no banco (marts.unidades_sem_preco_obra, migration 0074); obra
// sem linha não tem pendência. As linhas não passam do número de obras do usuário.
export async function contarUnidadesSemValor(centroCustoId?: string): Promise<Record<string, UnidadesSemValor>> {
  const supabase = await criarClienteServidor();
  let consulta = supabase
    .schema("marts")
    .from("unidades_sem_preco_obra")
    .select("centro_custo_id, sem_preco, vendidas_sem_valor");
  if (centroCustoId) consulta = consulta.eq("centro_custo_id", centroCustoId);
  const { data, error } = await consulta;
  if (error) throw new ErroConsulta(error.code);
  return Object.fromEntries(
    (data as { centro_custo_id: string; sem_preco: number; vendidas_sem_valor: number }[]).map((linha) => [
      linha.centro_custo_id,
      { semPreco: Number(linha.sem_preco), vendidasSemValor: Number(linha.vendidas_sem_valor) },
    ]),
  );
}
