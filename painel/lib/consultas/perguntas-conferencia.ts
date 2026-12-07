import "server-only";
import type { criarClienteServidor } from "@/lib/supabase/servidor";
import { ErroConsulta } from "@/lib/consultas/posicao";
import { limiteLinhasConsulta } from "@/lib/validador-sql";

type Cliente = Awaited<ReturnType<typeof criarClienteServidor>>;
type LinhaResposta = Record<string, string | number | null>;
type ResultadoSupabase = { data: unknown; error: { code: string } | null };

function lerLinhas(resultado: ResultadoSupabase): LinhaResposta[] {
  if (resultado.error) throw new ErroConsulta(resultado.error.code);
  return (resultado.data ?? []) as LinhaResposta[];
}

function primeiroDiaDoMesEmBrasilia(): string {
  const [ano, mes] = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" })
    .format(new Date())
    .split("-");
  return `${ano}-${mes}-01`;
}

const porObra = (a: LinhaResposta, b: LinhaResposta) => String(a.obra).localeCompare(String(b.obra), "pt-BR");

// Perguntas prontas do a pagar e do estoque sem preço. Cada função devolve o mesmo que o sql de mesmo id em
// lib/perguntas-prontas.ts, com filtros do cliente Supabase e o RLS de quem está logado.
export const consultasConferencia = {
  // A view do fluxo não traz o nome da obra e o PostgREST não filtra pela soma de duas colunas: as duas
  // leituras são uma consulta cada, e o filtro e o nome entram por dicionário, O(obras).
  async "a-pagar-mes"(supabase: Cliente) {
    const [fluxo, obras] = await Promise.all([
      supabase
        .schema("marts")
        .from("fluxo_caixa_mensal")
        .select("centro_custo_id, competencia, saida_prevista, saida_vencida")
        .eq("competencia", primeiroDiaDoMesEmBrasilia())
        .limit(limiteLinhasConsulta),
      supabase.schema("app").from("centro_custo").select("id, nome"),
    ]);
    const nomePorId = new Map(lerLinhas(obras).map((obra) => [String(obra.id), String(obra.nome)]));
    return lerLinhas(fluxo)
      .filter((linha) => Number(linha.saida_prevista) + Number(linha.saida_vencida) > 0)
      .map(({ centro_custo_id, ...resto }) => ({ obra: nomePorId.get(String(centro_custo_id)) ?? "", ...resto }))
      .sort(porObra);
  },

  async "a-pagar-vencido-obras"(supabase: Cliente) {
    return lerLinhas(
      await supabase
        .schema("marts")
        .from("conferencia_financeiro")
        .select("obra, titulos_abertos, a_pagar_aberto, a_pagar_vencido")
        .gt("a_pagar_aberto", 0)
        .order("a_pagar_vencido", { ascending: false })
        .order("obra")
        .limit(limiteLinhasConsulta),
    );
  },

  async "disponiveis-sem-preco"(supabase: Cliente) {
    return lerLinhas(
      await supabase
        .schema("marts")
        .from("conferencia_financeiro")
        .select("obra, unidades_disponiveis, disponiveis_sem_valor")
        .gt("disponiveis_sem_valor", 0)
        .order("disponiveis_sem_valor", { ascending: false })
        .order("obra")
        .limit(limiteLinhasConsulta),
    );
  },
};
