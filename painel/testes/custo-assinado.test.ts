import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { assinarCusto } = await import("@/lib/assistente/executar");

const chave = "chave-local-do-teste-custo-0000000000000";
const hmac = (texto: string) => createHmac("sha256", chave).update(texto).digest("hex");

// O texto assinado tem de ser o mesmo que o banco monta com round(p_custo, 6)::text (migration 0070).
describe("assinatura do custo da pergunta", () => {
  it("assina o custo com seis casas e manda o mesmo valor arredondado", () => {
    expect(assinarCusto(chave, 41, 0.0092)).toEqual({ custo: 0.0092, assinatura: hmac("custo:41:0.009200") });
    expect(assinarCusto(chave, 41, 0.01234567)).toEqual({ custo: 0.012346, assinatura: hmac("custo:41:0.012346") });
    expect(assinarCusto(chave, 41, 0)).toEqual({ custo: 0, assinatura: hmac("custo:41:0.000000") });
  });

  it("custo nulo vai sem assinatura, e o banco grava o teto", () => {
    expect(assinarCusto(chave, 7, null)).toEqual({ custo: null, assinatura: null });
  });

  it("sem chave não assina, e o banco grava o teto", () => {
    expect(assinarCusto(null, 7, 0.01).assinatura).toBeNull();
  });
});
