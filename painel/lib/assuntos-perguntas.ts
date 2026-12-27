// Assunto de cada pergunta pronta, para a tela do assistente mostrar a lista em grupos em vez de uma fila só.
// O mapa cobre todos os ids do catálogo: pergunta nova sem assunto não passa no tsc.

import type { IdPerguntaPronta } from "./perguntas-prontas";

export const assuntosPergunta = ["caixa", "vendas", "resultado", "empresas"] as const;
export type AssuntoPergunta = (typeof assuntosPergunta)[number];

export const rotulosAssunto: Record<AssuntoPergunta, string> = {
  caixa: "Caixa, recebimentos e pagamentos",
  vendas: "Vendas e estoque",
  resultado: "Orçamento, resultado e alertas",
  empresas: "Empresas",
};

const assuntoDaPergunta: Record<IdPerguntaPronta, AssuntoPergunta> = {
  "repasse-parque-6-meses": "caixa",
  "mes-mais-negativo-aurora": "caixa",
  "a-receber-aurora": "caixa",
  "exposicao-maxima": "caixa",
  "exposicao-carteira": "caixa",
  "a-receber-banco": "caixa",
  "mais-vencido": "caixa",
  "a-pagar-mes": "caixa",
  "a-pagar-vencido-obras": "caixa",
  "distratos-ano": "vendas",
  "unidades-disponiveis": "vendas",
  "preco-unidade-3q-0202-parque": "vendas",
  "disponiveis-aurora": "vendas",
  "estoque-preco-hoje": "vendas",
  "tempo-vender-estoque": "vendas",
  "estoque-tipologia-preco-hoje": "vendas",
  "disponiveis-sem-preco": "vendas",
  "estouro-orcamento": "resultado",
  "cobertura-parque": "resultado",
  "obras-pedem-atencao": "resultado",
  "tendencia-lucro-obras": "resultado",
  "linha-mais-desvia-parque": "resultado",
  "margem-perdida-obras": "resultado",
  "receita-a-apropriar-obras": "resultado",
  "imposto-a-gerar-obras": "resultado",
  "caixa-lucro-empresas": "empresas",
  "lucro-mensal-empresas": "empresas",
  "empresas-sem-fechamento": "empresas",
};

export type GrupoPerguntas<P> = { assunto: AssuntoPergunta; rotulo: string; perguntas: P[] };

// Grupos na ordem de assuntosPergunta, com as perguntas na ordem em que chegaram; assunto sem pergunta para o
// perfil não aparece. O(p) com dicionário, p na casa de dezenas.
export function agruparPorAssunto<P extends { id: IdPerguntaPronta }>(perguntas: readonly P[]): GrupoPerguntas<P>[] {
  const porAssunto = new Map<AssuntoPergunta, P[]>();
  for (const pergunta of perguntas) {
    const assunto = assuntoDaPergunta[pergunta.id];
    porAssunto.set(assunto, [...(porAssunto.get(assunto) ?? []), pergunta]);
  }
  return assuntosPergunta.flatMap((assunto) => {
    const doAssunto = porAssunto.get(assunto);
    return doAssunto ? [{ assunto, rotulo: rotulosAssunto[assunto], perguntas: doAssunto }] : [];
  });
}
