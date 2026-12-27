import { describe, expect, it } from "vitest";
import { lerFiltroCaixa, lerEmpresaCaixa } from "../lib/caixa";
import { lerPeriodo as lerPeriodoEmpresa } from "../lib/empresa-periodo";
import { correcaoPeriodo, dataLegivel, lerPeriodo, textoCorrecaoPeriodo } from "../lib/periodo-filtro";

const ultimoDia = "2026-11-25";
const correcaoDiaria = (busca: Record<string, string>) => correcaoPeriodo(busca, dataLegivel, ultimoDia);

describe("correcaoPeriodo por dia", () => {
  it("pedido que a tela usa como veio não gera aviso", () => {
    expect(correcaoDiaria({})).toBeNull();
    expect(correcaoDiaria({ de: "2026-09-01", ate: "2026-10-20" })).toBeNull();
    expect(correcaoDiaria({ de: "2026-10-20", ate: "2026-10-20" })).toBeNull();
    expect(correcaoDiaria({ de: "2026-09-01" })).toBeNull();
  });

  it("data final antes da inicial é período invertido", () => {
    expect(correcaoDiaria({ de: "2026-10-20", ate: "2026-09-01" })).toBe("invertido");
  });

  it("sem data final, a inicial depois do último dia lido também é período invertido", () => {
    expect(correcaoDiaria({ de: "2026-12-01" })).toBe("invertido");
  });

  it.each(["31/12/2026", "2026-02-30", "2026-13-01", "' or 1=1"])("data %s é recusada", (data) => {
    expect(correcaoDiaria({ de: data, ate: "2026-10-20" })).toBe("recusado");
    expect(correcaoDiaria({ de: "2026-09-01", ate: data })).toBe("recusado");
  });

  it("o aviso bate com o que lerPeriodo faz: invertido vira um dia só, recusado cai no padrão", () => {
    const invertido = lerPeriodo({ de: "2026-10-20", ate: "2026-09-01" }, ultimoDia, 90, 366);
    expect([invertido.de, invertido.ate]).toEqual(["2026-09-01", "2026-09-01"]);
    const recusado = lerPeriodo({ de: "2026-02-30", ate: "x" }, ultimoDia, 90, 366);
    expect([recusado.de, recusado.ate]).toEqual(["2026-08-28", ultimoDia]);
  });

  it("no caixa a URL repetida usa o primeiro valor, como a leitura do filtro", () => {
    const empresas = [
      lerEmpresaCaixa({ empresa_id: "7a1c3e5f-2b4d-4c6e-8f0a-1b2c3d4e5f60", empresa: "Lago", primeiro_dia: "2025-11-03", ultimo_dia: ultimoDia }),
    ];
    const busca = { de: ["2026-10-20", "2026-01-01"], ate: "2026-09-01" };
    const filtro = lerFiltroCaixa(busca, empresas);
    expect(correcaoPeriodo(busca, dataLegivel, filtro.ultimoDia)).toBe("invertido");
    expect([filtro.de, filtro.ate]).toEqual(["2026-09-01", "2026-09-01"]);
  });
});

describe("correcaoPeriodo por mês", () => {
  const limites = { primeira: "2025-01-01", ultima: "2026-09-01" };
  const aceita = (mes: string) => lerPeriodoEmpresa({ ate: mes }, limites).fim === mes;
  const correcaoMensal = (busca: Record<string, string>) => correcaoPeriodo(busca, aceita, "2026-09");

  it("mês inicial depois do final é período invertido", () => {
    expect(correcaoMensal({ de: "2026-05", ate: "2026-02" })).toBe("invertido");
    expect(correcaoMensal({ de: "2026-02", ate: "2026-05" })).toBeNull();
  });

  it("mês fora da contabilidade carregada ou fora do formato é recusado", () => {
    expect(correcaoMensal({ ate: "2027-01" })).toBe("recusado");
    expect(correcaoMensal({ de: "2024-12", ate: "2026-05" })).toBe("recusado");
    expect(correcaoMensal({ de: "2026-5", ate: "2026-09" })).toBe("recusado");
  });
});

describe("textoCorrecaoPeriodo", () => {
  it("diz o que aconteceu e o período que ficou valendo", () => {
    expect(textoCorrecaoPeriodo("invertido", "01/09/2026", "01/09/2026")).toBe(
      "O início do período pedido veio depois do fim. A tela mostra só 01/09/2026.",
    );
    expect(textoCorrecaoPeriodo("invertido", "janeiro de 2026", "fevereiro de 2026")).toBe(
      "O início do período pedido veio depois do fim. A tela mostra de janeiro de 2026 a fevereiro de 2026.",
    );
    expect(textoCorrecaoPeriodo("recusado", "28/08/2026", "25/11/2026")).toBe(
      "O período pedido tem data que esta tela não aceita. A tela mostra de 28/08/2026 a 25/11/2026.",
    );
  });
});
