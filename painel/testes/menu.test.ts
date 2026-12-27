import { describe, expect, it } from "vitest";
import { perfilVeDre } from "../lib/dre";
import { gruposMenu, itemAtivo } from "../lib/menu";

const resumo = (perfil: string | null) =>
  gruposMenu(perfil).map((grupo) => [grupo.titulo, grupo.itens.map((item) => item.destino)]);

const destinos = (perfil: string | null) => gruposMenu(perfil).flatMap((grupo) => grupo.itens.map((item) => item.destino));

describe("gruposMenu", () => {
  it("diretor vê os quatro grupos, com a conferência na análise e Carga, Monitor, Auditoria, Usuários e Assistente na administração", () => {
    expect(resumo("diretor")).toEqual([
      ["Obras", ["/", "/dre", "/obras", "/unidades"]],
      ["Contabilidade", ["/empresas", "/caixa"]],
      ["Análise", ["/assistente", "/conferencia"]],
      ["Administração", ["/carga", "/monitor", "/auditoria", "/usuarios", "/assistente/configuracao"]],
    ]);
  });

  it("financeiro vê a conferência e Carga na administração, mas não Monitor nem Auditoria", () => {
    expect(resumo("financeiro")).toEqual([
      ["Obras", ["/", "/dre", "/obras", "/unidades"]],
      ["Contabilidade", ["/empresas", "/caixa"]],
      ["Análise", ["/assistente", "/conferencia"]],
      ["Administração", ["/carga"]],
    ]);
  });

  it("leitura vê a contabilidade e fica sem o grupo da administração", () => {
    expect(resumo("leitura")).toEqual([
      ["Obras", ["/", "/dre", "/obras", "/unidades"]],
      ["Contabilidade", ["/empresas", "/caixa"]],
      ["Análise", ["/assistente"]],
    ]);
  });

  it.each(["gerente_obra", "comercial", null])("%s fica só com Obras e Análise, sem a DRE que a tela recusaria", (perfil) => {
    expect(resumo(perfil)).toEqual([
      ["Obras", ["/", "/obras", "/unidades"]],
      ["Análise", ["/assistente"]],
    ]);
  });

  it.each(["diretor", "financeiro", "leitura", "gerente_obra", "comercial", "operador", null])(
    "%s vê a DRE de viabilidade no menu só quando a tela abre para o perfil",
    (perfil) => {
      expect(destinos(perfil).includes("/dre")).toBe(perfilVeDre(perfil));
    },
  );

  it("o operador da plataforma vê só a administração, sem dado de negócio", () => {
    expect(resumo("operador")).toEqual([["Administração", ["/carga", "/monitor", "/auditoria"]]]);
    expect(gruposMenu("operador")[0].itens.map((item) => item.rotulo)).toEqual(["Carga", "Monitor", "Auditoria"]);
  });

  it.each(["diretor", "financeiro", "leitura", "gerente_obra", "operador", null])("%s não recebe grupo vazio", (perfil) => {
    for (const grupo of gruposMenu(perfil)) expect(grupo.itens.length, grupo.titulo).toBeGreaterThan(0);
  });

  it("nenhum destino se repete entre grupos", () => {
    const todos = destinos("diretor");
    expect(new Set(todos).size).toBe(todos.length);
  });

  it("a contabilidade tem Empresas e Caixa diário", () => {
    const contabilidade = gruposMenu("leitura").find((grupo) => grupo.chave === "contabilidade");
    expect(contabilidade?.itens.map((item) => item.rotulo)).toEqual(["Empresas", "Caixa diário"]);
  });
});

describe("itemAtivo", () => {
  it("marca Empresas também na tela de uma empresa e no mapa de contas", () => {
    expect(itemAtivo("/empresas", "/empresas")).toBe(true);
    expect(itemAtivo("/empresas/7a1c3e5f-2b4d-4c6e-8f0a-1b2c3d4e5f60", "/empresas")).toBe(true);
    expect(itemAtivo("/empresas/mapa-contas", "/empresas")).toBe(true);
    expect(itemAtivo("/empresas-antigas", "/empresas")).toBe(false);
  });

  it("no mapa de uma obra marca Mapa de unidades, não Obras", () => {
    const mapa = "/obras/9b7c05d2-fd63-49a3-b350-217ed6d1ebe9/unidades";
    expect(itemAtivo(mapa, "/unidades")).toBe(true);
    expect(itemAtivo(mapa, "/obras")).toBe(false);
    expect(itemAtivo("/obras/9b7c05d2-fd63-49a3-b350-217ed6d1ebe9", "/obras")).toBe(true);
    expect(itemAtivo("/obras/9b7c05d2-fd63-49a3-b350-217ed6d1ebe9/estoque", "/obras")).toBe(true);
    expect(itemAtivo("/obras/9b7c05d2-fd63-49a3-b350-217ed6d1ebe9/estoque", "/unidades")).toBe(false);
  });

  it("na configuração do assistente marca só o item da administração", () => {
    expect(itemAtivo("/assistente/configuracao", "/assistente/configuracao")).toBe(true);
    expect(itemAtivo("/assistente/configuracao", "/assistente")).toBe(false);
    expect(itemAtivo("/assistente", "/assistente")).toBe(true);
    expect(itemAtivo("/assistente", "/assistente/configuracao")).toBe(false);
  });

  it("marca a visão geral só na raiz", () => {
    expect(itemAtivo("/", "/")).toBe(true);
    expect(itemAtivo("/obras", "/")).toBe(false);
  });
});
