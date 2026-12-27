import { beforeEach, describe, expect, it, vi } from "vitest";
import { mensagens } from "../lib/mensagens";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auditoria", () => ({ registrarEventoSessao: async () => {} }));
vi.mock("@/lib/supabase/servidor", () => ({
  criarClienteServidor: async () => ({
    auth: {
      getUser: async () => ({ data: { user: auth.logado ? { id: "5f0c2a52-8e0b-4f0e-9d7c-2b1b4a6f3c11" } : null } }),
      signOut: async (opcoes?: { scope?: string }) => {
        auth.saidas += 1;
        auth.escopo = opcoes?.scope ?? null;
        return { error: auth.erroSaida };
      },
    },
  }),
}));

const auth = { logado: true, erroSaida: null as { status: number } | null, saidas: 0, escopo: null as string | null };

async function sair(cookie: string, cabecalhos: Record<string, string> = {}): Promise<Response> {
  const { NextRequest } = await import("next/server");
  const { POST } = await import("../app/sair/route");
  return POST(new NextRequest("http://localhost:3000/sair", { method: "POST", headers: { cookie, ...cabecalhos } }));
}

beforeEach(() => {
  auth.logado = true;
  auth.erroSaida = null;
  auth.saidas = 0;
});

describe("POST /sair", () => {
  const cookies = "sb-local-auth-token.0=a; sb-local-auth-token.1=b; sb-local-auth-token-code-verifier=c; cliente_ativo=x";

  it("encerra só a sessão deste navegador, para não derrubar a pessoa nos outros aparelhos e endereços", async () => {
    await sair(cookies);
    expect(auth.escopo).toBe("local");
  });

  it("com o signOut concluído, só manda para a entrada (o cliente do Auth limpa os cookies)", async () => {
    const resposta = await sair(cookies);
    expect(resposta.status).toBe(303);
    expect(resposta.headers.get("location")).toBe("/entrar");
    expect(resposta.headers.getSetCookie().some((linha) => linha.startsWith("sb-local-auth-token"))).toBe(false);
  });

  it("com erro no signOut (Auth 5xx ou rede), apaga os cookies da sessão e só eles", async () => {
    auth.erroSaida = { status: 503 };
    const resposta = await sair(cookies);
    expect(resposta.status).toBe(303);
    const gravados = resposta.headers.getSetCookie();
    for (const nome of ["sb-local-auth-token.0", "sb-local-auth-token.1", "sb-local-auth-token-code-verifier"]) {
      const linha = gravados.find((item) => item.startsWith(`${nome}=`));
      expect(linha).toBeDefined();
      expect(linha).toMatch(/Max-Age=0/i);
    }
    expect(gravados.some((item) => item.startsWith("cliente_ativo="))).toBe(false);
  });

  it("formulário do próprio endereço sai, e o redirecionamento fica no endereço pedido", async () => {
    const resposta = await sair(cookies, { host: "aurora.localhost:3000", origin: "http://aurora.localhost:3000" });
    expect(resposta.status).toBe(303);
    expect(resposta.headers.get("location")).toBe("/entrar");
    expect(auth.saidas).toBe(1);
  });

  it.each([
    ["do endereço de outro cliente", "http://vizinha.localhost:3000"],
    ["de outro site", "https://atacante.com"],
    ["de origem opaca", "null"],
  ])("POST vindo %s leva 403 e a sessão não é encerrada", async (_caso, origem) => {
    const resposta = await sair(cookies, { host: "aurora.localhost:3000", origin: origem });
    expect(resposta.status).toBe(403);
    expect(await resposta.json()).toEqual({ ok: false, erro: mensagens.paginas.origemRecusada });
    expect(auth.saidas).toBe(0);
    expect(resposta.headers.getSetCookie()).toEqual([]);
  });
});
