import { beforeEach, describe, expect, it, vi } from "vitest";
import { mensagens } from "../lib/mensagens";

// Só o banco, o Auth admin, os cabeçalhos e a atualização da rota são simulados. As ações conferem a sessão e
// chamam as funções da 0071, que conferem de novo; aqui se prova a ordem (convite gravado antes do Auth admin),
// que o aviso não muda com a conta existir ou não, e que nenhuma recusa mostra o texto do banco.
vi.mock("server-only", () => ({}));
vi.mock("pino", () => ({
  default: Object.assign(() => ({ info: () => {}, warn: () => {}, error: () => {} }), {
    stdTimeFunctions: { isoTime: () => "" },
  }),
}));
vi.mock("next/cache", () => ({ refresh: () => roteador.atualizacoes++ }));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-id-requisicao": idRequisicao, "x-forwarded-for": `${ipCliente}, 10.1.2.3` }),
}));
vi.mock("@/lib/supabase/servidor", () => ({ criarClienteServidor: async () => clienteBanco() }));
vi.mock("@/lib/supabase/administrador", () => ({
  enviarConvite: async (email: string) => {
    banco.convites.push(email);
    return { resultado: banco.resultadoConvite, codigo: null };
  },
}));

const idRequisicao = "0b7f6f0e-5a8e-4a57-9d43-0c1f8e2b7a71";
const ipCliente = "203.0.113.71";
const idUsuario = "5f0c2a52-8e0b-4f0e-9d7c-2b1b4a6f3c71";
const idAlvo = "0a000000-0000-4000-8000-00000000c071";
const tenantSessao = "0e000000-0000-4000-8000-0000000071a0";
const obraA = "0c000000-0000-4000-8000-0000000071a1";
const obraB = "0c000000-0000-4000-8000-0000000071a2";

type ErroBanco = { code: string; message: string; hint?: string | null } | null;
type Chamada = { funcao: string; argumentos: Record<string, unknown> };

const banco = {
  usuarioLogado: true,
  perfil: "diretor" as string | null,
  aal: "aal2",
  // Fila de respostas por função: cada chamada consome a primeira; vazia, responde sem erro.
  erros: {} as Record<string, ErroBanco[]>,
  chamadas: [] as Chamada[],
  convites: [] as string[],
  resultadoConvite: "enviado" as string,
};

const roteador = { atualizacoes: 0 };

function clienteBanco() {
  return {
    auth: {
      getUser: async () => ({ data: { user: banco.usuarioLogado ? { id: idUsuario } : null } }),
      getClaims: async () => ({
        data: banco.usuarioLogado
          ? {
              claims: {
                sub: idUsuario,
                aal: banco.aal,
                app_metadata: { perfil: banco.perfil ?? undefined, tenant_id: banco.perfil ? tenantSessao : undefined },
              },
            }
          : null,
      }),
      mfa: { listFactors: async () => ({ data: { totp: [] }, error: null }) },
    },
    schema: () => ({
      rpc: async (funcao: string, argumentos: Record<string, unknown> = {}) => {
        if (funcao === "perfil_atual") return { data: banco.perfil, error: null };
        if (funcao === "e_operador") return { data: false, error: null };
        if (funcao === "tenant_atual") return { data: tenantSessao, error: null };
        if (funcao === "registrar_requisicao_painel") return { data: null, error: null };
        banco.chamadas.push({ funcao, argumentos });
        const erro = banco.erros[funcao]?.shift() ?? null;
        if (erro) return { data: null, error: erro };
        return { data: null, error: null };
      },
    }),
  };
}

function formulario(campos: Record<string, string | string[]>): FormData {
  const dados = new FormData();
  for (const [chave, valor] of Object.entries(campos)) {
    for (const item of Array.isArray(valor) ? valor : [valor]) dados.append(chave, item);
  }
  return dados;
}

function funcoesChamadas(): string[] {
  return banco.chamadas.map((chamada) => chamada.funcao);
}

function chamadas(funcao: string): Record<string, unknown>[] {
  return banco.chamadas.filter((item) => item.funcao === funcao).map((item) => item.argumentos);
}

const estado = { erro: null, aviso: null };

async function acoes() {
  return import("../app/(painel)/usuarios/acoes");
}

beforeEach(() => {
  Object.assign(banco, {
    usuarioLogado: true,
    perfil: "diretor",
    aal: "aal2",
    erros: {},
    chamadas: [],
    convites: [],
    resultadoConvite: "enviado",
  });
  roteador.atualizacoes = 0;
});

describe("convidarUsuario", () => {
  const campos = { email: "  Nova.Gerente@Construtora.invalid ", perfil: "gerente_obra", obras: [obraA, obraB, obraA] };
  const argumentos = { p_email: "nova.gerente@construtora.invalid", p_perfil: "gerente_obra", p_obras: [obraA, obraB], p_ip: ipCliente };

  it("grava o convite no banco e só depois pede o e-mail ao Auth admin", async () => {
    const { convidarUsuario } = await acoes();
    const resultado = await convidarUsuario(estado, formulario(campos));
    expect(resultado).toEqual({ erro: null, aviso: mensagens.usuarios.conviteEnviado });
    expect(chamadas("convidar_usuario")).toEqual([argumentos]);
    expect(banco.convites).toEqual(["nova.gerente@construtora.invalid"]);
    expect(roteador.atualizacoes).toBe(1);
  });

  it("conta que já existe recebe o mesmo aviso de conta nova", async () => {
    banco.resultadoConvite = "conta_existente";
    const { convidarUsuario } = await acoes();
    expect(await convidarUsuario(estado, formulario(campos))).toEqual({ erro: null, aviso: mensagens.usuarios.conviteEnviado });
    expect(funcoesChamadas()).toEqual(["convidar_usuario"]);
  });

  it("diretor e financeiro entram sem lista de obras, porque veem todas", async () => {
    const { convidarUsuario } = await acoes();
    await convidarUsuario(estado, formulario({ ...campos, perfil: "financeiro" }));
    expect(chamadas("convidar_usuario")[0]).toMatchObject({ p_perfil: "financeiro", p_obras: [] });
  });

  it.each([
    ["sem usuário", { usuarioLogado: false }],
    ["financeiro", { perfil: "financeiro" }],
    ["gerente de obra", { perfil: "gerente_obra" }],
    ["diretor só com a senha", { aal: "aal1" }],
  ])("%s não chega ao banco nem ao Auth admin", async (_caso, mudanca) => {
    Object.assign(banco, mudanca);
    const { convidarUsuario } = await acoes();
    expect(await convidarUsuario(estado, formulario(campos))).toEqual({ erro: mensagens.usuarios.semPermissao, aviso: null });
    expect(funcoesChamadas()).toEqual([]);
    expect(banco.convites).toEqual([]);
  });

  it.each([
    ["e-mail fora do formato", { email: "sem arroba" }, mensagens.usuarios.emailInvalido],
    ["perfil fora da lista", { perfil: "administrador" }, mensagens.usuarios.perfilInvalido],
    ["obra fora do formato", { obras: ["1 or 1=1"] }, mensagens.usuarios.obraInvalida],
  ])("%s é recusado sem chamar o banco", async (_caso, mudanca, mensagem) => {
    const { convidarUsuario } = await acoes();
    expect((await convidarUsuario(estado, formulario({ ...campos, ...mudanca }))).erro).toBe(mensagem);
    expect(funcoesChamadas()).toEqual([]);
  });

  it("recusa do banco não chega ao Auth admin e não mostra o texto do banco", async () => {
    banco.erros.convidar_usuario = [{ code: "PT409", message: "Pessoa já tem acesso.", hint: "ja_tem_acesso" }];
    const { convidarUsuario } = await acoes();
    expect((await convidarUsuario(estado, formulario(campos))).erro).toBe(mensagens.usuarios.jaTemAcesso);

    banco.erros.convidar_usuario = [{ code: "42501", message: "Obra fora deste cliente.", hint: "obra" }];
    expect((await convidarUsuario(estado, formulario(campos))).erro).toBe(mensagens.usuarios.obraInvalida);

    banco.erros.convidar_usuario = [{ code: "PT403", message: "Limite de usuários do plano.", hint: "limite" }];
    expect((await convidarUsuario(estado, formulario(campos))).erro).toBe(mensagens.usuarios.limitePlano);
    expect(banco.convites).toEqual([]);
    expect(roteador.atualizacoes).toBe(0);
  });

  it("e-mail que não sai do Auth avisa que o convite ficou registrado e pede outro envio", async () => {
    const { convidarUsuario } = await acoes();
    banco.resultadoConvite = "limite_envio";
    expect((await convidarUsuario(estado, formulario(campos))).erro).toBe(mensagens.usuarios.limiteEnvio);
    banco.resultadoConvite = "sem_chave";
    expect((await convidarUsuario(estado, formulario(campos))).erro).toBe(mensagens.usuarios.conviteIndisponivel);
    banco.resultadoConvite = "indisponivel";
    expect((await convidarUsuario(estado, formulario(campos))).erro).toBe(mensagens.usuarios.conviteIndisponivel);
    expect(chamadas("convidar_usuario")).toHaveLength(3);
    expect(roteador.atualizacoes).toBe(3);
  });
});

describe("cancelarConvite", () => {
  it("cancela pelo e-mail normalizado", async () => {
    const { cancelarConvite } = await acoes();
    const resultado = await cancelarConvite(estado, formulario({ email: " Nova@Construtora.invalid" }));
    expect(resultado).toEqual({ erro: null, aviso: mensagens.usuarios.conviteCancelado });
    expect(chamadas("cancelar_convite")).toEqual([{ p_email: "nova@construtora.invalid" }]);
  });

  it("e-mail fora do formato e perfil sem permissão não chegam ao banco", async () => {
    const { cancelarConvite } = await acoes();
    expect((await cancelarConvite(estado, formulario({ email: "x" }))).erro).toBe(mensagens.usuarios.pessoaInvalida);
    banco.perfil = "financeiro";
    expect((await cancelarConvite(estado, formulario({ email: "a@b.cd" }))).erro).toBe(mensagens.usuarios.semPermissao);
    expect(funcoesChamadas()).toEqual([]);
  });
});

describe("alterarPerfil", () => {
  it("diretor em aal2 troca o perfil da pessoa", async () => {
    const { alterarPerfil } = await acoes();
    const resultado = await alterarPerfil(estado, formulario({ usuario: idAlvo, perfil: "leitura" }));
    expect(resultado).toEqual({ erro: null, aviso: mensagens.usuarios.perfilAlterado });
    expect(chamadas("alterar_perfil_usuario")).toEqual([{ p_usuario: idAlvo, p_perfil: "leitura" }]);
  });

  it("pessoa ou perfil fora do formato não chegam ao banco", async () => {
    const { alterarPerfil } = await acoes();
    expect((await alterarPerfil(estado, formulario({ usuario: "x", perfil: "leitura" }))).erro).toBe(mensagens.usuarios.pessoaInvalida);
    expect((await alterarPerfil(estado, formulario({ usuario: idAlvo, perfil: "dono" }))).erro).toBe(mensagens.usuarios.perfilInvalido);
    expect(funcoesChamadas()).toEqual([]);
  });

  it("rebaixar a si mesmo e deixar o cliente sem diretor viram mensagens claras", async () => {
    const { alterarPerfil } = await acoes();
    banco.erros.alterar_perfil_usuario = [{ code: "PT409", message: "O diretor não muda o próprio perfil.", hint: "proprio" }];
    expect((await alterarPerfil(estado, formulario({ usuario: idUsuario, perfil: "leitura" }))).erro).toBe(mensagens.usuarios.proprio);
    banco.erros.alterar_perfil_usuario = [{ code: "PT409", message: "Cliente ficaria sem diretor.", hint: "ultimo_diretor" }];
    expect((await alterarPerfil(estado, formulario({ usuario: idAlvo, perfil: "leitura" }))).erro).toBe(mensagens.usuarios.ultimoDiretor);
  });

  it("pessoa de outro cliente recebe a mensagem de permissão", async () => {
    banco.erros.alterar_perfil_usuario = [{ code: "42501", message: "Pessoa fora deste cliente.", hint: "pessoa" }];
    const { alterarPerfil } = await acoes();
    expect((await alterarPerfil(estado, formulario({ usuario: idAlvo, perfil: "leitura" }))).erro).toBe(mensagens.usuarios.pessoaInvalida);
  });
});

describe("liberarObra", () => {
  it("liga e desliga a obra com o valor do formulário", async () => {
    const { liberarObra } = await acoes();
    expect((await liberarObra(estado, formulario({ usuario: idAlvo, obra: obraA, liberar: "1" }))).aviso).toBe(mensagens.usuarios.obraLiberada);
    expect((await liberarObra(estado, formulario({ usuario: idAlvo, obra: obraA, liberar: "0" }))).aviso).toBe(mensagens.usuarios.obraRetirada);
    expect(chamadas("liberar_obra_usuario")).toEqual([
      { p_usuario: idAlvo, p_centro_custo: obraA, p_liberar: true },
      { p_usuario: idAlvo, p_centro_custo: obraA, p_liberar: false },
    ]);
  });

  it("obra fora do formato ou pedido sem direção não chega ao banco", async () => {
    const { liberarObra } = await acoes();
    expect((await liberarObra(estado, formulario({ usuario: idAlvo, obra: "abc", liberar: "1" }))).erro).toBe(mensagens.usuarios.obraInvalida);
    expect((await liberarObra(estado, formulario({ usuario: idAlvo, obra: obraA, liberar: "talvez" }))).erro).toBe(mensagens.usuarios.obraInvalida);
    expect(funcoesChamadas()).toEqual([]);
  });

  it("gerente de obra não libera obra", async () => {
    banco.perfil = "gerente_obra";
    const { liberarObra } = await acoes();
    expect((await liberarObra(estado, formulario({ usuario: idAlvo, obra: obraA, liberar: "1" }))).erro).toBe(mensagens.usuarios.semPermissao);
    expect(funcoesChamadas()).toEqual([]);
  });
});

describe("alterarSituacao", () => {
  it("bloqueia e reativa", async () => {
    const { alterarSituacao } = await acoes();
    expect((await alterarSituacao(estado, formulario({ usuario: idAlvo, situacao: "bloqueado" }))).aviso).toBe(mensagens.usuarios.contaBloqueada);
    expect((await alterarSituacao(estado, formulario({ usuario: idAlvo, situacao: "ativo" }))).aviso).toBe(mensagens.usuarios.contaReativada);
    expect(chamadas("alterar_situacao_usuario")).toEqual([
      { p_usuario: idAlvo, p_situacao: "bloqueado" },
      { p_usuario: idAlvo, p_situacao: "ativo" },
    ]);
  });

  it("situação fora da lista não chega ao banco", async () => {
    const { alterarSituacao } = await acoes();
    expect((await alterarSituacao(estado, formulario({ usuario: idAlvo, situacao: "suspenso" }))).erro).toBe(mensagens.usuarios.indisponivel);
    expect(funcoesChamadas()).toEqual([]);
  });

  it("pessoa de outro cliente, conta própria e falha do banco viram mensagens sem o texto do banco", async () => {
    const { alterarSituacao } = await acoes();
    banco.erros.alterar_situacao_usuario = [{ code: "PT409", message: "Pessoa com acesso a outro cliente.", hint: "outro_cliente" }];
    expect((await alterarSituacao(estado, formulario({ usuario: idAlvo, situacao: "bloqueado" }))).erro).toBe(mensagens.usuarios.outroCliente);
    banco.erros.alterar_situacao_usuario = [{ code: "42501", message: "Confirme o segundo fator.", hint: "segundo_fator" }];
    expect((await alterarSituacao(estado, formulario({ usuario: idAlvo, situacao: "bloqueado" }))).erro).toBe(mensagens.usuarios.semPermissao);
    banco.erros.alterar_situacao_usuario = [{ code: "57014", message: "canceling statement due to statement timeout" }];
    const falha = await alterarSituacao(estado, formulario({ usuario: idAlvo, situacao: "bloqueado" }));
    expect(falha.erro).toBe(mensagens.usuarios.indisponivel);
    expect(falha.erro).not.toContain("statement");
    expect(roteador.atualizacoes).toBe(0);
  });
});
