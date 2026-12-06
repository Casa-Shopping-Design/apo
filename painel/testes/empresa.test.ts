import { describe, expect, it } from "vitest";
import {
  ehLinhaIndicador,
  idEmpresaValido,
  lerContaSemMapa,
  lerControle,
  lerLinhaDemonstrativo,
  lerLinhaMensal,
  lerResumoEmpresa,
  linhaVisivel,
  montarGradeMensal,
  nomeExibido,
  perfilEditaMapa,
  sessaoEditaMapa,
  perfilVeEmpresas,
  recolherFilhaRepetida,
  separarIndicadoresCusto,
  situacaoIdentidade,
  type LinhaMensal,
} from "../lib/empresa";

function mensal(
  linha: string, ordem: number, competencia: string, valorMes: number, valorAcumulado: number, contas = 1,
): LinhaMensal {
  return { linha, rotulo: linha, ordem, tipo: "conta", nivel: 2, competencia, valorMes, valorAcumulado, contas };
}

describe("perfis da visão por empresa", () => {
  it.each([
    ["diretor", true, true],
    ["financeiro", true, true],
    ["leitura", true, false],
    ["gerente_obra", false, false],
    ["comercial", false, false],
    [null, false, false],
  ])("%s vê empresas: %s; edita o mapa: %s", (perfil, ve, edita) => {
    expect(perfilVeEmpresas(perfil)).toBe(ve);
    expect(perfilEditaMapa(perfil)).toBe(edita);
  });

  it.each([
    ["diretor", "aal2", true],
    ["diretor", "aal1", false],
    ["financeiro", "aal2", true],
    ["leitura", "aal2", false],
    ["gerente_obra", "aal2", false],
    [null, "aal2", false],
    ["diretor", null, false],
  ])("perfil %s com %s grava o mapa: %s", (perfil, aal, grava) => {
    expect(sessaoEditaMapa(perfil, aal)).toBe(grava);
  });

  it("aceita só uuid como id de empresa", () => {
    expect(idEmpresaValido("7a1c3e5f-2b4d-4c6e-8f0a-1b2c3d4e5f60")).toBe(true);
    expect(idEmpresaValido("11")).toBe(false);
    expect(idEmpresaValido("7a1c3e5f-2b4d-4c6e-8f0a-1b2c3d4e5f60' or 1=1")).toBe(false);
  });
});

describe("leitura das linhas do banco", () => {
  it("lê o resumo da empresa com numeric em texto e competência nula antes da carga", () => {
    const resumo = lerResumoEmpresa({
      empresa_id: "e1",
      nome: "Aurora Empreendimentos SPE Ltda",
      nome_fantasia: "Aurora",
      obras: 1,
      primeira_competencia: null,
      ultima_competencia: null,
      caixa_equivalentes: "1250.40",
      patrimonio_liquido: null,
      lucro_liquido: "-300.10",
      diferenca_identidade: "0",
      contas_sem_mapa: 2,
    });
    expect(resumo).toMatchObject({
      nomeFantasia: "Aurora",
      ultimaCompetencia: null,
      caixaEquivalentes: 1250.4,
      patrimonioLiquido: null,
      lucroLiquido: -300.1,
      contasSemMapa: 2,
    });
    expect(nomeExibido(resumo)).toBe("Aurora");
    expect(nomeExibido({ ...resumo, nomeFantasia: null })).toBe("Aurora Empreendimentos SPE Ltda");
  });

  it("lê a linha do demonstrativo com o percentual da coluna pedida", () => {
    const linha = lerLinhaDemonstrativo(
      { ordem: 3, linha: "receita_liquida", rotulo: "RECEITA LÍQUIDA", tipo: "grupo", nivel: 1, valor: "900.5", contas: 4, pct_receita_liquida: "1" },
      "pct_receita_liquida",
    );
    expect(linha).toEqual({
      ordem: 3, linha: "receita_liquida", rotulo: "RECEITA LÍQUIDA", tipo: "grupo", nivel: 1, valor: 900.5, contas: 4, percentual: 1,
    });
    expect(lerLinhaDemonstrativo({ ordem: 1, linha: "caixa_equivalentes", valor: 10 })).toMatchObject({ percentual: null, contas: 0 });
  });

  it("lê a linha mensal cortando a competência no mês", () => {
    const linha = lerLinhaMensal({
      linha: "caixa", rotulo: "Caixa", ordem: 9, tipo: "conta", nivel: 2, competencia: "2026-03-01", valor_mes: "5", valor_acumulado: "20", contas: 3,
    });
    expect(linha).toMatchObject({ competencia: "2026-03", valorMes: 5, valorAcumulado: 20, contas: 3 });
  });

  it("lê o controle e a conta sem mapa", () => {
    expect(
      lerControle({
        competencia: "2026-09-01", caixa_apurado_acumulado: "105", caixa_equivalentes_acumulado: "100", diferenca_identidade: "5",
        total_ativo: "900", total_passivo_pl: "905", diferenca_balanco: "-5",
        lucros_acumulados: "50", lucro_liquido_dre: "48", ajuste_exercicios_anteriores: "2", contas_sem_mapa: 1, movimento_sem_mapa: "5",
      }),
    ).toMatchObject({
      caixaApuradoAcumulado: 105, diferencaIdentidade: 5, totalAtivo: 900, totalPassivoPl: 905, diferencaBalanco: -5,
      ajusteExerciciosAnteriores: 2, lucroLiquidoDre: 48,
    });
    expect(lerContaSemMapa({ conta: "1.1.9.01.0001", conta_reduzida: "77", nome: "Conta nova", grupo: "ativo", saldo_final: "3", movimento: "3" }))
      .toEqual({ conta: "1.1.9.01.0001", contaReduzida: 77, nome: "Conta nova", grupo: "ativo", saldoFinal: 3, movimento: 3 });
  });
});

describe("montarGradeMensal", () => {
  const meses = ["2026-01", "2026-02", "2026-03"];

  it("transpõe uma linha por mês em uma coluna por mês, na ordem do relatório", () => {
    const linhas = [
      mensal("caixa", 30, "2026-02", 5, 15),
      mensal("bancos", 10, "2026-01", 1, 1),
      mensal("caixa", 30, "2026-01", 10, 10),
      mensal("bancos", 10, "2026-03", 2, 3),
    ];
    expect(montarGradeMensal(linhas, meses, false)).toEqual([
      { linha: "bancos", rotulo: "bancos", tipo: "conta", nivel: 2, valores: [1, null, 2] },
      { linha: "caixa", rotulo: "caixa", tipo: "conta", nivel: 2, valores: [10, 5, null] },
    ]);
  });

  it("usa o acumulado no modo acumulado, sem somar nada", () => {
    const linhas = [mensal("caixa", 1, "2026-01", 10, 10), mensal("caixa", 1, "2026-02", 5, 15)];
    expect(montarGradeMensal(linhas, meses, true)[0].valores).toEqual([10, 15, null]);
  });

  it("tira a linha sem conta e sem valor em todos os meses, mas mantém a que tem conta com saldo zero", () => {
    const linhas = [
      mensal("grupo_goodwill", 66, "2026-01", 0, 0, 0),
      mensal("grupo_goodwill", 66, "2026-02", 0, 0, 0),
      mensal("depositos_judiciais", 34, "2026-01", 0, 0, 1),
      mensal("caixa_equivalentes", 12, "2026-02", 7, 7, 2),
    ];
    expect(montarGradeMensal(linhas, meses, true).map((linha) => linha.linha)).toEqual(["caixa_equivalentes", "depositos_judiciais"]);
  });

  it("ignora mês fora da grade e devolve vazio sem linhas", () => {
    expect(montarGradeMensal([mensal("caixa", 1, "2025-12", 1, 1)], meses, false)).toEqual([]);
    expect(montarGradeMensal([], meses, true)).toEqual([]);
  });
});

describe("linhas visíveis", () => {
  it.each([
    [{ contas: 0, valor: 0 }, false],
    [{ contas: 2, valor: 0 }, true],
    [{ contas: 0, valor: -3.5 }, true],
    [{ contas: 1, valor: 10 }, true],
  ])("%o aparece: %s", (linha, esperado) => {
    expect(linhaVisivel(linha)).toBe(esperado);
  });
});

describe("recolherFilhaRepetida", () => {
  const linha = (rotulo: string, tipo: string, nivel: number) => ({ rotulo, tipo, nivel });

  it("tira a conta única que repete o nome do grupo", () => {
    const linhas = [
      linha("ATIVO CIRCULANTE", "total", 0),
      linha("Caixa e Equivalentes de Caixa", "grupo", 1),
      linha("caixa e equivalentes de caixa ", "conta", 2),
      linha("Estoques", "grupo", 1),
      linha("Estoques", "conta", 2),
    ];
    expect(recolherFilhaRepetida(linhas)).toEqual([linhas[0], linhas[1], linhas[3]]);
  });

  it("mantém a filha quando o grupo tem mais de uma conta ou o nome é outro", () => {
    const linhas = [
      linha("Imobilizado", "grupo", 1),
      linha("Imobilizado", "conta", 2),
      linha("Depreciação", "conta", 2),
      linha("Outros Créditos", "grupo", 1),
      linha("Outras Contas a Receber", "conta", 2),
    ];
    expect(recolherFilhaRepetida(linhas)).toEqual(linhas);
  });
});

describe("indicadores do custo incorrido", () => {
  it("separa a linha de indicador da tabela", () => {
    const linhas = [
      lerLinhaDemonstrativo({ ordem: 1, linha: "custo_incorrido", tipo: "total", nivel: 0, valor: 100 }),
      lerLinhaDemonstrativo({ ordem: 40, linha: "pct_levado_ao_resultado", tipo: "indicador", nivel: 0, valor: 0.4 }),
    ];
    const { linhas: tabela, indicadores } = separarIndicadoresCusto(linhas);
    expect(tabela.map((linha) => linha.linha)).toEqual(["custo_incorrido"]);
    expect(indicadores).toEqual({ pctLevadoAoResultado: 0.4 });
  });

  it("sem a linha de indicador devolve nulo e não mexe na tabela", () => {
    const linhas = [lerLinhaDemonstrativo({ ordem: 1, linha: "custo_terreno", tipo: "conta", nivel: 1, valor: 5 })];
    expect(separarIndicadoresCusto(linhas)).toEqual({ linhas, indicadores: { pctLevadoAoResultado: null } });
    expect(ehLinhaIndicador({ tipo: "indicador", linha: "qualquer" })).toBe(true);
    expect(ehLinhaIndicador({ tipo: "conta", linha: "pct_levado_ao_resultado" })).toBe(true);
  });
});

describe("situacaoIdentidade", () => {
  it.each([
    [0, "fecha"],
    [0.004, "fecha"],
    [-0.004, "fecha"],
    [0.01, "diferenca"],
    [-1500, "diferenca"],
    [null, "sem_dado"],
  ])("diferença %s: %s", (diferenca, esperado) => {
    expect(situacaoIdentidade(diferenca)).toBe(esperado);
  });
});
