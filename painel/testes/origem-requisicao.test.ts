import { describe, expect, it } from "vitest";
import { origemAceita, requisicaoDeOutraOrigem } from "../lib/origem-requisicao";

describe("origemAceita", () => {
  it("aceita a mesma origem e a requisição sem o cabeçalho", () => {
    expect(origemAceita("https://aurora.apotecs.com.br", "aurora.apotecs.com.br")).toBe(true);
    expect(origemAceita("http://aurora.localhost:3000", "aurora.localhost:3000")).toBe(true);
    expect(origemAceita("https://Aurora.Apotecs.com.br", "AURORA.apotecs.com.br")).toBe(true);
    expect(origemAceita(null, "aurora.apotecs.com.br")).toBe(true);
  });

  it("recusa o subdomínio irmão, outro site e outra porta", () => {
    expect(origemAceita("https://vizinha.apotecs.com.br", "aurora.apotecs.com.br")).toBe(false);
    expect(origemAceita("https://apotecs.com.br", "aurora.apotecs.com.br")).toBe(false);
    expect(origemAceita("https://atacante.com", "aurora.apotecs.com.br")).toBe(false);
    expect(origemAceita("http://aurora.localhost:4000", "aurora.localhost:3000")).toBe(false);
  });

  it("recusa a origem opaca e a ilegível", () => {
    expect(origemAceita("null", "aurora.apotecs.com.br")).toBe(false);
    expect(origemAceita("", "aurora.apotecs.com.br")).toBe(false);
    expect(origemAceita("aurora.apotecs.com.br", "aurora.apotecs.com.br")).toBe(false);
  });
});

describe("requisicaoDeOutraOrigem", () => {
  const pedido = (cabecalhos: Record<string, string>) => new Request("http://localhost:3000/sair", { method: "POST", headers: cabecalhos });

  it("compara com o cabeçalho Host, que traz o endereço pedido", () => {
    expect(requisicaoDeOutraOrigem(pedido({ host: "aurora.localhost:3000", origin: "http://aurora.localhost:3000" }))).toBe(false);
    expect(requisicaoDeOutraOrigem(pedido({ host: "aurora.localhost:3000", origin: "http://vizinha.localhost:3000" }))).toBe(true);
  });

  it("sem Host usa o endereço da requisição, e sem Origin deixa passar", () => {
    expect(requisicaoDeOutraOrigem(pedido({ origin: "http://localhost:3000" }))).toBe(false);
    expect(requisicaoDeOutraOrigem(pedido({ origin: "http://vizinha.localhost:3000" }))).toBe(true);
    expect(requisicaoDeOutraOrigem(pedido({}))).toBe(false);
  });
});
