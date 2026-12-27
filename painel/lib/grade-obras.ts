// Disposição dos cartões de obra na visão geral: cada empresa é um bloco da grade, com as obras dela dentro.

// Quantas colunas o bloco da empresa pede: uma por obra, até as três que cabem lado a lado.
export function colunasDoGrupo(obras: number): 1 | 2 | 3 {
  if (obras >= 3) return 3;
  return obras === 2 ? 2 : 1;
}

// Empresa com mais obras vem antes, para os blocos largos não deixarem coluna vazia ao lado dos de uma obra só.
// Entre empresas com o mesmo número de obras vale a ordem de chegada (a do nome), e as obras sem empresa no
// cadastro continuam no fim. O(g log g) nos grupos, que são poucas dezenas.
export function ordenarGruposParaGrade<G extends { empresa: string | null; obras: readonly unknown[] }>(grupos: G[]): G[] {
  return grupos
    .map((grupo, posicao) => ({ grupo, posicao }))
    .sort((a, b) => {
      if ((a.grupo.empresa === null) !== (b.grupo.empresa === null)) return a.grupo.empresa === null ? 1 : -1;
      return colunasDoGrupo(b.grupo.obras.length) - colunasDoGrupo(a.grupo.obras.length) || a.posicao - b.posicao;
    })
    .map((item) => item.grupo);
}
