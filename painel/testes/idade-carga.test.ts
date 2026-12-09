import { describe, expect, it } from "vitest";
import { avaliarEstadoCarga, avaliarIdadeCarga, formatarDataHoraCarga, textoTitulosLidos } from "../lib/idade-carga";

const agora = new Date("2026-09-27T12:00:00Z");

describe("idade da carga", () => {
  it("carga de hoje de madrugada está em dia", () => {
    expect(avaliarIdadeCarga("2026-09-27T05:31:00Z", agora)).toEqual({ idadeHoras: 6.5, atrasada: false });
  });

  it("carga quinzenal de 17 dias atrás, do dia 15 ao dia 1, ainda está em dia", () => {
    expect(avaliarIdadeCarga("2026-09-10T12:00:00Z", agora)).toEqual({ idadeHoras: 408, atrasada: false });
    expect(avaliarIdadeCarga("2026-09-10T10:00:00Z", agora).atrasada).toBe(false);
  });

  it("mais de 17 dias e 2 horas sem sucesso conta como atrasada", () => {
    expect(avaliarIdadeCarga("2026-09-10T09:59:00Z", agora).atrasada).toBe(true);
    expect(avaliarIdadeCarga("2026-09-01T12:00:00Z", agora)).toEqual({ idadeHoras: 624, atrasada: true });
  });

  it("sem carga ou com data ilegível conta como atrasada", () => {
    expect(avaliarIdadeCarga(null, agora)).toEqual({ idadeHoras: null, atrasada: true });
    expect(avaliarIdadeCarga("ontem", agora)).toEqual({ idadeHoras: null, atrasada: true });
  });

  it("mostra data e hora no horário de Brasília", () => {
    expect(formatarDataHoraCarga("2026-09-27T05:31:00Z")).toBe("27/09/2026 02:31");
    expect(formatarDataHoraCarga("2026-09-27T02:10:00+00:00")).toBe("26/09/2026 23:10");
  });
});

describe("estado da carga", () => {
  it("carga que parou na cota é parcial mesmo recente", () => {
    expect(avaliarEstadoCarga("2026-09-27T05:31:00Z", true, agora)).toBe("parcial");
  });

  it("parcial passa na frente de atrasada", () => {
    expect(avaliarEstadoCarga("2026-09-01T12:00:00Z", true, agora)).toBe("parcial");
  });

  it("carga completa segue a idade", () => {
    expect(avaliarEstadoCarga("2026-09-27T05:31:00Z", false, agora)).toBe("em_dia");
    expect(avaliarEstadoCarga("2026-09-01T12:00:00Z", false, agora)).toBe("atrasada");
    expect(avaliarEstadoCarga(null, false, agora)).toBe("atrasada");
  });
});

describe("títulos lidos da carga parcial", () => {
  it("caso do piloto: 458 de 4.612", () => {
    expect(textoTitulosLidos(458, 4612)).toBe("458 de 4.612 títulos a pagar lidos.");
  });

  it("sem total conhecido não diz número nenhum", () => {
    expect(textoTitulosLidos(458, null)).toBeNull();
    expect(textoTitulosLidos(null, 4612)).toBeNull();
    expect(textoTitulosLidos(0, 0)).toBeNull();
  });

  it("nunca mostra lidos acima do total", () => {
    expect(textoTitulosLidos(5000, 4612)).toBe("4.612 de 4.612 títulos a pagar lidos.");
  });
});
