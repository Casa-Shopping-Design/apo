import { describe, expect, it } from "vitest";
import { colunaDoOrcamento, temOrcamento } from "@/lib/orcamento";

describe("obra sem orçamento", () => {
  it("trata custo orçado zero ou ausente como falta de orçamento", () => {
    expect(temOrcamento(0)).toBe(false);
    expect(temOrcamento(null)).toBe(false);
    expect(temOrcamento(undefined)).toBe(false);
    expect(temOrcamento(17500000)).toBe(true);
  });

  it("reconhece só as colunas que dependem do orçamento", () => {
    expect(colunaDoOrcamento("custo_orcado")).toBe(true);
    expect(colunaDoOrcamento("custo_a_incorrer")).toBe(true);
    expect(colunaDoOrcamento("estouro_orcamento")).toBe(true);
    expect(colunaDoOrcamento("pago")).toBe(false);
  });
});
