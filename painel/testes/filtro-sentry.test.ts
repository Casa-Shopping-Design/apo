import type { ErrorEvent } from "@sentry/nextjs";
import { describe, expect, it } from "vitest";
import { amostrarRastro, ocultarChaveDaOrigem, removerDadosPessoais } from "../lib/filtro-sentry";

describe("filtro do Sentry", () => {
  it("apaga e-mail, nome, IP, cookie e token, e mantém o UUID e o id da requisição", () => {
    const evento: ErrorEvent = {
      type: undefined,
      user: { id: "0a000000-0000-4000-8000-00000000d001", email: "diretor@teste.invalid", username: "Diretor", ip_address: "10.0.0.1" },
      request: {
        url: "https://painel.teste.invalid/obras",
        cookies: { "sb-access-token": "segredo" },
        headers: { Cookie: "sb=segredo", Authorization: "Bearer segredo", "x-id-requisicao": "abc" },
      },
    };

    const filtrado = removerDadosPessoais(evento);

    expect(filtrado.user).toEqual({ id: "0a000000-0000-4000-8000-00000000d001" });
    expect(filtrado.request?.cookies).toBeUndefined();
    expect(filtrado.request?.headers).toEqual({ "x-id-requisicao": "abc" });
  });

  it("aceita evento sem usuário nem requisição", () => {
    const evento: ErrorEvent = { type: undefined, message: "falha" };
    expect(removerDadosPessoais(evento)).toEqual({ type: undefined, message: "falha" });
  });
});

describe("token do webhook do CRM no caminho da URL", () => {
  // Valor inventado e sem cara de chave, para a varredura de segredos não acusar o próprio teste.
  const token = "token-de-teste-do-crm";
  const caminho = `/api/origem/crm/${token}`;

  it("sai da URL, da transação, do breadcrumb, do contexto, do trecho e da mensagem do erro", () => {
    const evento: ErrorEvent = {
      type: undefined,
      message: `falha em POST ${caminho}`,
      transaction: `POST ${caminho}`,
      request: { url: `https://painel.teste.invalid${caminho}?evento=reserva`, headers: { "x-id-requisicao": "abc" } },
      breadcrumbs: [{ category: "http", data: { url: `https://painel.teste.invalid${caminho}`, status_code: 503 } }],
      contexts: { trace: { trace_id: "a".repeat(32), span_id: "b".repeat(16), data: { "http.target": caminho, "url.path": caminho } } },
      tags: { rota: caminho },
      extra: { tentativas: [caminho, 2] },
      exception: { values: [{ type: "Error", value: `fetch ${caminho} falhou` }] },
    };

    const filtrado = removerDadosPessoais(evento);

    expect(JSON.stringify(filtrado)).not.toContain(token);
    expect(filtrado.request?.url).toBe("https://painel.teste.invalid/api/origem/crm/[chave]?evento=reserva");
    expect(filtrado.transaction).toBe("POST /api/origem/crm/[chave]");
    expect(filtrado.breadcrumbs?.[0].data).toEqual({ url: "https://painel.teste.invalid/api/origem/crm/[chave]", status_code: 503 });
    expect(filtrado.extra).toEqual({ tentativas: ["/api/origem/crm/[chave]", 2] });
  });

  it("não mexe em URL de outra rota nem na rota já parametrizada", () => {
    const evento: ErrorEvent = {
      type: undefined,
      transaction: "POST /api/origem/crm/[chave]",
      request: { url: "https://painel.teste.invalid/api/origem/erp" },
      breadcrumbs: [{ data: { url: "https://painel.teste.invalid/obras/0a000000-0000-4000-8000-00000000d001" } }],
    };
    expect(removerDadosPessoais(structuredClone(evento))).toEqual(evento);
  });

  it("limpa também o trecho enviado em separado", () => {
    const trecho = { name: `POST ${caminho}`, attributes: { "url.full": `https://painel.teste.invalid${caminho}`, "http.status_code": 200 } };
    expect(ocultarChaveDaOrigem(trecho)).toEqual({
      name: "POST /api/origem/crm/[chave]",
      attributes: { "url.full": "https://painel.teste.invalid/api/origem/crm/[chave]", "http.status_code": 200 },
    });
  });

  it("não percorre os objetos internos do SDK nem trava em referência circular", () => {
    const circular: Record<string, unknown> = { url: caminho };
    circular.eu = circular;
    const interno = { url: caminho };
    const evento = { type: undefined, extra: { circular }, sdkProcessingMetadata: { interno } } as ErrorEvent;

    const filtrado = removerDadosPessoais(evento);

    expect((filtrado.extra?.circular as { url: string }).url).toBe("/api/origem/crm/[chave]");
    expect(interno.url).toBe(caminho);
  });
});

describe("amostragem dos rastros", () => {
  const herdar = (taxa: number) => taxa;

  it.each([
    ["nome com a rota parametrizada", { name: "POST /api/origem/crm/[chave]" }],
    ["nome com o token", { name: "POST /api/origem/crm/token-de-teste-do-crm" }],
    ["rota só no atributo", { name: "POST", attributes: { "http.target": "/api/origem/crm/token-de-teste-do-crm" } }],
    ["rota só na requisição", { name: "POST", normalizedRequest: { url: "https://painel.teste.invalid/api/origem/erp" } }],
  ])("não amostra %s", (_caso, contexto) => {
    expect(amostrarRastro({ ...contexto, inheritOrSampleWith: () => 1 })).toBe(0);
  });

  it("amostra as demais rotas na taxa do painel, ou segue quem iniciou o rastro", () => {
    expect(amostrarRastro({ name: "GET /obras", attributes: { "http.status_code": 200 }, inheritOrSampleWith: herdar })).toBe(0.2);
    expect(amostrarRastro({ name: "POST /api/assistente", inheritOrSampleWith: () => 1 })).toBe(1);
  });
});
