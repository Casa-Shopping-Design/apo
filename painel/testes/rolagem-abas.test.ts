import { describe, expect, it } from "vitest";
import { ladosEscondidos, rolagemParaCentralizar } from "../lib/rolagem-abas";

describe("ladosEscondidos", () => {
  it("não marca lado nenhum quando a faixa cabe inteira", () => {
    expect(ladosEscondidos({ rolagem: 0, larguraVisivel: 900, larguraTotal: 900 })).toEqual({
      esquerda: false,
      direita: false,
    });
  });

  it("marca a direita no começo, os dois no meio e a esquerda no fim", () => {
    const faixa = { larguraVisivel: 360, larguraTotal: 1100 };
    expect(ladosEscondidos({ ...faixa, rolagem: 0 })).toEqual({ esquerda: false, direita: true });
    expect(ladosEscondidos({ ...faixa, rolagem: 300 })).toEqual({ esquerda: true, direita: true });
    expect(ladosEscondidos({ ...faixa, rolagem: 740 })).toEqual({ esquerda: true, direita: false });
  });

  it("tolera a fração de pixel que o navegador devolve no fim da rolagem", () => {
    expect(ladosEscondidos({ rolagem: 739.5, larguraVisivel: 360, larguraTotal: 1100 }).direita).toBe(false);
    expect(ladosEscondidos({ rolagem: 0.5, larguraVisivel: 360, larguraTotal: 1100 }).esquerda).toBe(false);
  });
});

describe("rolagemParaCentralizar", () => {
  const faixa = { larguraVisivel: 360, larguraTotal: 1100 };

  it("põe a aba no meio da faixa", () => {
    expect(rolagemParaCentralizar({ inicio: 500, largura: 100 }, faixa)).toBe(370);
  });

  it("não passa do começo nem do fim", () => {
    expect(rolagemParaCentralizar({ inicio: 16, largura: 80 }, faixa)).toBe(0);
    expect(rolagemParaCentralizar({ inicio: 1000, largura: 84 }, faixa)).toBe(740);
  });

  it("fica em zero quando a faixa não rola", () => {
    expect(rolagemParaCentralizar({ inicio: 300, largura: 100 }, { larguraVisivel: 900, larguraTotal: 900 })).toBe(0);
  });
});
