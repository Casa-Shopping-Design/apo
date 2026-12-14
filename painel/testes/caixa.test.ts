import { describe, expect, it } from "vitest";
import {
  atalhosCaixa,
  lerDiaCaixa,
  lerEmpresaCaixa,
  lerFiltroCaixa,
  lerMesConferencia,
  resumirCaixa,
  type DiaCaixa,
} from "../lib/caixa";

const idLago = "7a1c3e5f-2b4d-4c6e-8f0a-1b2c3d4e5f60";
const idSerra = "9b7c05d2-fd63-49a3-b350-217ed6d1ebe9";
const empresas = [
  lerEmpresaCaixa({ empresa_id: idLago, empresa: "Lago", primeiro_dia: "2025-11-03", ultimo_dia: "2026-11-25", saldo_em: "2026-10-31", saldo_confere: true }),
  lerEmpresaCaixa({ empresa_id: idSerra, empresa: "Serra", primeiro_dia: "2026-09-01", ultimo_dia: "2026-11-20", saldo_em: null, saldo_confere: null }),
];

function dia(data: string, valores: Partial<DiaCaixa> = {}): DiaCaixa {
  return { ...lerDiaCaixa({ dia: data }), ...valores };
}

describe("lerFiltroCaixa", () => {
  it("sem nada na URL mostra todas as empresas nos 90 dias até o último dia lido, e não até hoje", () => {
    expect(lerFiltroCaixa({}, empresas)).toEqual({
      empresaId: null,
      de: "2026-08-28",
      ate: "2026-11-25",
      periodoAjustado: false,
      primeiroDia: "2025-11-03",
      ultimoDia: "2026-11-25",
    });
  });

  it("com empresa, os limites são os do extrato dela", () => {
    const filtro = lerFiltroCaixa({ empresa: idSerra }, empresas);
    expect([filtro.empresaId, filtro.primeiroDia, filtro.ultimoDia]).toEqual([idSerra, "2026-09-01", "2026-11-20"]);
  });

  it.each(["x", "00000000-0000-4000-8000-000000000000", "' or 1=1"])("empresa %s fora da lista cai em todas", (empresa) => {
    expect(lerFiltroCaixa({ empresa }, empresas).empresaId).toBeNull();
  });

  it("encurta o período acima de 12 meses e avisa", () => {
    const filtro = lerFiltroCaixa({ de: "2020-01-01", ate: "2026-11-25" }, empresas);
    expect([filtro.de, filtro.periodoAjustado]).toEqual(["2025-11-25", true]);
  });
});

describe("atalhosCaixa", () => {
  it("conta do último dia lido, não passa do primeiro e marca o que está aberto", () => {
    const atalhos = atalhosCaixa(lerFiltroCaixa({ empresa: idSerra, de: "2026-10-22", ate: "2026-11-20" }, empresas));
    expect(atalhos.map((atalho) => atalho.ativo)).toEqual([true, false, false, false]);
    expect(atalhos[3].destino).toBe(`/caixa?empresa=${idSerra}&de=2026-09-01&ate=2026-11-20`);
  });
});

describe("resumirCaixa", () => {
  it("acha a maior alta e a maior queda, soma em centavos e mede o conciliado", () => {
    const resumo = resumirCaixa([
      dia("2026-09-01", { entradas: 0.1, variacao: 0.1, acumulado: 0.1, saldo: 100.1, movimentos: 1, conciliados: 1 }),
      dia("2026-09-02", { entradas: 0.2, saidas: 50, variacao: -49.8, acumulado: -49.7, saldo: 50.3, movimentos: 2, conciliados: 1 }),
      dia("2026-09-03", { acumulado: -49.7, saldo: 50.3 }),
      dia("2026-09-04", { entradas: 10, variacao: 10, acumulado: -39.7, saldo: 60.3, movimentos: 1, conciliados: 1 }),
    ]);
    expect(resumo).toMatchObject({ inicio: "2026-09-01", fim: "2026-09-04", saldoFinal: 60.3, acumulado: -39.7, entradas: 10.3, saidas: 50, conciliado: 0.75 });
    expect([resumo?.maiorAlta?.dia, resumo?.maiorQueda?.dia]).toEqual(["2026-09-04", "2026-09-02"]);
  });

  it("só com altas não inventa queda, e sem dia nenhum não há resumo", () => {
    expect(resumirCaixa([dia("2026-09-01", { variacao: 5, movimentos: 1 })])?.maiorQueda).toBeNull();
    expect(resumirCaixa([])).toBeNull();
  });
});

describe("lerMesConferencia", () => {
  it.each([
    ["0.00", "confere"],
    ["0.01", "difere"],
    ["-30.40", "difere"],
    [null, "sem_contabilidade"],
  ])("diferença %s vira %s", (diferenca, situacao) => {
    expect(lerMesConferencia({ competencia: "2026-09-01", variacao_extrato: "10", variacao_contabil: diferenca && "10", diferenca }).situacao).toBe(situacao);
  });

  it("guarda quantas empresas ficaram fora da comparação do mês", () => {
    expect(lerMesConferencia({ competencia: "2026-09-01", diferenca: "0", empresas_sem_contabilidade: 1 }).empresasSemContabilidade).toBe(1);
  });

  it("empresa sem saldo contábil fica sem data e sem conferência", () => {
    expect([empresas[1].saldoEm, empresas[1].saldoConfere]).toEqual([null, false]);
  });
});
