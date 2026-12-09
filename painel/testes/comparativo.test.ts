import { describe, expect, it } from "vitest";
import { detalheSemOrcamento, lerComparativo, linhaComValor, pioresValores, type LinhaComparativo } from "../lib/comparativo";

function obra(id: string, parcial: Partial<LinhaComparativo> = {}): LinhaComparativo {
  return {
    centro_custo_id: id,
    obra: `Obra ${id}`,
    vgv_total: 1000,
    pct_vgv_vendido: 0.5,
    vendas_liquidas_12m: 2,
    estoque_inicio_12m: 4,
    vso_12m: 0.5,
    unidades_estoque: 2,
    valor_estoque: 500,
    resultado_projetado: 200,
    margem_projetada: 0.2,
    exposicao_maxima: 300,
    caixa_atual: -100,
    vencido_direto: 10,
    pct_inadimplencia: 0.01,
    pct_fisico: 0.5,
    pct_financeiro: 0.5,
    diferenca_financeiro_fisico: 0,
    alertas: 0,
    custo_orcado: 800,
    ...parcial,
  };
}

describe("pior valor de cada coluna", () => {
  it("marca o menor quando menos é pior e o maior quando mais é pior", () => {
    const piores = pioresValores([
      obra("a", { vso_12m: 0.05, exposicao_maxima: 900, caixa_atual: -500 }),
      obra("b", { vso_12m: 0.8, exposicao_maxima: 100, caixa_atual: 50 }),
    ]);
    expect([...piores.vso_12m]).toEqual(["a"]);
    expect([...piores.exposicao_maxima]).toEqual(["a"]);
    expect([...piores.caixa_atual]).toEqual(["a"]);
  });

  it("marca todas as obras empatadas no pior valor", () => {
    const piores = pioresValores([obra("a", { alertas: 3 }), obra("b", { alertas: 3 }), obra("c", { alertas: 1 })]);
    expect([...piores.alertas].sort()).toEqual(["a", "b"]);
  });

  it("não marca coluna com o mesmo valor em todas as obras", () => {
    const piores = pioresValores([obra("a"), obra("b")]);
    expect(piores.alertas.size).toBe(0);
    expect(piores.margem_projetada.size).toBe(0);
  });

  it("ignora obra sem número e não compara uma obra sozinha", () => {
    const piores = pioresValores([
      obra("a", { diferenca_financeiro_fisico: null, vso_12m: null }),
      obra("b", { diferenca_financeiro_fisico: 0.18, vso_12m: 0.1 }),
      obra("c", { diferenca_financeiro_fisico: 0.03, vso_12m: null }),
    ]);
    expect([...piores.diferenca_financeiro_fisico]).toEqual(["b"]);
    expect(piores.vso_12m.size).toBe(0);
  });

  it("deixa obra sem orçamento fora do resultado e da margem, sem tirar das outras colunas", () => {
    const piores = pioresValores([
      obra("sem", { custo_orcado: 0, resultado_projetado: 900, margem_projetada: 0.9, exposicao_maxima: 50 }),
      obra("a", { resultado_projetado: 300, margem_projetada: 0.3, exposicao_maxima: 400 }),
      obra("b", { resultado_projetado: 100, margem_projetada: 0.1, exposicao_maxima: 200 }),
    ]);
    expect([...piores.resultado_projetado]).toEqual(["b"]);
    expect([...piores.margem_projetada]).toEqual(["b"]);
    expect([...piores.exposicao_maxima]).toEqual(["a"]);
  });

  it("com só uma obra orçada, resultado e margem não marcam ninguém", () => {
    const piores = pioresValores([
      obra("sem", { custo_orcado: 0, resultado_projetado: 900, margem_projetada: 0.9 }),
      obra("a", { resultado_projetado: 100, margem_projetada: 0.1 }),
    ]);
    expect(piores.resultado_projetado.size).toBe(0);
    expect(piores.margem_projetada.size).toBe(0);
  });

  it("explica o resultado da obra sem orçamento", () => {
    expect(detalheSemOrcamento(obra("sem", { custo_orcado: 0 }))).toBe("sem orçamento: só o custo lançado");
    expect(detalheSemOrcamento(obra("a"))).toBeNull();
  });

  it("não marca o VGV, que mede tamanho e não desempenho", () => {
    const piores = pioresValores([obra("a", { vgv_total: 10 }), obra("b", { vgv_total: 99 })]);
    expect(Object.keys(piores)).not.toContain("vgv_total");
  });
});

describe("leitura do comparativo", () => {
  it("converte o numeric que vem como texto e mantém nulo o que é nulo", () => {
    const [linha] = lerComparativo([
      { centro_custo_id: "a", obra: "Residencial Aurora", vgv_total: "40955703.05", vso_12m: "0.5000", pct_fisico: null, alertas: 2 },
    ]);
    expect(linha.vgv_total).toBe(40955703.05);
    expect(linha.vso_12m).toBe(0.5);
    expect(linha.pct_fisico).toBeNull();
    expect(linha.caixa_atual).toBe(0);
    expect(linha.alertas).toBe(2);
    expect(linha.custo_orcado).toBe(0);
  });
});

describe("centros de custo sem valor", () => {
  const zerada = {
    vgv_total: 0, valor_estoque: 0, resultado_projetado: 0, exposicao_maxima: 0, caixa_atual: 0, vencido_direto: 0,
  };

  it("tira do comparativo o centro de custo zerado em todas as colunas em reais", () => {
    expect(linhaComValor(obra("adm", zerada))).toBe(false);
  });

  it("mantém a obra com qualquer valor, mesmo que seja só o recebido", () => {
    expect(linhaComValor(obra("citta", { ...zerada, caixa_atual: 12692910.78 }))).toBe(true);
    expect(linhaComValor(obra("parque", { ...zerada, resultado_projetado: -85218.11 }))).toBe(true);
  });

  it("unidade em estoque sem preço não basta para entrar", () => {
    expect(linhaComValor(obra("ivo", { ...zerada, unidades_estoque: 1 }))).toBe(false);
  });
});
