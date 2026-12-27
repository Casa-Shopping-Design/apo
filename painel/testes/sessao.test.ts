import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it } from "vitest";
import { conferirSessaoNoAuth, lerNivelSessao, temCookieSessao } from "../lib/supabase/sessao";

const idUsuario = "5f0c2a52-8e0b-4f0e-9d7c-2b1b4a6f3c11";

const auth = {
  logado: true,
  perfilNoClaim: null as string | null,
  exigeNoClaim: null as boolean | null,
  aal: "aal1" as string | null,
  fatores: 0,
  fatoresFora: false,
  subdominioNoClaim: undefined as unknown,
  subdominioDoUsuario: undefined as unknown,
};

const banco = {
  perfil: null as string | null,
  exige: null as boolean | null,
  exigeFora: false,
  operador: false,
  operadorFora: false,
  fora: false,
  consultas: 0,
};

function clienteSimulado(): SupabaseClient {
  const cliente = {
    auth: {
      getClaims: async () => ({
        data: auth.logado
          ? {
              claims: {
                sub: idUsuario,
                aal: auth.aal ?? undefined,
                app_metadata: {
                  perfil: auth.perfilNoClaim ?? undefined,
                  exige_segundo_fator: auth.exigeNoClaim ?? undefined,
                  subdominio: auth.subdominioNoClaim,
                },
                user_metadata: { subdominio: auth.subdominioDoUsuario },
              },
            }
          : null,
      }),
      mfa: {
        listFactors: async () =>
          auth.fatoresFora
            ? { data: null, error: { status: 500 } }
            : { data: { totp: Array.from({ length: auth.fatores }, (_, indice) => ({ id: `f${indice}` })) }, error: null },
      },
    },
    schema: (nome: string) => ({
      rpc: async (funcao: string) => {
        banco.consultas += 1;
        if (nome === "app" && funcao === "e_operador") {
          return banco.operadorFora ? { data: null, error: { code: "57014" } } : { data: banco.operador, error: null };
        }
        if (nome === "app" && funcao === "exige_segundo_fator") {
          return banco.exigeFora ? { data: null, error: { code: "57014" } } : { data: banco.exige, error: null };
        }
        if (nome !== "app" || funcao !== "perfil_atual") return { data: null, error: { code: "PGRST202" } };
        return banco.fora ? { data: null, error: { code: "57014" } } : { data: banco.perfil, error: null };
      },
    }),
  };
  return cliente as unknown as SupabaseClient;
}

beforeEach(() => {
  Object.assign(auth, {
    logado: true,
    perfilNoClaim: null,
    exigeNoClaim: null,
    aal: "aal1",
    fatores: 0,
    fatoresFora: false,
    subdominioNoClaim: undefined,
    subdominioDoUsuario: undefined,
  });
  Object.assign(banco, { perfil: null, exige: null, exigeFora: false, operador: false, operadorFora: false, fora: false, consultas: 0 });
});

describe("lerNivelSessao com o claim de perfil no JWT", () => {
  it("usa o claim e não consulta o banco", async () => {
    auth.perfilNoClaim = "gerente_obra";
    banco.perfil = "diretor";
    const nivel = await lerNivelSessao(clienteSimulado());
    expect(nivel).toEqual({
      usuarioId: idUsuario,
      perfil: "gerente_obra",
      perfilLido: true,
      exigeSegundoFator: null,
      aal: "aal1",
      temFator: false,
      subdominio: null,
    });
    expect(banco.consultas).toBe(0);
  });

  it("lê o subdomínio do cliente ativo de app_metadata, sem consultar o banco", async () => {
    auth.perfilNoClaim = "leitura";
    auth.subdominioNoClaim = "aurora";
    expect((await lerNivelSessao(clienteSimulado())).subdominio).toBe("aurora");
    expect(banco.consultas).toBe(0);
  });

  it("nunca lê o subdomínio de user_metadata, que o próprio usuário edita", async () => {
    auth.perfilNoClaim = "leitura";
    auth.subdominioDoUsuario = "vizinha";
    expect((await lerNivelSessao(clienteSimulado())).subdominio).toBeNull();
  });

  it("subdomínio fora do formato no claim conta como ausente", async () => {
    auth.perfilNoClaim = "leitura";
    for (const valor of ["Aurora", "aurora.atacante.com", "demo", 7, null, ""]) {
      auth.subdominioNoClaim = valor;
      expect((await lerNivelSessao(clienteSimulado())).subdominio).toBeNull();
    }
  });

  it("procura fator de quem exige e ainda está em aal1", async () => {
    auth.perfilNoClaim = "diretor";
    auth.fatores = 1;
    expect((await lerNivelSessao(clienteSimulado())).temFator).toBe(true);
  });

  it("lê o claim exige_segundo_fator do vínculo e procura o fator de quem exige, mesmo em leitura", async () => {
    auth.perfilNoClaim = "leitura";
    auth.exigeNoClaim = true;
    auth.fatores = 1;
    const nivel = await lerNivelSessao(clienteSimulado());
    expect(nivel).toMatchObject({ perfil: "leitura", exigeSegundoFator: true, temFator: true });
    expect(banco.consultas).toBe(0);
  });

  it("claim exige_segundo_fator falso não procura fator nem para diretor", async () => {
    auth.perfilNoClaim = "diretor";
    auth.exigeNoClaim = false;
    auth.fatores = 1;
    const nivel = await lerNivelSessao(clienteSimulado());
    expect(nivel).toMatchObject({ perfil: "diretor", exigeSegundoFator: false, temFator: false });
  });
});

describe("lerNivelSessao com o JWT sem perfil", () => {
  it("lê o perfil e a exigência do banco", async () => {
    banco.perfil = "diretor";
    banco.exige = true;
    const nivel = await lerNivelSessao(clienteSimulado());
    expect(nivel).toMatchObject({ perfil: "diretor", perfilLido: true, exigeSegundoFator: true, temFator: false });
    expect(banco.consultas).toBe(2);
  });

  it("exigência que o banco não responde cai na regra por perfil", async () => {
    banco.perfil = "leitura";
    banco.exigeFora = true;
    auth.fatores = 1;
    const nivel = await lerNivelSessao(clienteSimulado());
    expect(nivel).toMatchObject({ perfil: "leitura", perfilLido: true, exigeSegundoFator: null, temFator: false });
  });

  it("vínculo em leitura que exige pelo banco procura o fator", async () => {
    banco.perfil = "leitura";
    banco.exige = true;
    auth.fatores = 1;
    expect(await lerNivelSessao(clienteSimulado())).toMatchObject({ exigeSegundoFator: true, temFator: true });
  });

  it("aceita o usuário sem vínculo, que o banco devolve como nulo, depois de conferir se é operador", async () => {
    const nivel = await lerNivelSessao(clienteSimulado());
    expect(nivel).toMatchObject({ perfil: null, perfilLido: true, temFator: false });
    expect(banco.consultas).toBe(2);
  });

  it("sem vínculo e cadastrado como operador da plataforma recebe o código operador e precisa do segundo fator", async () => {
    banco.operador = true;
    auth.fatores = 1;
    const nivel = await lerNivelSessao(clienteSimulado());
    expect(nivel).toMatchObject({ perfil: "operador", perfilLido: true, aal: "aal1", temFator: true });
  });

  it("não consulta o operador quando o vínculo existe", async () => {
    banco.perfil = "leitura";
    banco.operador = true;
    const nivel = await lerNivelSessao(clienteSimulado());
    expect(nivel.perfil).toBe("leitura");
    expect(banco.consultas).toBe(2);
  });

  it("marca o perfil como não lido quando a conferência do operador falha", async () => {
    banco.operadorFora = true;
    auth.fatores = 1;
    const nivel = await lerNivelSessao(clienteSimulado());
    expect(nivel).toMatchObject({ perfil: null, perfilLido: false, temFator: true });
  });

  it("marca o perfil como não lido quando o banco não responde", async () => {
    banco.fora = true;
    auth.fatores = 1;
    const nivel = await lerNivelSessao(clienteSimulado());
    expect(nivel).toMatchObject({ perfil: null, perfilLido: false, temFator: true });
  });

  it("assume que há fator quando o Auth também não responde", async () => {
    banco.fora = true;
    auth.fatoresFora = true;
    expect((await lerNivelSessao(clienteSimulado())).temFator).toBe(true);
  });

  it("não consulta nada para quem já está em aal2", async () => {
    banco.perfil = "financeiro";
    auth.aal = "aal2";
    auth.fatores = 1;
    const nivel = await lerNivelSessao(clienteSimulado());
    expect(nivel).toMatchObject({ perfil: "financeiro", aal: "aal2", temFator: false });
  });
});

describe("lerNivelSessao sem usuário", () => {
  it("não consulta o banco", async () => {
    auth.logado = false;
    const nivel = await lerNivelSessao(clienteSimulado());
    expect(nivel).toEqual({ usuarioId: null, perfil: null, perfilLido: true, exigeSegundoFator: null, aal: null, temFator: false, subdominio: null });
    expect(banco.consultas).toBe(0);
  });
});

describe("temCookieSessao", () => {
  it("conta o token da sessão, inteiro ou em pedaços", () => {
    expect(temCookieSessao(["sb-local-auth-token"])).toBe(true);
    expect(temCookieSessao(["cliente_ativo", "sb-local-auth-token.0", "sb-local-auth-token.1"])).toBe(true);
  });

  it("o verificador do PKCE e os outros cookies não contam como sessão", () => {
    expect(temCookieSessao(["sb-local-auth-token-code-verifier", "apo_definir_senha"])).toBe(false);
    expect(temCookieSessao([])).toBe(false);
  });
});

describe("conferirSessaoNoAuth", () => {
  const cookies = ["sb-local-auth-token.0", "sb-local-auth-token.1", "sb-local-auth-token-code-verifier", "cliente_ativo"];
  const clienteAuth = (resposta: { data: { user: { id: string } | null }; error: { code: string } | null }) =>
    ({ auth: { getUser: async () => resposta } }) as unknown as SupabaseClient;

  it("mantém a sessão que o Auth confirma", async () => {
    expect(await conferirSessaoNoAuth(clienteAuth({ data: { user: { id: idUsuario } }, error: null }), cookies)).toBeNull();
  });

  const clienteComErro = (erro: { status?: number; code?: string }) =>
    ({ auth: { getUser: async () => ({ data: { user: null }, error: erro }) } }) as unknown as SupabaseClient;

  it("sem usuário e sem erro, o Auth recusou: apaga os cookies da sessão", async () => {
    const cliente = { auth: { getUser: async () => ({ data: { user: null }, error: null }) } } as unknown as SupabaseClient;
    expect((await conferirSessaoNoAuth(cliente, cookies))?.length).toBe(3);
  });

  it("recusa 4xx do Auth, como user_banned, apaga os cookies", async () => {
    expect((await conferirSessaoNoAuth(clienteComErro({ status: 400, code: "user_banned" }), cookies))?.length).toBe(3);
    expect((await conferirSessaoNoAuth(clienteComErro({ status: 403, code: "session_not_found" }), cookies))?.length).toBe(3);
  });

  it("5xx, falha de rede e limite de requisições não apagam os cookies, mas contam como sem usuário", async () => {
    for (const erro of [{ status: 500 }, { status: 503 }, { status: 0 }, {}, { status: 429 }]) {
      expect(await conferirSessaoNoAuth(clienteComErro(erro), cookies)).toEqual([]);
    }
  });

  it("apaga só os cookies da sessão de quem o Auth recusa, como a conta bloqueada", async () => {
    const apagados = await conferirSessaoNoAuth(clienteComErro({ status: 400, code: "user_banned" }), cookies);
    expect(apagados?.map((cookie) => cookie.name)).toEqual(cookies.slice(0, 3));
    expect(apagados?.every((cookie) => cookie.value === "" && cookie.options?.maxAge === 0)).toBe(true);
  });
});

describe("lerNivelSessao conferindo no banco (layout)", () => {
  it("promovido de leitura para perfil que exige: o claim velho diz que não, o banco manda cadastrar o fator", async () => {
    auth.perfilNoClaim = "leitura";
    auth.exigeNoClaim = false;
    banco.perfil = "financeiro";
    banco.exige = true;
    const nivel = await lerNivelSessao(clienteSimulado(), true);
    expect(nivel).toMatchObject({ perfil: "financeiro", perfilLido: true, exigeSegundoFator: true, temFator: false });
    expect(banco.consultas).toBe(2);
  });

  it("promovido que já tem o aplicativo cadastrado vai para a verificação", async () => {
    auth.perfilNoClaim = "leitura";
    auth.exigeNoClaim = false;
    banco.perfil = "financeiro";
    banco.exige = true;
    auth.fatores = 1;
    expect(await lerNivelSessao(clienteSimulado(), true)).toMatchObject({ exigeSegundoFator: true, temFator: true });
  });

  it("sem o parâmetro, confia no claim e não consulta o banco", async () => {
    auth.perfilNoClaim = "leitura";
    auth.exigeNoClaim = false;
    banco.perfil = "financeiro";
    banco.exige = true;
    expect(await lerNivelSessao(clienteSimulado())).toMatchObject({ perfil: "leitura", exigeSegundoFator: false });
    expect(banco.consultas).toBe(0);
  });

  it("em aal2 não consulta o banco", async () => {
    auth.perfilNoClaim = "leitura";
    auth.exigeNoClaim = false;
    auth.aal = "aal2";
    await lerNivelSessao(clienteSimulado(), true);
    expect(banco.consultas).toBe(0);
  });

  it("claim que já exige não consulta o banco", async () => {
    auth.perfilNoClaim = "diretor";
    auth.exigeNoClaim = true;
    await lerNivelSessao(clienteSimulado(), true);
    expect(banco.consultas).toBe(0);
  });

  it("sem usuário não consulta o banco", async () => {
    auth.logado = false;
    await lerNivelSessao(clienteSimulado(), true);
    expect(banco.consultas).toBe(0);
  });

  it("erro numa das consultas marca o perfil como não lido", async () => {
    auth.perfilNoClaim = "leitura";
    auth.exigeNoClaim = false;
    banco.exigeFora = true;
    banco.perfil = "financeiro";
    auth.fatores = 1;
    expect(await lerNivelSessao(clienteSimulado(), true)).toMatchObject({ perfil: null, perfilLido: false, temFator: true });
    banco.exigeFora = false;
    banco.fora = true;
    expect(await lerNivelSessao(clienteSimulado(), true)).toMatchObject({ perfil: null, perfilLido: false });
  });

  it("banco que confirma que não exige mantém o painel liberado", async () => {
    auth.perfilNoClaim = "leitura";
    auth.exigeNoClaim = false;
    banco.perfil = "leitura";
    banco.exige = false;
    expect(await lerNivelSessao(clienteSimulado(), true)).toMatchObject({ perfil: "leitura", exigeSegundoFator: false, temFator: false });
  });
});
