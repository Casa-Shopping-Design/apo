import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { EstadoCadastro } from "../app/seguranca/segundo-fator/acoes";

const palco = vi.hoisted(() => ({ estado: null as unknown }));

// As ações de servidor puxam cookies, Auth e banco; a tela só precisa da referência delas.
vi.mock("@/app/seguranca/segundo-fator/acoes", () => ({ cadastrarSegundoFator: vi.fn() }));
vi.mock("@/app/(painel)/usuarios/acoes", () => ({
  alterarPerfil: vi.fn(),
  alterarSituacao: vi.fn(),
  cancelarConvite: vi.fn(),
  convidarUsuario: vi.fn(),
  liberarObra: vi.fn(),
}));
vi.mock("@/app/(painel)/auditoria/acoes", () => ({ encerrarSessoes: vi.fn() }));
vi.mock("@/lib/envio-sem-perda", async (original) => ({
  ...(await original<typeof import("../lib/envio-sem-perda")>()),
  useEnvioSemPerda: (_acao: unknown, estadoInicial: unknown) => ({
    estado: palco.estado ?? estadoInicial,
    acao: () => {},
    aoEnviar: () => {},
    enviando: false,
  }),
}));

import { CadastroSegundoFator } from "../componentes/CadastroSegundoFator";
import { TabelaUsuarios } from "../componentes/GestaoUsuarios";
import { SessoesAtivas } from "../componentes/SessoesAtivas";
import { TabelaAuditoria } from "../componentes/TabelaAuditoria";
import { mensagemFalhaEnvio } from "../lib/envio-sem-perda";
import { mensagens } from "../lib/mensagens";
import type { FiltroAuditoria, LinhaAuditoria } from "../lib/trilha-auditoria";
import type { UsuarioCliente } from "../lib/usuarios-cliente";

const raizPainel = join(__dirname, "..");

describe("mensagemFalhaEnvio", () => {
  it("fetch que não saiu ou caiu no caminho vira aviso de conexão", () => {
    expect(mensagemFalhaEnvio(new TypeError("Failed to fetch"), true)).toBe(mensagens.envio.semConexao);
  });

  it("navegador sem rede vira aviso de conexão, seja qual for o erro", () => {
    expect(mensagemFalhaEnvio(new Error("qualquer"), false)).toBe(mensagens.envio.semConexao);
  });

  it("erro do servidor com rede no ar pede para tentar de novo, sem repassar o texto do erro", () => {
    const mensagem = mensagemFalhaEnvio(new Error("relation app.usuario does not exist"), true);
    expect(mensagem).toBe(mensagens.envio.indisponivel);
    expect(mensagem).not.toContain("relation");
  });
});

describe("useEnvioSemPerda", () => {
  const fonte = readFileSync(join(raizPainel, "lib", "envio-sem-perda.ts"), "utf8");

  it("relança os erros internos do Next antes de tratar a falha como erro de envio", () => {
    const captura = fonte.slice(fonte.indexOf("catch (falha)"));
    expect(captura.indexOf("unstable_rethrow(falha)")).toBeGreaterThan(-1);
    expect(captura.indexOf("unstable_rethrow(falha)")).toBeLessThan(captura.indexOf("mensagemFalhaEnvio(falha"));
  });

  it("não guarda o que foi digitado fora do DOM", () => {
    expect(fonte).not.toMatch(/sessionStorage|localStorage|document\.cookie/);
  });
});

function estadoCadastro(uriAutenticador: string | null): EstadoCadastro {
  return {
    fatorId: "fator-de-teste",
    qrCode: "data:image/svg+xml;utf8,<svg/>",
    segredo: "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567",
    uriAutenticador,
    erro: null,
  };
}

function desenharCadastro(uriAutenticador: string | null): string {
  palco.estado = estadoCadastro(uriAutenticador);
  const html = renderToStaticMarkup(createElement(CadastroSegundoFator));
  palco.estado = null;
  return html;
}

describe("CadastroSegundoFator", () => {
  it("mostra o link do autenticador quando o endereço é otpauth", () => {
    const html = desenharCadastro("otpauth://totp/APO:diretor@teste.invalid?secret=ABCDEFGHIJKLMNOPQRSTUVWXYZ234567&amp;issuer=APO");
    expect(html).toContain('href="otpauth://totp/APO:diretor@teste.invalid');
    expect(html).toContain("Abrir no aplicativo autenticador");
  });

  it("não cria link para endereço de outro esquema nem quando o Auth não devolve endereço", () => {
    for (const uri of ["javascript:alert(1)", "https://exemplo.invalid/otpauth://totp/", null]) {
      expect(desenharCadastro(uri)).not.toContain("Abrir no aplicativo autenticador");
    }
  });

  it("mantém o que o teste ponta a ponta procura e entrega a chave sem espaço no texto", () => {
    const html = desenharCadastro(null);
    expect(html).toContain("Não consegue ler o código? Digite a chave");
    expect(html).toContain('id="codigo"');
    expect(html).toContain("Confirmar e entrar");
    const trecho = /<details[^>]*>[^]*<code[^>]*>([^]*)<\/code>/.exec(html)?.[1] ?? "";
    // Junta só o texto dos grupos da chave; tirar as marcas com replace deixaria passar marca aninhada.
    const chave = [...trecho.matchAll(/>([A-Z2-7]+)</g)].map((grupo) => grupo[1]).join("");
    expect(chave).toBe("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567");
  });
});

const usuarios: UsuarioCliente[] = [
  { usuarioId: "u-diretor", email: "diretor@teste.invalid", perfil: "diretor", situacao: "ativo", ultimoAcesso: null, criadoEm: null, obras: [] },
  { usuarioId: "u-gerente", email: "gerente@teste.invalid", perfil: "gerente_obra", situacao: "ativo", ultimoAcesso: null, criadoEm: null, obras: [] },
  { usuarioId: null, email: "convidada@teste.invalid", perfil: "leitura", situacao: "pendente", ultimoAcesso: null, criadoEm: null, obras: [] },
];

const filtro: FiltroAuditoria = {
  de: "2026-12-18",
  ate: "2026-12-24",
  pessoa: null,
  evento: null,
  cliente: null,
  antesEm: null,
  antesOrigem: null,
  antesId: null,
  periodoAjustado: false,
};

const linha: LinhaAuditoria = {
  origem: "evento",
  id: 1,
  tenantId: null,
  evento: "entrada",
  atorId: null,
  atorPapel: "sistema",
  alvoId: null,
  detalhes: {},
  texto: null,
  ip: "203.0.113.7",
  registradoEm: "2026-12-24T16:00:00Z",
};

// Texto sr-only é absoluto: fora de uma moldura posicionada ele escapa da rolagem e alarga a página no celular.
function moldurasSemPosicao(html: string): string[] {
  return [...html.matchAll(/class="([^"]*overflow-x-auto[^"]*)"/g)].map((achado) => achado[1]).filter((classes) => !/\brelative\b/.test(classes));
}

describe("telas de usuários e auditoria no celular", () => {
  it("usuários: lista em cartões para tela estreita e tabela escondida até xl", () => {
    const html = renderToStaticMarkup(
      createElement(TabelaUsuarios, { usuarios, obras: [{ id: "o-1", nome: "Residencial Aurora" }], usuarioAtual: "u-diretor" }),
    );
    expect(html).toMatch(/<ul[^>]*class="[^"]*xl:hidden/);
    expect(html).toMatch(/class="[^"]*\bhidden\b[^"]*overflow-x-auto[^"]*xl:block/);
    expect(moldurasSemPosicao(html)).toEqual([]);
    // Uma vez no cartão e uma na tabela; o próprio diretor e o convite não ganham botão de bloquear.
    expect(html.match(/aria-label="Bloquear gerente@teste\.invalid"/g)).toHaveLength(2);
    expect(html).not.toContain('aria-label="Bloquear diretor@teste.invalid"');
    expect(html.match(/aria-label="Cancelar convite de convidada@teste\.invalid"/g)).toHaveLength(2);
  });

  it("sessões: encerrar começa por um botão que não envia formulário", () => {
    const html = renderToStaticMarkup(
      createElement(SessoesAtivas, {
        sessoes: [{ usuarioId: "u-gerente", email: "gerente@teste.invalid", perfil: "gerente_obra", sessoes: 2, ultimaAtividade: null, maisAntiga: null }],
        clienteId: null,
      }),
    );
    expect(html).toContain('<button type="button" aria-label="Encerrar sessões de gerente@teste.invalid"');
    expect(html).not.toContain("<form");
    expect(moldurasSemPosicao(html)).toEqual([]);
  });

  it("auditoria: registros empilhados até md, tabela dali em diante e aviso de fim da lista", () => {
    const html = renderToStaticMarkup(
      createElement(TabelaAuditoria, {
        pagina: { linhas: [linha], proxima: null },
        filtro,
        operador: false,
        pessoas: new Map(),
        nomesCliente: new Map(),
      }),
    );
    expect(html).toMatch(/<ul[^>]*class="[^"]*md:hidden/);
    expect(html).toContain("<caption class=\"sr-only\">Registros da auditoria, do mais recente para o mais antigo.</caption>");
    expect(moldurasSemPosicao(html)).toEqual([]);
    expect(html).toContain("Fim dos registros deste filtro.");
  });
});
