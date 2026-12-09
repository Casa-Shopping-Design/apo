import { describe, expect, it } from "vitest";
import { notaEntrega, situacaoEntrega } from "@/lib/entrega";

describe("situação da entrega pela data", () => {
  it("no mês da entrega com a data por vir, ainda não entregou", () => {
    expect(situacaoEntrega("2026-12-20", "2026-12-07")).toBe("neste_mes");
    expect(notaEntrega("2026-12-20", 0, "2026-12-07")).toBe("Entrega neste mês, em 20/12/2026.");
  });

  it("entregue só a partir do dia da entrega", () => {
    expect(situacaoEntrega("2026-12-07", "2026-12-07")).toBe("entregue");
    expect(notaEntrega("2026-11-30", 0, "2026-12-07")).toBe("Obra entregue em 30/11/2026.");
  });

  it("entrega em outro mês diz quantos meses faltam", () => {
    expect(situacaoEntrega("2027-03-10", "2026-12-07")).toBe("futura");
    expect(notaEntrega("2027-03-10", 3, "2026-12-07")).toBe("Entrega em 10/03/2027, daqui a 3 meses.");
  });

  it("sem data não há nota", () => {
    expect(notaEntrega(null, null, "2026-12-07")).toBeUndefined();
  });
});
