import { describe, expect, it } from "vitest";
import { caminhoDeVolta, montarVolta, tamanhoMaximoVolta } from "../lib/volta-entrada";

describe("caminhoDeVolta", () => {
  it("aceita caminho do painel com query simples", () => {
    for (const caminho of [
      "/caixa",
      "/obras/0e000000-0000-4000-8000-0000000047a0/estoque",
      "/auditoria?de=2026-11-09&ate=2026-11-15&evento=entrada",
      "/monitor?pagina=2&rota=%2Fapi%2Fcarga",
      "/assistente/configuracao",
    ]) {
      expect(caminhoDeVolta(caminho)).toBe(caminho);
    }
  });

  it("o que não é texto vira a visão geral", () => {
    for (const valor of [undefined, null, 7, ["/caixa"], {}]) {
      expect(caminhoDeVolta(valor)).toBe("/");
    }
  });

  it("recusa endereço de outro site em qualquer forma", () => {
    for (const valor of [
      "https://atacante.com",
      "http://atacante.com/caixa",
      "//atacante.com",
      "/\\atacante.com",
      "\\\\atacante.com",
      "/caixa//atacante.com",
      "/@atacante.com",
      "/caixa?volta=usuario@atacante.com",
      "javascript:alert(1)",
      "/javascript:alert(1)",
      "/caixa\nLocation: https://atacante.com",
      "/caixa\r\n",
      "/caixa\tx",
      " /caixa",
      "caixa",
      "",
      "/caixa#topo",
    ]) {
      expect(caminhoDeVolta(valor), valor).toBe("/");
    }
  });

  it("recusa o proibido escondido em codificação e a codificação quebrada", () => {
    for (const valor of ["/%2F%2Fatacante.com", "/%2Fatacante.com", "/%5Catacante.com", "/caixa%40atacante.com", "/caixa%0d%0aSet-Cookie", "/caixa%", "/caixa%zz"]) {
      expect(caminhoDeVolta(valor), valor).toBe("/");
    }
  });

  it("recusa o que passa do tamanho máximo", () => {
    const noLimite = `/${"a".repeat(tamanhoMaximoVolta - 1)}`;
    expect(caminhoDeVolta(noLimite)).toBe(noLimite);
    expect(caminhoDeVolta(`${noLimite}a`)).toBe("/");
  });

  it("não volta para tela de acesso nem para rota que não é página", () => {
    for (const valor of ["/entrar", "/entrar?aviso=sessao-expirada", "/sair", "/endereco-errado", "/esqueci-senha", "/auth/confirmar", "/api/assistente", "/manutencao", "/_next/data"]) {
      expect(caminhoDeVolta(valor), valor).toBe("/");
    }
    expect(caminhoDeVolta("/entradas")).toBe("/entradas");
  });
});

describe("montarVolta", () => {
  it("junta caminho e query e tira o parâmetro do roteador", () => {
    expect(montarVolta("/caixa", "")).toBe("/caixa");
    expect(montarVolta("/auditoria", "?de=2026-11-09&_rsc=abc12")).toBe("/auditoria?de=2026-11-09");
    expect(montarVolta("/obras", "?_rsc=abc12")).toBe("/obras");
  });

  it("caminho fora da regra vira a visão geral", () => {
    expect(montarVolta("//atacante.com", "")).toBe("/");
    expect(montarVolta("/api/carga", "")).toBe("/");
    expect(montarVolta("/caixa", "?volta=https://atacante.com")).toBe("/");
  });
});
