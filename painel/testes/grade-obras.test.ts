import { describe, expect, it } from "vitest";
import { colunasDoGrupo, ordenarGruposParaGrade } from "../lib/grade-obras";

function grupo(empresa: string | null, obras: number) {
  return { empresa, obras: Array.from({ length: obras }, (_, posicao) => `${empresa}-${posicao}`) };
}

describe("colunasDoGrupo", () => {
  it("pede uma coluna por obra, até três", () => {
    expect([0, 1, 2, 3, 7].map(colunasDoGrupo)).toEqual([1, 1, 2, 3, 3]);
  });
});

describe("ordenarGruposParaGrade", () => {
  it("põe a empresa com mais obras antes e mantém a ordem do nome no empate", () => {
    const ordenados = ordenarGruposParaGrade([
      grupo("Aurora SPE", 1),
      grupo("Construtora", 4),
      grupo("Parque SPE", 1),
      grupo("Sul Participações", 2),
    ]);
    expect(ordenados.map((item) => item.empresa)).toEqual(["Construtora", "Sul Participações", "Aurora SPE", "Parque SPE"]);
  });

  it("trata três obras ou mais como a mesma largura", () => {
    const ordenados = ordenarGruposParaGrade([grupo("Alfa", 3), grupo("Beta", 9)]);
    expect(ordenados.map((item) => item.empresa)).toEqual(["Alfa", "Beta"]);
  });

  it("deixa as obras sem empresa no fim, mesmo quando são muitas", () => {
    const ordenados = ordenarGruposParaGrade([grupo("Aurora SPE", 1), grupo(null, 5), grupo("Construtora", 2)]);
    expect(ordenados.map((item) => item.empresa)).toEqual(["Construtora", "Aurora SPE", null]);
  });

  it("não mexe na lista recebida", () => {
    const grupos = [grupo("Aurora SPE", 1), grupo("Construtora", 3)];
    ordenarGruposParaGrade(grupos);
    expect(grupos.map((item) => item.empresa)).toEqual(["Aurora SPE", "Construtora"]);
  });
});
