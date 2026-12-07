import { describe, expect, it } from "vitest";
import { catalogoDoPerfil, catalogoViews } from "../lib/catalogo-views";
import { tiposAlerta } from "../lib/alertas";
import { rotuloLinha } from "../lib/dre";
import {
  buscarPerguntaPronta,
  perguntasProntas,
  perguntasProntasDoPerfil,
  rotulosAlerta,
  type PerguntaPronta,
} from "../lib/perguntas-prontas";
import { validarSql } from "../lib/validador-sql";

const colunasPorView = new Map(catalogoViews.map((view) => [view.nome, new Set(view.colunas)]));
const viewsDoSql = (sql: string) =>
  [...sql.matchAll(/\b(?:from|join)\s+([a-z_]+\.[a-z_]+)/gi)].map((referencia) => referencia[1].toLowerCase());
const primeiroPerfil = (pergunta: PerguntaPronta) => pergunta.perfis?.[0] ?? null;

const perguntasDre = [
  "tendencia-lucro-obras",
  "linha-mais-desvia-parque",
  "margem-perdida-obras",
  "receita-a-apropriar-obras",
  "imposto-a-gerar-obras",
];

const perguntasEmpresa = ["caixa-lucro-empresas", "lucro-mensal-empresas", "empresas-sem-fechamento"];

const perguntasConferencia = ["a-pagar-vencido-obras", "disponiveis-sem-preco"];

describe("perguntas prontas", () => {
  it("tem ids únicos", () => {
    const ids = perguntasProntas.map((pergunta) => pergunta.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("tem o texto de cada pergunta único", () => {
    const textos = perguntasProntas.map((pergunta) => pergunta.pergunta);
    expect(new Set(textos).size).toBe(textos.length);
  });

  it.each(perguntasProntas.map((pergunta) => [pergunta.id, pergunta] as const))(
    "%s passa no validador de SQL com o primeiro perfil dela e só lê views do catálogo desse perfil",
    (_id, pergunta) => {
      expect(validarSql(pergunta.sql, primeiroPerfil(pergunta)).ok).toBe(true);
      const views = viewsDoSql(pergunta.sql).filter((nome) => nome !== "app.centro_custo");
      expect(views.length).toBeGreaterThan(0);
      views.forEach((nome) => expect(colunasPorView.has(nome)).toBe(true));
      const doPerfil = new Set(catalogoDoPerfil(primeiroPerfil(pergunta)).map((view) => view.nome));
      views.forEach((nome) => expect(doPerfil).toContain(nome));
    },
  );

  it.each(perguntasProntas.map((pergunta) => [pergunta.id, pergunta] as const))(
    "%s mostra só colunas que existem nas views que consulta",
    (_id, pergunta) => {
      const disponiveis = new Set(["obra"]);
      viewsDoSql(pergunta.sql).forEach((nome) => colunasPorView.get(nome)?.forEach((coluna) => disponiveis.add(coluna)));
      pergunta.colunas.forEach((coluna) => expect(disponiveis).toContain(coluna.chave));
    },
  );

  it("não usa as views retiradas do assistente", () => {
    perguntasProntas.forEach((pergunta) => {
      expect(pergunta.sql).not.toMatch(/consolidado_centro_custo|break_even_obra/);
    });
  });

  it("nunca pede nome de comprador", () => {
    perguntasProntas.forEach((pergunta) => {
      expect(pergunta.sql).not.toMatch(/nome_cliente|cpf/i);
    });
  });

  it("leva ao assistente as views de estoque, carteira e alertas da migration 0024", () => {
    const views = new Set(perguntasProntas.flatMap((pergunta) => viewsDoSql(pergunta.sql)));
    ["marts.estoque_obra", "marts.estoque_tipologia", "marts.posicao_carteira", "marts.alertas_obra"].forEach((nome) =>
      expect(views).toContain(nome),
    );
  });

  it("não chama as funções de simulação", () => {
    perguntasProntas.forEach((pergunta) => {
      expect(pergunta.sql).not.toMatch(/simular_venda_estoque|resumo_venda_estoque/);
    });
  });

  it("dá rótulo a todo tipo de alerta, igual ao case do sql da pergunta de atenção", () => {
    const sql = buscarPerguntaPronta("obras-pedem-atencao", null, "demo")!.sql;
    const casos = [...sql.matchAll(/when '([a-z_]+)' then '([^']+)'/g)].map(([, tipo, rotulo]) => [tipo, rotulo]);
    expect(Object.fromEntries(casos)).toEqual(rotulosAlerta);
    expect(Object.keys(rotulosAlerta).sort()).toEqual([...tiposAlerta].sort());
  });

  it("busca pelo id e ignora id fora da lista", () => {
    expect(buscarPerguntaPronta("exposicao-maxima", null, "demo")?.pergunta).toBe(
      "Quanto dinheiro próprio cada obra precisa no pior momento?",
    );
    expect(buscarPerguntaPronta("'; drop table app.tenant; --", "diretor", "demo")).toBeUndefined();
    expect(buscarPerguntaPronta(undefined, "diretor", "demo")).toBeUndefined();
  });
});

describe("perguntas prontas sobre viabilidade, tendência e imposto", () => {
  it("as cinco perguntas leem as views de DRE e de imposto", () => {
    const views = new Set(perguntasDre.flatMap((id) => viewsDoSql(buscarPerguntaPronta(id, "diretor", "demo")!.sql)));
    expect(views).toEqual(new Set(["marts.dre_viabilidade", "marts.dre_resumo_obra", "marts.imposto_obra"]));
  });

  it.each(["diretor", "financeiro", "leitura"])("aparecem para %s", (perfil) => {
    const ids = perguntasProntasDoPerfil(perfil, "demo").map((pergunta) => pergunta.id);
    expect(ids).toEqual(expect.arrayContaining(perguntasDre));
    expect(ids).toHaveLength(perguntasProntas.length - (perfil === "leitura" ? perguntasConferencia.length : 0));
  });

  it.each(["gerente_obra", "comercial", null])("não aparecem para %s, nem por id", (perfil) => {
    const ids = perguntasProntasDoPerfil(perfil, "demo").map((pergunta) => pergunta.id);
    perguntasDre.forEach((id) => {
      expect(ids).not.toContain(id);
      expect(buscarPerguntaPronta(id, perfil, "demo")).toBeUndefined();
    });
    expect(ids).toHaveLength(
      perguntasProntas.length - perguntasDre.length - perguntasEmpresa.length - perguntasConferencia.length,
    );
    expect(ids).toContain("exposicao-maxima");
  });

  it("o validador recusa o SQL delas para o gerente, mesmo que o id chegasse à consulta", () => {
    perguntasDre.forEach((id) => {
      expect(validarSql(buscarPerguntaPronta(id, "diretor", "demo")!.sql, "gerente_obra").ok).toBe(false);
    });
  });

  it("dá à linha da DRE o mesmo rótulo da tela, igual ao case do sql da pergunta da Parque", () => {
    const sql = buscarPerguntaPronta("linha-mais-desvia-parque", "diretor", "demo")!.sql;
    const casos = [...sql.matchAll(/when '([a-z_]+)' then '([^']+)'/g)].map(([, linha, rotulo]) => [linha, rotulo]);
    expect(casos).toHaveLength(11);
    casos.forEach(([linha, rotulo]) => expect(rotuloLinha(linha)).toBe(rotulo));
  });

  it("formata fração como percentual, nunca como real", () => {
    const colunas = perguntasDre.flatMap((id) => [...buscarPerguntaPronta(id, "diretor", "demo")!.colunas]);
    const fracoes = colunas.filter((coluna) => /pct|margem|aliquota/.test(coluna.chave));
    expect(fracoes.length).toBeGreaterThan(0);
    fracoes.forEach((coluna) => expect(coluna.formato).toBe("percentual"));
  });
});

describe("perguntas prontas da visão por empresa", () => {
  it("leem só o resumo e a DRE mensal da empresa", () => {
    const views = new Set(perguntasEmpresa.flatMap((id) => viewsDoSql(buscarPerguntaPronta(id, "leitura", "demo")!.sql)));
    expect(views).toEqual(new Set(["marts.empresa_resumo", "marts.dre_societaria_mensal"]));
  });

  it.each(["diretor", "financeiro", "leitura"])("aparecem para %s", (perfil) => {
    const ids = perguntasProntasDoPerfil(perfil, "demo").map((pergunta) => pergunta.id);
    expect(ids).toEqual(expect.arrayContaining(perguntasEmpresa));
  });

  it.each(["gerente_obra", "comercial", null])("não aparecem para %s, nem por id", (perfil) => {
    perguntasEmpresa.forEach((id) => expect(buscarPerguntaPronta(id, perfil, "demo")).toBeUndefined());
  });

  it("filtram a DRE mensal por linha, sem somar total com linha", () => {
    const sql = buscarPerguntaPronta("lucro-mensal-empresas", "diretor", "demo")!.sql;
    expect(sql).toContain("linha = 'lucro_liquido'");
    expect(sql).not.toMatch(/\bsum\(/);
  });
});

describe("perguntas prontas num cliente real", () => {
  const daDemo = perguntasProntas.filter((pergunta) => "soDemo" in pergunta).map((pergunta) => pergunta.id);

  it("marcam como da demo toda pergunta que cita obra ou unidade da demo pelo nome", () => {
    const citaDemo = perguntasProntas
      .filter((pergunta) => /parque|aurora|3q-0202/i.test(`${pergunta.pergunta} ${pergunta.sql}`))
      .map((pergunta) => pergunta.id);
    expect(daDemo.sort()).toEqual(citaDemo.sort());
  });

  it.each(["cliente", null])("com finalidade %s escondem as da demo, nem por id", (finalidade) => {
    const ids = perguntasProntasDoPerfil("diretor", finalidade).map((pergunta) => pergunta.id);
    expect(ids).toHaveLength(perguntasProntas.length - daDemo.length);
    daDemo.forEach((id) => {
      expect(ids).not.toContain(id);
      expect(buscarPerguntaPronta(id, "diretor", finalidade)).toBeUndefined();
    });
    expect(ids).toEqual(expect.arrayContaining(["a-pagar-mes", ...perguntasConferencia, "caixa-lucro-empresas"]));
  });

  it("na base de teste mostram as da demo, que tem os mesmos dados fictícios", () => {
    expect(perguntasProntasDoPerfil("diretor", "teste")).toHaveLength(perguntasProntas.length);
  });

  it("deixam o a pagar vencido e o estoque sem preço só para diretor e financeiro", () => {
    perguntasConferencia.forEach((id) => {
      expect(buscarPerguntaPronta(id, "diretor", "cliente")).toBeDefined();
      expect(buscarPerguntaPronta(id, "financeiro", "cliente")).toBeDefined();
      expect(buscarPerguntaPronta(id, "leitura", "cliente")).toBeUndefined();
      expect(buscarPerguntaPronta(id, "gerente_obra", "cliente")).toBeUndefined();
      expect(validarSql(buscarPerguntaPronta(id, "diretor", "cliente")!.sql, "gerente_obra").ok).toBe(false);
    });
  });

  it("deixam o a pagar do mês para qualquer perfil, pelo fluxo de caixa", () => {
    const pergunta = buscarPerguntaPronta("a-pagar-mes", "gerente_obra", "cliente");
    expect(viewsDoSql(pergunta!.sql)).toEqual(["marts.fluxo_caixa_mensal", "app.centro_custo"]);
  });
});
