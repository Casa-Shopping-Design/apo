import { describe, expect, it } from "vitest";
import { descreverVerificacao, lerConciliacao, linhasDaCamada, resumirConciliacao } from "../lib/conciliacao";

const momento = "2026-12-10T10:50:00+00:00";

const linhasBanco = [
  { verificado_em: momento, camada: "completude", verificacao: "carga_incompleta", esperado: "4921", obtido: "937", diferenca: "-3984", situacao: "incompleta" },
  { verificado_em: momento, camada: "origem_staging", verificacao: "unidades", esperado: "207", obtido: "200", diferenca: "-7", situacao: "divergente" },
  { verificado_em: momento, camada: "origem_staging", verificacao: "pago", esperado: "1500.25", obtido: "1500.25", diferenca: "0", situacao: "ok" },
  { verificado_em: momento, camada: "staging_painel", verificacao: "a_pagar_aberto", esperado: "70", obtido: "70", diferenca: "0", situacao: "ok" },
];

describe("conciliação da carga", () => {
  it("lê números do banco como número e mantém o nulo da completude sem total", () => {
    const conciliacao = lerConciliacao([
      ...linhasBanco,
      { verificado_em: momento, camada: "completude", verificacao: "carga_incompleta", esperado: null, obtido: null, diferenca: null, situacao: "incompleta" },
    ]);
    expect(conciliacao?.verificadaEm).toBe(momento);
    expect(conciliacao?.linhas[2]).toEqual({
      camada: "origem_staging",
      verificacao: "pago",
      esperado: 1500.25,
      obtido: 1500.25,
      diferenca: 0,
      situacao: "ok",
    });
    expect(conciliacao?.linhas[4].esperado).toBeNull();
  });

  it("sem linha no banco não há conciliação", () => {
    expect(lerConciliacao([])).toBeNull();
  });

  it("descarta camada ou situação que o painel não conhece", () => {
    const conciliacao = lerConciliacao([
      ...linhasBanco,
      { verificado_em: momento, camada: "nova_camada", verificacao: "x", esperado: 1, obtido: 1, diferenca: 0, situacao: "ok" },
      { verificado_em: momento, camada: "origem_staging", verificacao: "x", esperado: 1, obtido: 1, diferenca: 0, situacao: "talvez" },
    ]);
    expect(conciliacao?.linhas).toHaveLength(4);
  });

  it("resume divergentes só entre as comparações e conta as partes incompletas", () => {
    const conciliacao = lerConciliacao(linhasBanco)!;
    expect(resumirConciliacao(conciliacao)).toEqual({ partesIncompletas: 1, divergentes: 1, conferidas: 3 });
  });

  it("separa as linhas por camada e esconde verificação sem descrição", () => {
    const conciliacao = lerConciliacao([
      ...linhasBanco,
      { verificado_em: momento, camada: "origem_staging", verificacao: "verificacao_futura", esperado: 1, obtido: 1, diferenca: 0, situacao: "ok" },
    ])!;
    expect(linhasDaCamada(conciliacao, "origem_staging").map((linha) => linha.verificacao)).toEqual(["unidades", "pago"]);
    expect(linhasDaCamada(conciliacao, "staging_painel").map((linha) => linha.verificacao)).toEqual(["a_pagar_aberto"]);
  });

  it("toda verificação que o banco grava tem rótulo, formato e o que fazer", () => {
    const gravadas = {
      origem_staging: ["unidades", "contratos", "titulos_pagar", "titulos_pagar_valor", "pago", "a_receber", "recebido"],
      staging_painel: ["a_pagar_aberto", "a_receber_aberto", "recebido", "unidades"],
    } as const;
    for (const [camada, verificacoes] of Object.entries(gravadas)) {
      for (const verificacao of verificacoes) {
        const descricao = descreverVerificacao({ camada: camada as "origem_staging", verificacao });
        expect(descricao, `${camada}:${verificacao}`).not.toBeNull();
        expect(descricao!.seDivergir.length).toBeGreaterThan(20);
      }
    }
    expect(descreverVerificacao({ camada: "origem_staging", verificacao: "pago" })?.formato).toBe("real");
    expect(descreverVerificacao({ camada: "origem_staging", verificacao: "unidades" })?.formato).toBe("inteiro");
  });
});
