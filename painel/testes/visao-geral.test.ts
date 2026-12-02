import { describe, expect, it } from "vitest";
import { agruparPorEmpresa, obraComMovimento } from "../lib/visao-geral";

const zerada = {
  vgv_total: 0, vgv_vendido: 0, recebido_direto: 0, recebido_repasse: 0, a_receber_direto: 0, a_receber_repasse: 0,
  vencido_direto: 0, repasse_atrasado: 0, estoque_a_vender: 0, pago: 0, a_pagar: 0, custo_orcado: 0, custo_a_incorrer: 0,
};

describe("obraComMovimento", () => {
  it("centro de custo com tudo zerado não é obra com número", () => {
    expect(obraComMovimento(zerada)).toBe(false);
  });

  it.each(["vgv_total", "pago", "a_pagar", "custo_orcado", "recebido_repasse"] as const)("basta %s para contar", (coluna) => {
    expect(obraComMovimento({ ...zerada, [coluna]: 10 })).toBe(true);
  });

  it("lê numeric que chega em texto", () => {
    expect(obraComMovimento({ ...zerada, pago: "0.00" as unknown as number })).toBe(false);
    expect(obraComMovimento({ ...zerada, pago: "12.50" as unknown as number })).toBe(true);
  });
});

describe("agruparPorEmpresa", () => {
  const obras = [
    { centro_custo_id: "a", obra: "Torre" },
    { centro_custo_id: "b", obra: "Aurora" },
    { centro_custo_id: "c", obra: "Sede" },
    { centro_custo_id: "d", obra: "Parque" },
  ];
  const vinculos = [
    { centroCustoId: "a", empresaId: 13 },
    { centroCustoId: "b", empresaId: 11 },
    { centroCustoId: "c", empresaId: null },
    { centroCustoId: "d", empresaId: 12 },
  ];
  const empresas = [
    { id: "e11", idOrigem: 11, nome: "Aurora Empreendimento SPE Ltda", nomeFantasia: "Aurora SPE" },
    { id: "e13", idOrigem: 13, nome: "Torre Sul Empreendimento SPE Ltda", nomeFantasia: null },
  ];

  it("uma seção por empresa, pelo nome de uso, com a obra sem empresa ou de empresa oculta no fim", () => {
    expect(agruparPorEmpresa(obras, vinculos, empresas)).toEqual([
      { empresa: "Aurora SPE", empresaId: "e11", obras: [obras[1]] },
      { empresa: "Torre Sul Empreendimento SPE Ltda", empresaId: "e13", obras: [obras[0]] },
      { empresa: null, empresaId: null, obras: [obras[2], obras[3]] },
    ]);
  });

  it("sem empresas lidas, tudo fica numa seção só, sem título", () => {
    expect(agruparPorEmpresa(obras, vinculos, [])).toEqual([{ empresa: null, empresaId: null, obras }]);
    expect(agruparPorEmpresa([], vinculos, empresas)).toEqual([]);
  });
});
