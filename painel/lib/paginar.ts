// Leitura em páginas contra o max_rows da API (1000 em supabase/config.toml), que corta a resposta sem erro.
// Sem acesso ao banco: quem chama monta a consulta, com ordem estável, e o vitest prova a paginação sozinha.
export const linhasPorPagina = 1000;

export type RespostaPagina<T> = { data: T[] | null; error: { code: string } | null; count?: number | null };

export class ErroPagina extends Error {
  constructor(readonly codigo: string) {
    super(codigo);
  }
}

// O(n) linhas em ceil(n/1000) requisições: a primeira traz o count exato e as outras saem em paralelo, até o
// teto. Volta as linhas lidas e o total que o banco tem, para a tela avisar quando o teto cortou.
export async function lerEmPaginas<T>(
  montar: (de: number, ate: number, contar: boolean) => PromiseLike<RespostaPagina<T>>,
  teto: number,
): Promise<{ linhas: T[]; total: number }> {
  const primeira = await montar(0, Math.min(linhasPorPagina, teto) - 1, true);
  if (primeira.error) throw new ErroPagina(primeira.error.code);
  const linhas = primeira.data ?? [];
  const total = primeira.count ?? linhas.length;
  const alvo = Math.min(total, teto);
  const inicios: number[] = [];
  for (let de = linhas.length; de < alvo; de += linhasPorPagina) inicios.push(de);
  const paginas = await Promise.all(inicios.map((de) => montar(de, Math.min(de + linhasPorPagina, alvo) - 1, false)));
  for (const pagina of paginas) {
    if (pagina.error) throw new ErroPagina(pagina.error.code);
    linhas.push(...(pagina.data ?? []));
  }
  // Carga rodando entre uma página e outra muda o total; melhor falhar do que mostrar soma pela metade.
  if (linhas.length < alvo) throw new ErroPagina("leitura_incompleta");
  return { linhas, total };
}
