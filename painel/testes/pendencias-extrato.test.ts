import { describe, expect, it } from "vitest";
import {
  diasDaFaixa,
  enderecoPendencias,
  fracaoConciliada,
  lerFiltroPendencias,
  lerPendencia,
  lerResumoConciliacao,
  textoTitulo,
  totalDePaginas,
} from "../lib/pendencias-extrato";

const idLago = "7a1c3e5f-2b4d-4c6e-8f0a-1b2c3d4e5f60";
const idForaDaLista = "9b7c05d2-fd63-49a3-b350-217ed6d1ebe9";
const empresas = [{ empresaId: idLago }];

describe("faixa de idade", () => {
  it("vira intervalo de datas contado de hoje", () => {
    expect(diasDaFaixa("ate-7", "2026-12-14")).toEqual({ de: "2026-12-07", ate: null });
    expect(diasDaFaixa("8-30", "2026-12-14")).toEqual({ de: "2026-11-14", ate: "2026-12-06" });
    expect(diasDaFaixa("31-90", "2026-12-14")).toEqual({ de: "2026-09-15", ate: "2026-11-13" });
  });

  it("acima de 90 dias não tem começo", () => {
    expect(diasDaFaixa("acima-90", "2026-12-14")).toEqual({ de: null, ate: "2026-09-14" });
  });
});

describe("filtro da lista", () => {
  it("aceita empresa da lista, faixa conhecida e página", () => {
    expect(lerFiltroPendencias({ empresa: idLago, faixa: "8-30", pagina: "3" }, empresas)).toEqual({
      empresaId: idLago,
      faixa: "8-30",
      pagina: 3,
    });
  });

  it("descarta empresa de fora, faixa desconhecida e página inválida", () => {
    expect(lerFiltroPendencias({ empresa: idForaDaLista, faixa: "ontem", pagina: "0" }, empresas)).toEqual({
      empresaId: null,
      faixa: null,
      pagina: 1,
    });
    expect(lerFiltroPendencias({ empresa: "x' or 1=1", pagina: "-2" }, empresas).empresaId).toBeNull();
    expect(lerFiltroPendencias({ pagina: "99999" }, empresas).pagina).toBe(1);
  });

  it("monta o endereço sem parâmetro vazio e sem página 1", () => {
    expect(enderecoPendencias({})).toBe("/caixa/sem-conciliacao");
    expect(enderecoPendencias({ empresaId: idLago, faixa: "acima-90", pagina: 1 })).toBe(
      `/caixa/sem-conciliacao?empresa=${idLago}&faixa=acima-90`,
    );
    expect(enderecoPendencias({ pagina: 2 })).toBe("/caixa/sem-conciliacao?pagina=2");
  });
});

describe("linhas do banco", () => {
  it("lê o resumo por empresa e calcula a fração conciliada", () => {
    const resumo = lerResumoConciliacao({
      empresa_id: idLago,
      empresa: "Lago",
      ultimo_dia: "2026-12-10",
      movimentos_90_dias: 4,
      conciliados_90_dias: 3,
      pendentes: 2,
      pendentes_ate_7_dias: 1,
      pendentes_8_a_30_dias: 0,
      pendentes_31_a_90_dias: 1,
      pendentes_acima_90_dias: 0,
      pendente_entradas: "20.00",
      pendente_saidas: "-120.00",
      pendente_mais_antigo: "2026-11-04",
    });
    expect(resumo.porFaixa).toEqual({ "ate-7": 1, "8-30": 0, "31-90": 1, "acima-90": 0 });
    expect(resumo.pendenteSaidas).toBe(-120);
    expect(fracaoConciliada(resumo)).toBe(0.75);
    expect(fracaoConciliada({ movimentos90Dias: 0, conciliados90Dias: 0 })).toBeNull();
  });

  it("lê a pendência e escreve o título", () => {
    const pendencia = lerPendencia({
      id_origem: 812,
      empresa_id: idLago,
      empresa: "Lago",
      dia: "2026-11-04",
      efeito: "-120",
      categoria: "movimento",
      operacao: "Pagamento",
      id_titulo: 88,
      parcela: 1,
      idade_dias: 40,
    });
    expect(pendencia.efeito).toBe(-120);
    expect(textoTitulo(pendencia)).toBe("Título 88, parcela 1");
    expect(textoTitulo({ idTitulo: 88, parcela: null })).toBe("Título 88");
    expect(textoTitulo({ idTitulo: null, parcela: null })).toBe("sem título");
  });

  it("conta as páginas de 100 em 100", () => {
    expect(totalDePaginas(0)).toBe(1);
    expect(totalDePaginas(100)).toBe(1);
    expect(totalDePaginas(101)).toBe(2);
  });
});
