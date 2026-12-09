import { describe, expect, it } from "vitest";
import { avisoSemPreco, avisoVendidaSemValor, somarSemValor } from "@/lib/unidades-sem-preco";

describe("unidades sem valor", () => {
  it("soma as obras da carteira", () => {
    expect(
      somarSemValor({
        "obra-a": { semPreco: 2, vendidasSemValor: 0 },
        "obra-b": { semPreco: 1, vendidasSemValor: 3 },
      }),
    ).toEqual({ semPreco: 3, vendidasSemValor: 3 });
    expect(somarSemValor({})).toEqual({ semPreco: 0, vendidasSemValor: 0 });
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

  it("avisa da vendida sem valor de contrato, com singular e plural", () => {
    expect(avisoVendidaSemValor(0)).toBeNull();
    expect(avisoVendidaSemValor(1)).toBe(
      "1 unidade vendida está sem valor de contrato carregado e não entra no VGV vendido.",
    );
    expect(avisoVendidaSemValor(1203)).toBe(
      "1203 unidades vendidas estão sem valor de contrato carregado e não entram no VGV vendido.",
    );
  });
});
