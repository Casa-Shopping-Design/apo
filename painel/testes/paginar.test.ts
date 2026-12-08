import { describe, expect, it } from "vitest";
import { ErroPagina, lerEmPaginas, linhasPorPagina, type RespostaPagina } from "@/lib/paginar";

// Banco de mentira com n linhas numeradas, que respeita o teto de 1000 da API como o PostgREST.
function banco(total: number) {
  const pedidos: { de: number; ate: number; contar: boolean }[] = [];
  const montar = async (de: number, ate: number, contar: boolean): Promise<RespostaPagina<number>> => {
    pedidos.push({ de, ate, contar });
    const fim = Math.min(ate + 1, total, de + linhasPorPagina);
    const linhas = Array.from({ length: Math.max(fim - de, 0) }, (_, indice) => de + indice);
    return { data: linhas, error: null, count: contar ? total : null };
  };
  return { montar, pedidos };
}

describe("leitura em páginas", () => {
  it("lê 2500 linhas em três pedidos e só o primeiro conta", async () => {
    const { montar, pedidos } = banco(2500);
    const { linhas, total } = await lerEmPaginas(montar, 10_000);
    expect(total).toBe(2500);
    expect(linhas).toHaveLength(2500);
    expect(linhas[2499]).toBe(2499);
    expect(new Set(linhas).size).toBe(2500);
    expect(pedidos.map((pedido) => [pedido.de, pedido.ate, pedido.contar])).toEqual([
      [0, 999, true],
      [1000, 1999, false],
      [2000, 2499, false],
    ]);
  });

  it("com menos de uma página faz um pedido só", async () => {
    const { montar, pedidos } = banco(42);
    expect((await lerEmPaginas(montar, 10_000)).linhas).toHaveLength(42);
    expect(pedidos).toHaveLength(1);
  });

  it("para no teto e devolve o total para a tela avisar", async () => {
    const { montar } = banco(12_345);
    const { linhas, total } = await lerEmPaginas(montar, 3000);
    expect(linhas).toHaveLength(3000);
    expect(total).toBe(12_345);
  });

  it("falha quando uma página vem com erro ou mais curta que o esperado", async () => {
    await expect(
      lerEmPaginas<number>(async () => ({ data: null, error: { code: "57014" }, count: null }), 10_000),
    ).rejects.toBeInstanceOf(ErroPagina);
    const curta = async (de: number, ate: number, contar: boolean): Promise<RespostaPagina<number>> => ({
      data: contar ? Array.from({ length: 1000 }, (_, indice) => indice) : [],
      error: null,
      count: contar ? 1500 : null,
    });
    await expect(lerEmPaginas(curta, 10_000)).rejects.toThrow("leitura_incompleta");
  });
});
