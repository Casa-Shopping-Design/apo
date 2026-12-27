import { beforeEach, describe, expect, it, vi } from "vitest";
import { mensagens } from "../lib/mensagens";

// Banco, Auth, cabeçalhos, atualização da rota e redirecionamento simulados. O que se prova: o aceite troca o
// cliente ativo e renova o JWT antes de ir para a visão geral, a recusa fica na tela, nenhuma recusa mostra o
// texto do banco, e quem deve o segundo fator não responde convite só com a senha.
vi.mock("server-only", () => ({}));
vi.mock("pino", () => ({
  default: Object.assign(() => ({ info: () => {}, warn: () => {}, error: () => {} }), {
    stdTimeFunctions: { isoTime: () => "" },
  }),
}));
vi.mock("next/cache", () => ({ refresh: () => estadoTeste.atualizacoes++ }));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (destino: string) => {
    estadoTeste.destino = destino;
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-id-requisicao": "0b7f6f0e-5a8e-4a57-9d43-0c1f8e2b7a72", "x-forwarded-for": ipCliente }),
}));
vi.mock("@/lib/supabase/servidor", () => ({ criarClienteServidor: async () => clienteBanco() }));
vi.mock("@/lib/supabase/sessao", () => ({ lerNivelSessao: async () => ({ ...sessao }) }));

const ipCliente = "203.0.113.72";
const idUsuario = "5f0c2a52-8e0b-4f0e-9d7c-2b1b4a6f3c72";
const tenantConvite = "0e000000-0000-4000-8000-0000000071b0";

type ErroBanco = { code: string; message: string; hint?: string | null } | null;

const sessaoDiretorComFator = {
  usuarioId: idUsuario,
  perfil: "diretor" as string | null,
  perfilLido: true,
  exigeSegundoFator: true as boolean | null,
  aal: "aal2" as string | null,
  temFator: true,
};
const sessao = { ...sessaoDiretorComFator };

const estadoTeste = {
  usuarioLogado: true,
  erros: {} as Record<string, ErroBanco>,
  chamadas: [] as { funcao: string; argumentos: Record<string, unknown> }[],
  renovacoes: 0,
  atualizacoes: 0,
  destino: null as string | null,
};

function clienteBanco() {
  return {
    auth: {
      getUser: async () => ({ data: { user: estadoTeste.usuarioLogado ? { id: idUsuario } : null } }),
      refreshSession: async () => {
        estadoTeste.renovacoes++;
        return { error: null };
      },
    },
    schema: () => ({
      rpc: async (funcao: string, argumentos: Record<string, unknown> = {}) => {
        if (funcao === "registrar_requisicao_painel") return { data: null, error: null };
        estadoTeste.chamadas.push({ funcao, argumentos });
        return { data: null, error: estadoTeste.erros[funcao] ?? null };
      },
    }),
  };
}

function formulario(campos: Record<string, string>): FormData {
  const dados = new FormData();
  for (const [chave, valor] of Object.entries(campos)) dados.append(chave, valor);
  return dados;
}

const estado = { erro: null, aviso: null };

async function acoes() {
  return import("../app/(painel)/convites/acoes");
}

beforeEach(() => {
  Object.assign(estadoTeste, { usuarioLogado: true, erros: {}, chamadas: [], renovacoes: 0, atualizacoes: 0, destino: null });
  Object.assign(sessao, sessaoDiretorComFator);
});

describe("responderConvite", () => {
  it("aceite grava o vínculo, troca o cliente ativo, renova o JWT e abre a visão geral", async () => {
    const { responderConvite } = await acoes();
    await expect(responderConvite(estado, formulario({ cliente: tenantConvite, resposta: "aceitar" }))).rejects.toThrow("NEXT_REDIRECT");
    expect(estadoTeste.chamadas).toEqual([
      { funcao: "responder_convite", argumentos: { p_tenant: tenantConvite, p_aceitar: true, p_ip: ipCliente } },
      { funcao: "escolher_tenant", argumentos: { p_tenant: tenantConvite } },
    ]);
    expect(estadoTeste.renovacoes).toBe(1);
    expect(estadoTeste.destino).toBe("/");
  });

  it("recusa fica na tela, sem trocar de cliente", async () => {
    const { responderConvite } = await acoes();
    const resultado = await responderConvite(estado, formulario({ cliente: tenantConvite, resposta: "recusar" }));
    expect(resultado).toEqual({ erro: null, aviso: mensagens.convites.recusado });
    expect(estadoTeste.chamadas.map((chamada) => chamada.funcao)).toEqual(["responder_convite"]);
    expect(estadoTeste.renovacoes).toBe(0);
    expect(estadoTeste.atualizacoes).toBe(1);
  });

  it.each(["aceitar", "recusar"])("diretor só com a senha não consegue %s o convite, e nada chega ao banco", async (resposta) => {
    sessao.aal = "aal1";
    const { responderConvite } = await acoes();
    expect(await responderConvite(estado, formulario({ cliente: tenantConvite, resposta }))).toEqual({
      erro: mensagens.convites.semSegundoFator,
      aviso: null,
    });
    expect(estadoTeste.chamadas).toEqual([]);
    expect(estadoTeste.renovacoes).toBe(0);
    expect(estadoTeste.destino).toBeNull();
  });

  it("quem ainda não cadastrou o aplicativo também fica na barreira", async () => {
    Object.assign(sessao, { aal: "aal1", temFator: false });
    const { responderConvite } = await acoes();
    expect((await responderConvite(estado, formulario({ cliente: tenantConvite, resposta: "aceitar" }))).erro).toBe(
      mensagens.convites.semSegundoFator,
    );
    expect(estadoTeste.chamadas).toEqual([]);
  });

  it("perfil sem exigência de segundo fator aceita o convite só com a senha", async () => {
    Object.assign(sessao, { perfil: "leitura", exigeSegundoFator: false, aal: "aal1", temFator: false });
    const { responderConvite } = await acoes();
    await expect(responderConvite(estado, formulario({ cliente: tenantConvite, resposta: "aceitar" }))).rejects.toThrow("NEXT_REDIRECT");
    expect(estadoTeste.chamadas.map((chamada) => chamada.funcao)).toEqual(["responder_convite", "escolher_tenant"]);
  });

  it("sem usuário, cliente fora do formato ou resposta desconhecida não chegam ao banco", async () => {
    const { responderConvite } = await acoes();
    expect((await responderConvite(estado, formulario({ cliente: "1 or 1=1", resposta: "aceitar" }))).erro).toBe(
      mensagens.convites.indisponivel,
    );
    expect((await responderConvite(estado, formulario({ cliente: tenantConvite, resposta: "talvez" }))).erro).toBe(
      mensagens.convites.indisponivel,
    );
    estadoTeste.usuarioLogado = false;
    expect((await responderConvite(estado, formulario({ cliente: tenantConvite, resposta: "aceitar" }))).erro).toBe(
      mensagens.convites.indisponivel,
    );
    expect(estadoTeste.chamadas).toEqual([]);
  });

  it("convite vencido, limite do plano e falha do banco viram mensagens sem o texto do banco", async () => {
    const { responderConvite } = await acoes();
    estadoTeste.erros.responder_convite = { code: "PT404", message: "Convite não encontrado.", hint: "convite" };
    expect((await responderConvite(estado, formulario({ cliente: tenantConvite, resposta: "aceitar" }))).erro).toBe(
      mensagens.convites.naoEncontrado,
    );
    estadoTeste.erros.responder_convite = { code: "PT403", message: "Limite de usuários do plano.", hint: "limite" };
    expect((await responderConvite(estado, formulario({ cliente: tenantConvite, resposta: "aceitar" }))).erro).toBe(
      mensagens.convites.limitePlano,
    );
    estadoTeste.erros.responder_convite = { code: "57014", message: "canceling statement due to statement timeout" };
    const falha = await responderConvite(estado, formulario({ cliente: tenantConvite, resposta: "aceitar" }));
    expect(falha.erro).toBe(mensagens.convites.indisponivel);
    expect(estadoTeste.renovacoes).toBe(0);
    expect(estadoTeste.destino).toBeNull();
  });
});
