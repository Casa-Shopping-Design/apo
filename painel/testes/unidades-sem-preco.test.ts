import { describe, expect, it } from "vitest";
import { avisoSemPreco, contarSemPrecoPorObra, somarSemPreco } from "@/lib/unidades-sem-preco";

describe("unidades sem preço", () => {
  it("conta por obra e soma a carteira", () => {
    const contagem = contarSemPrecoPorObra([
      { centro_custo_id: "obra-a" },
      { centro_custo_id: "obra-b" },
      { centro_custo_id: "obra-a" },
    ]);
    expect(contagem).toEqual({ "obra-a": 2, "obra-b": 1 });
    expect(somarSemPreco(contagem)).toBe(3);
    expect(somarSemPreco({})).toBe(0);
  });

  it("só avisa quando há unidade sem preço, com singular e plural", () => {
    expect(avisoSemPreco(0)).toBeNull();
    expect(avisoSemPreco(1)).toBe(
      "1 unidade à venda está sem preço de tabela no ERP e não entra no VGV nem no % vendido.",
    );
    expect(avisoSemPreco(66)).toBe(
      "66 unidades à venda estão sem preço de tabela no ERP e não entram no VGV nem no % vendido.",
    );
  });
});
