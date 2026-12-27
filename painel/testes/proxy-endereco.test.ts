import { beforeEach, describe, expect, it, vi } from "vitest";
import { mensagens } from "../lib/mensagens";

// Só o cliente do Supabase é simulado; o proxy, a leitura da sessão e as regras do endereço são o código real.
// O JWT simulado mora em `auth.claim`; escolher_tenant_do_endereco marca o cliente pendente e refreshSession
// emite o claim novo e grava o cookie renovado, como o hook faz.
type OpcoesCliente = {
  cookies: { setAll: (cookies: { name: string; value: string; options: object }[], cabecalhos: Record<string, string>) => void };
};

vi.mock("@supabase/ssr", () => ({
  createServerClient: (_url: string, _chave: string, opcoes: OpcoesCliente) => ({
    auth: {
      getClaims: async () => ({
        data: auth.logado
          ? { claims: { sub: idUsuario, aal: auth.aal, app_metadata: { perfil: auth.claim.perfil, exige_segundo_fator: auth.claim.exige, subdominio: auth.claim.subdominio } } }
          : null,
      }),
      getUser: async () => ({ data: { user: auth.logado ? { id: idUsuario } : null }, error: null }),
      refreshSession: async () => {
        banco.renovacoes += 1;
        if (auth.renovacaoFora) return { data: { session: null }, error: { status: 503 } };
        if (banco.pendente && !auth.hookDesligado) auth.claim = { ...banco.pendente };
        opcoes.cookies.setAll([{ name: cookieSessao, value: "token-novo", options: { path: "/" } }], { "cache-control": "private, no-store" });
        return { data: { session: {} }, error: null };
      },
      mfa: { listFactors: async () => ({ data: { totp: auth.temFator ? [{ id: "f1" }] : [] }, error: null }) },
    },
    schema: () => ({
      rpc: async (funcao: string, argumentos?: { p_subdominio?: string }) => {
        banco.chamadas.push(funcao);
        if (funcao !== "escolher_tenant_do_endereco") return { data: null, error: { code: "PGRST202" } };
        const vinculo = banco.vinculos[argumentos?.p_subdominio ?? ""];
        if (!vinculo) return { data: null, error: { code: "PT403" } };
        banco.pendente = vinculo;
        return { data: argumentos?.p_subdominio, error: null };
      },
    }),
  }),
}));

type Claim = { perfil: string; exige: boolean; subdominio: string | undefined };

const idUsuario = "5f0c2a52-8e0b-4f0e-9d7c-2b1b4a6f3c11";
const cookieSessao = "sb-local-auth-token";

const auth = {
  logado: true,
  aal: "aal1",
  temFator: false,
  renovacaoFora: false,
  hookDesligado: false,
  claim: { perfil: "leitura", exige: false, subdominio: "vizinha" } as Claim,
};

const banco = {
  vinculos: {} as Record<string, Claim>,
  pendente: null as Claim | null,
  chamadas: [] as string[],
  renovacoes: 0,
};

type Pedido = { host?: string; metodo?: string; comCookie?: boolean; cabecalhos?: Record<string, string> };

async function pedir(caminho: string, { host = "aurora.localhost:3000", metodo = "GET", comCookie = true, cabecalhos = {} }: Pedido = {}) {
  const { NextRequest } = await import("next/server");
  const { proxy } = await import("../proxy");
  // Fora da Vercel a URL da requisição traz o endereço em que o servidor escuta; o subdomínio vem só no Host.
  return proxy(
    new NextRequest(`http://localhost:3000${caminho}`, {
      method: metodo,
      headers: { host, ...(comCookie ? { cookie: `${cookieSessao}=token-velho` } : {}), ...cabecalhos },
    }),
  );
}

function destino(resposta: Response): string | null {
  const local = resposta.headers.get("location");
  if (local === null) return null;
  const endereco = new URL(local);
  return `${endereco.pathname}${endereco.search}`;
}

function seguiu(resposta: Response): boolean {
  return resposta.headers.get("x-middleware-next") === "1";
}

beforeEach(() => {
  Object.assign(auth, {
    logado: true,
    aal: "aal1",
    temFator: false,
    renovacaoFora: false,
    hookDesligado: false,
    claim: { perfil: "leitura", exige: false, subdominio: "vizinha" },
  });
  Object.assign(banco, { vinculos: {}, pendente: null, chamadas: [], renovacoes: 0 });
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "chave-publica-de-teste");
  vi.stubEnv("PAINEL_DOMINIO_BASE", "localhost");
  vi.stubEnv("MODO_MANUTENCAO", "");
});

describe("proxy no endereço de um cliente", () => {
  it("host e claim iguais seguem sem ida ao banco", async () => {
    auth.claim.subdominio = "aurora";
    const resposta = await pedir("/caixa");
    expect(seguiu(resposta)).toBe(true);
    expect(banco.chamadas).toEqual([]);
    expect(banco.renovacoes).toBe(0);
  });

  it("claim de outro cliente e vínculo com o do endereço: escolhe, renova e segue com o cookie novo", async () => {
    banco.vinculos.aurora = { perfil: "leitura", exige: false, subdominio: "aurora" };
    const resposta = await pedir("/caixa");
    expect(seguiu(resposta)).toBe(true);
    expect(banco.chamadas).toEqual(["escolher_tenant_do_endereco"]);
    expect(banco.renovacoes).toBe(1);
    expect(resposta.headers.getSetCookie().some((linha) => linha.startsWith(`${cookieSessao}=token-novo`))).toBe(true);
    expect(resposta.headers.get("cache-control")).toBe("private, no-store");
    // A página já lê o token renovado na mesma requisição.
    expect(resposta.headers.get("x-middleware-request-cookie")).toContain("token-novo");
  });

  it("sem vínculo com o cliente do endereço: a página vai para o aviso, sem renovar a sessão", async () => {
    const resposta = await pedir("/caixa");
    expect(resposta.status).toBe(307);
    expect(destino(resposta)).toBe("/endereco-errado");
    expect(banco.renovacoes).toBe(0);
  });

  it("sem vínculo, rota de API responde 403 em JSON com mensagem genérica", async () => {
    const resposta = await pedir("/api/assistente", { metodo: "POST" });
    expect(resposta.status).toBe(403);
    expect(await resposta.json()).toEqual({ ok: false, erro: mensagens.endereco.apiRecusada });
  });

  it("sem vínculo, o POST de uma tela vai para o aviso com 303", async () => {
    const resposta = await pedir("/usuarios", { metodo: "POST" });
    expect(resposta.status).toBe(303);
    expect(destino(resposta)).toBe("/endereco-errado");
  });

  it("claim sem subdomínio conta como outro cliente", async () => {
    auth.claim.subdominio = undefined;
    expect(destino(await pedir("/"))).toBe("/endereco-errado");
  });

  it.each(["/endereco-errado", "/sair", "/api/saude", "/api/origem/erp", "/api/origem/crm/abc", "/esqueci-senha"])(
    "%s fica fora da conferência e não entra em laço",
    async (caminho) => {
      const resposta = await pedir(caminho);
      expect(seguiu(resposta)).toBe(true);
      expect(banco.chamadas).toEqual([]);
    },
  );

  it("quem já entrou e abre /entrar vai para a visão geral, e a conferência roda lá", async () => {
    const resposta = await pedir("/entrar");
    expect(destino(resposta)).toBe("/");
    expect(banco.chamadas).toEqual([]);
  });

  it("falha na renovação depois da escolha fecha: aviso, não o painel do outro cliente", async () => {
    banco.vinculos.aurora = { perfil: "leitura", exige: false, subdominio: "aurora" };
    auth.renovacaoFora = true;
    expect(destino(await pedir("/caixa"))).toBe("/endereco-errado");
  });

  it("JWT novo que ainda não bate com o endereço (hook desligado) fecha em vez de repetir a troca como liberada", async () => {
    banco.vinculos.aurora = { perfil: "leitura", exige: false, subdominio: "aurora" };
    auth.hookDesligado = true;
    expect(destino(await pedir("/caixa"))).toBe("/endereco-errado");
  });

  it("perfil no cliente do endereço exige o segundo fator: depois da troca vai cadastrar", async () => {
    banco.vinculos.aurora = { perfil: "diretor", exige: true, subdominio: "aurora" };
    const resposta = await pedir("/caixa");
    expect(destino(resposta)).toBe("/seguranca/segundo-fator/cadastrar");
    expect(resposta.headers.getSetCookie().some((linha) => linha.startsWith(`${cookieSessao}=token-novo`))).toBe(true);
  });

  it("quem ainda deve o segundo fator não troca de cliente: vai primeiro para a verificação", async () => {
    Object.assign(auth, { temFator: true, claim: { perfil: "diretor", exige: true, subdominio: "vizinha" } });
    banco.vinculos.aurora = { perfil: "leitura", exige: false, subdominio: "aurora" };
    expect(destino(await pedir("/caixa"))).toBe("/seguranca/segundo-fator/verificar");
    expect(seguiu(await pedir("/seguranca/segundo-fator/verificar"))).toBe(true);
    expect(seguiu(await pedir("/api/assistente", { metodo: "POST" }))).toBe(true);
    expect(banco.chamadas).toEqual([]);
  });

  it("sem sessão segue para a entrada, que mostra o nome do cliente", async () => {
    auth.logado = false;
    expect(seguiu(await pedir("/entrar", { comCookie: false }))).toBe(true);
    expect(destino(await pedir("/caixa", { comCookie: false }))).toBe("/entrar");
    expect(banco.chamadas).toEqual([]);
  });

  it("busca interna depois de Server Action: o endereço pedido vem em x-forwarded-host e é conferido", async () => {
    auth.claim.subdominio = "aurora";
    const resposta = await pedir("/caixa", { host: "localhost:3000", cabecalhos: { "x-forwarded-host": "vizinha.localhost:3000" } });
    expect(resposta.status).toBe(307);
    expect(new URL(resposta.headers.get("location") ?? "").pathname).toBe("/endereco-errado");
  });

  it("x-forwarded-host forjado não abre nada: no máximo recusa a própria requisição", async () => {
    auth.claim.subdominio = "aurora";
    const resposta = await pedir("/caixa", { cabecalhos: { "x-forwarded-host": "vizinha.localhost:3000" } });
    expect(seguiu(resposta)).toBe(false);
  });

  it("a página recebe a origem pedida do proxy, por cima do que vier de fora", async () => {
    auth.claim.subdominio = "aurora";
    const resposta = await pedir("/caixa", { cabecalhos: { "x-origem-pedida": "https://vizinha.localhost" } });
    expect(resposta.headers.get("x-middleware-request-x-origem-pedida")).toBe("http://aurora.localhost:3000");
  });
});

describe("proxy em host neutro ou com o endereço por cliente desligado", () => {
  it.each(["localhost:3000", "demo.localhost:3000", "apo-git-teste.vercel.app", "a.b.localhost:3000", "127.0.0.1:3000"])(
    "%s segue sem conferência, com qualquer claim",
    async (host) => {
      const resposta = await pedir("/caixa", { host });
      expect(seguiu(resposta)).toBe(true);
      expect(banco.chamadas).toEqual([]);
    },
  );

  it("sem PAINEL_DOMINIO_BASE o subdomínio não é conferido", async () => {
    vi.stubEnv("PAINEL_DOMINIO_BASE", "");
    const resposta = await pedir("/caixa");
    expect(seguiu(resposta)).toBe(true);
    expect(banco.chamadas).toEqual([]);
  });

  it("em manutenção a conferência não roda", async () => {
    vi.stubEnv("MODO_MANUTENCAO", "1");
    const resposta = await pedir("/caixa");
    expect(resposta.status).toBe(503);
    expect(banco.chamadas).toEqual([]);
  });
});

describe("proxy com a sessão expirada", () => {
  beforeEach(() => {
    auth.logado = false;
  });

  it("quem tinha o cookie da sessão recebe o aviso e o caminho de volta", async () => {
    expect(destino(await pedir("/auditoria?de=2026-11-09&_rsc=abc12", { host: "localhost:3000" }))).toBe(
      "/entrar?aviso=sessao-expirada&voltar=%2Fauditoria%3Fde%3D2026-11-09",
    );
  });

  it("quem nunca entrou vai para a entrada sem aviso", async () => {
    expect(destino(await pedir("/auditoria", { host: "localhost:3000", comCookie: false }))).toBe("/entrar");
  });

  it("POST não leva aviso nem volta", async () => {
    expect(destino(await pedir("/usuarios", { host: "localhost:3000", metodo: "POST" }))).toBe("/entrar");
  });

  it("a visão geral leva o aviso sem o parâmetro de volta", async () => {
    expect(destino(await pedir("/", { host: "localhost:3000" }))).toBe("/entrar?aviso=sessao-expirada");
  });
});
