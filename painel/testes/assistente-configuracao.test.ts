import { beforeEach, describe, expect, it, vi } from "vitest";
import { lerNomeAssistente } from "../lib/assistente-configuracao";
import { mensagens } from "../lib/mensagens";

// Banco, Storage, cabeçalhos e atualização da rota são simulados. Aqui se prova o padrão quando não há
// configuração ou a leitura falha, a URL assinada de 10 minutos, e a ordem da ação: valida os bytes, envia,
// grava pela função da 0081, apaga o antigo; e, se a gravação falha, apaga o que acabou de subir.
vi.mock("server-only", () => ({}));
vi.mock("pino", () => ({
  default: Object.assign(() => ({ info: () => {}, warn: () => {}, error: () => {} }), {
    stdTimeFunctions: { isoTime: () => "" },
  }),
}));
vi.mock("next/cache", () => ({ refresh: () => roteador.atualizacoes++ }));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-id-requisicao": "0b7f6f0e-5a8e-4a57-9d43-0c1f8e2b7a81" }),
}));
vi.mock("@/lib/supabase/servidor", () => ({ criarClienteServidor: async () => clienteBanco() }));

const idUsuario = "5f0c2a52-8e0b-4f0e-9d7c-2b1b4a6f3c81";
const tenantSessao = "0e000000-0000-4000-8000-0000000081a1";
const caminhoAntigo = `${tenantSessao}/avatar-1.png`;

type ErroBanco = { code: string; message: string } | null;
type Linha = { nome: string; avatar_caminho: string | null } | null;

const banco = {
  perfil: "diretor" as string | null,
  aal: "aal2",
  linha: null as Linha,
  erroLeitura: null as ErroBanco,
  erroAssinatura: null as { name: string; message: string } | null,
  erroEnvio: null as { name: string; message: string } | null,
  erroGravacao: null as ErroBanco,
  anterior: null as string | null,
  assinadas: [] as { caminho: string; segundos: number }[],
  enviados: [] as { caminho: string; tipo: string | undefined; upsert: boolean | undefined }[],
  apagados: [] as string[][],
  gravacoes: [] as Record<string, unknown>[],
};

const roteador = { atualizacoes: 0 };

function clienteBanco() {
  return {
    auth: {
      getUser: async () => ({ data: { user: { id: idUsuario } } }),
      getClaims: async () => ({
        data: { claims: { sub: idUsuario, aal: banco.aal, app_metadata: { perfil: banco.perfil ?? undefined, tenant_id: tenantSessao } } },
      }),
      mfa: { listFactors: async () => ({ data: { totp: [] }, error: null }) },
    },
    schema: () => ({
      from: () => ({
        select: () => ({
          maybeSingle: async () => ({ data: banco.erroLeitura ? null : banco.linha, error: banco.erroLeitura }),
        }),
      }),
      rpc: async (funcao: string, argumentos: Record<string, unknown> = {}) => {
        if (funcao === "perfil_atual") return { data: banco.perfil, error: null };
        if (funcao === "e_operador") return { data: false, error: null };
        if (funcao === "tenant_atual") return { data: tenantSessao, error: null };
        if (funcao === "registrar_requisicao_painel") return { data: null, error: null };
        if (funcao !== "gravar_assistente_configuracao") throw new Error(`função inesperada: ${funcao}`);
        banco.gravacoes.push(argumentos);
        return banco.erroGravacao ? { data: null, error: banco.erroGravacao } : { data: banco.anterior, error: null };
      },
    }),
    storage: {
      from: (bucket: string) => {
        if (bucket !== "assistente") throw new Error(`bucket inesperado: ${bucket}`);
        return {
          createSignedUrl: async (caminho: string, segundos: number) => {
            banco.assinadas.push({ caminho, segundos });
            if (banco.erroAssinatura) return { data: null, error: banco.erroAssinatura };
            return { data: { signedUrl: `https://projeto.supabase.co/storage/v1/object/sign/assistente/${caminho}?token=t` }, error: null };
          },
          upload: async (caminho: string, _corpo: ArrayBuffer, opcoes?: { contentType?: string; upsert?: boolean }) => {
            banco.enviados.push({ caminho, tipo: opcoes?.contentType, upsert: opcoes?.upsert });
            return banco.erroEnvio ? { data: null, error: banco.erroEnvio } : { data: { path: caminho }, error: null };
          },
          remove: async (caminhos: string[]) => {
            banco.apagados.push(caminhos);
            return { data: [], error: null };
          },
        };
      },
    },
  };
}

// Assinatura, bloco IHDR e bloco IEND: o mínimo que a conferência de imagem inteira aceita.
const bytesPng = [
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
];

function arquivo(bytes: number[] | Uint8Array, nome: string, tipo: string): File {
  return new File([Uint8Array.from(bytes)], nome, { type: tipo });
}

function formulario(campos: Record<string, string | File>): FormData {
  const dados = new FormData();
  for (const [chave, valor] of Object.entries(campos)) dados.append(chave, valor);
  return dados;
}

const estado = { erro: null, aviso: null };

beforeEach(() => {
  Object.assign(banco, {
    perfil: "diretor",
    aal: "aal2",
    linha: null,
    erroLeitura: null,
    erroAssinatura: null,
    erroEnvio: null,
    erroGravacao: null,
    anterior: null,
    assinadas: [],
    enviados: [],
    apagados: [],
    gravacoes: [],
  });
  roteador.atualizacoes = 0;
});

describe("lerConfiguracaoAssistente", () => {
  async function ler() {
    const { lerConfiguracaoAssistente } = await import("../lib/consultas/assistente-configuracao");
    return lerConfiguracaoAssistente();
  }

  it("sem configuração, devolve Assistente e o ícone padrão", async () => {
    expect(await ler()).toEqual({ nome: "Assistente", avatarUrl: null });
    expect(banco.assinadas).toEqual([]);
  });

  it("sem imagem, devolve só o nome e não assina nada", async () => {
    banco.linha = { nome: "Clara", avatar_caminho: null };
    expect(await ler()).toEqual({ nome: "Clara", avatarUrl: null });
    expect(banco.assinadas).toEqual([]);
  });

  it("com imagem, assina a URL por 600 segundos", async () => {
    banco.linha = { nome: "Clara", avatar_caminho: caminhoAntigo };
    const configuracao = await ler();
    expect(configuracao.nome).toBe("Clara");
    expect(configuracao.avatarUrl).toMatch(/^https:\/\/projeto\.supabase\.co\/storage\/v1\/object\/sign\/assistente\//);
    expect(banco.assinadas).toEqual([{ caminho: caminhoAntigo, segundos: 600 }]);
  });

  it("erro de leitura cai no padrão", async () => {
    banco.erroLeitura = { code: "57014", message: "canceling statement due to statement timeout" };
    expect(await ler()).toEqual({ nome: "Assistente", avatarUrl: null });
  });

  it("imagem que não assina mantém o nome e volta ao ícone", async () => {
    banco.linha = { nome: "Clara", avatar_caminho: caminhoAntigo };
    banco.erroAssinatura = { name: "StorageApiError", message: "Object not found" };
    expect(await ler()).toEqual({ nome: "Clara", avatarUrl: null });
  });
});

describe("lerNomeAssistente", () => {
  it("tira os espaços das pontas e aceita de 1 a 40 caracteres", () => {
    expect(lerNomeAssistente("  Clara  ")).toBe("Clara");
    expect(lerNomeAssistente("a".repeat(40))).toBe("a".repeat(40));
    expect(lerNomeAssistente("a".repeat(41))).toBeNull();
    expect(lerNomeAssistente("   ")).toBeNull();
    expect(lerNomeAssistente(null)).toBeNull();
  });
});

describe("salvarAssistente", () => {
  async function salvar(campos: Record<string, string | File>) {
    const { salvarAssistente } = await import("../app/(painel)/assistente/configuracao/acoes");
    return salvarAssistente(estado, formulario(campos));
  }

  it("envia a imagem com o tipo tirado dos bytes, grava e apaga a anterior", async () => {
    banco.anterior = caminhoAntigo;
    // Nome e tipo mentem; vale o que os bytes dizem.
    const resultado = await salvar({ nome: " Clara ", imagem: arquivo(bytesPng, "foto.jpg", "image/jpeg") });
    expect(resultado).toEqual({ erro: null, aviso: mensagens.assistenteConfiguracao.salvo });
    expect(banco.enviados).toHaveLength(1);
    expect(banco.enviados[0].caminho).toMatch(new RegExp(`^${tenantSessao}/avatar-[0-9]{1,16}\\.png$`));
    expect(banco.enviados[0]).toMatchObject({ tipo: "image/png", upsert: false });
    expect(banco.gravacoes).toEqual([{ p_nome: "Clara", p_avatar_caminho: banco.enviados[0].caminho, p_remover_avatar: false }]);
    expect(banco.apagados).toEqual([[caminhoAntigo]]);
    expect(roteador.atualizacoes).toBe(1);
  });

  it("só o nome: não envia nada e não apaga a imagem em uso", async () => {
    expect(await salvar({ nome: "Clara", imagem: arquivo([], "", "application/octet-stream") })).toMatchObject({ erro: null });
    expect(banco.enviados).toEqual([]);
    expect(banco.gravacoes).toEqual([{ p_nome: "Clara", p_avatar_caminho: null, p_remover_avatar: false }]);
    expect(banco.apagados).toEqual([]);
  });

  it("remover a imagem grava sem caminho e apaga a que saiu", async () => {
    banco.anterior = caminhoAntigo;
    expect(await salvar({ nome: "Clara", remover: "1" })).toMatchObject({ erro: null });
    expect(banco.gravacoes).toEqual([{ p_nome: "Clara", p_avatar_caminho: null, p_remover_avatar: true }]);
    expect(banco.apagados).toEqual([[caminhoAntigo]]);
  });

  it("bytes falsos com extensão e tipo de imagem são recusados antes do envio", async () => {
    const falso = arquivo(Array.from(new TextEncoder().encode("<svg onload=alert(1)>")), "foto.png", "image/png");
    expect(await salvar({ nome: "Clara", imagem: falso })).toEqual({ erro: mensagens.assistenteConfiguracao.imagemInvalida, aviso: null });
    expect(banco.enviados).toEqual([]);
    expect(banco.gravacoes).toEqual([]);
  });

  it("assinatura de PNG seguida de lixo é recusada antes do envio", async () => {
    const corrompida = arquivo([...bytesPng.slice(0, 8), 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], "foto.png", "image/png");
    expect(await salvar({ nome: "Clara", imagem: corrompida })).toEqual({ erro: mensagens.assistenteConfiguracao.imagemInvalida, aviso: null });
    expect(banco.enviados).toEqual([]);
  });

  it("arquivo acima de 256 KB é recusado mesmo sendo PNG", async () => {
    const grande = new Uint8Array(256 * 1024 + 1);
    grande.set(bytesPng);
    expect(await salvar({ nome: "Clara", imagem: arquivo(grande, "grande.png", "image/png") })).toEqual({
      erro: mensagens.assistenteConfiguracao.imagemInvalida,
      aviso: null,
    });
    expect(banco.enviados).toEqual([]);
  });

  it("nome vazio é recusado sem tocar no banco", async () => {
    expect(await salvar({ nome: "   " })).toEqual({ erro: mensagens.assistenteConfiguracao.nomeInvalido, aviso: null });
    expect(banco.gravacoes).toEqual([]);
  });

  it("imagem nova junto com remover é recusada", async () => {
    expect(await salvar({ nome: "Clara", remover: "1", imagem: arquivo(bytesPng, "a.png", "image/png") })).toEqual({
      erro: mensagens.assistenteConfiguracao.imagemERemocao,
      aviso: null,
    });
    expect(banco.enviados).toEqual([]);
  });

  it("gravação recusada apaga o arquivo recém-enviado e não mostra o texto do banco", async () => {
    banco.erroGravacao = { code: "22023", message: "caminho da imagem fora da pasta do cliente" };
    const resultado = await salvar({ nome: "Clara", imagem: arquivo(bytesPng, "a.png", "image/png") });
    expect(resultado).toEqual({ erro: mensagens.assistenteConfiguracao.dadosInvalidos, aviso: null });
    expect(banco.apagados).toEqual([[banco.enviados[0].caminho]]);
    expect(roteador.atualizacoes).toBe(0);
  });

  it("envio que falha não chama a gravação", async () => {
    banco.erroEnvio = { name: "StorageApiError", message: "mime type not supported" };
    const resultado = await salvar({ nome: "Clara", imagem: arquivo(bytesPng, "a.png", "image/png") });
    expect(resultado).toEqual({ erro: mensagens.assistenteConfiguracao.envioIndisponivel, aviso: null });
    expect(banco.gravacoes).toEqual([]);
  });

  it.each([
    ["financeiro", "aal2"],
    ["diretor", "aal1"],
  ])("%s em %s é recusado antes de enviar ou gravar", async (perfil, aal) => {
    banco.perfil = perfil;
    banco.aal = aal;
    expect(await salvar({ nome: "Clara", imagem: arquivo(bytesPng, "a.png", "image/png") })).toEqual({
      erro: mensagens.assistenteConfiguracao.semPermissao,
      aviso: null,
    });
    expect(banco.enviados).toEqual([]);
    expect(banco.gravacoes).toEqual([]);
  });
});
