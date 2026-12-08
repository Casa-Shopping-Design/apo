import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { mensagens } from "../lib/mensagens";
import {
  eConvite,
  lerEmail,
  lerObras,
  lerPerfil,
  lerUsuarioCliente,
  mensagemRecusa,
  mensagemRecusaConvite,
  perfilVeTodasObras,
  resultadoRecusa,
  rotuloSituacao,
  sessaoGerenciaUsuarios,
} from "../lib/usuarios-cliente";

const raizPainel = join(__dirname, "..");

describe("regras da tela de usuários", () => {
  it("só o diretor em aal2 gerencia", () => {
    expect(sessaoGerenciaUsuarios("diretor", "aal2")).toBe(true);
    expect(sessaoGerenciaUsuarios("diretor", "aal1")).toBe(false);
    expect(sessaoGerenciaUsuarios("financeiro", "aal2")).toBe(false);
    expect(sessaoGerenciaUsuarios("operador", "aal2")).toBe(false);
    expect(sessaoGerenciaUsuarios(null, "aal2")).toBe(false);
  });

  it("e-mail é normalizado e filtrado pelo formato e pelo tamanho", () => {
    expect(lerEmail("  Pessoa@Empresa.com.BR ")).toBe("pessoa@empresa.com.br");
    expect(lerEmail("sem-arroba")).toBeNull();
    expect(lerEmail("a b@c.d")).toBeNull();
    expect(lerEmail(`${"a".repeat(250)}@c.de`)).toBeNull();
    expect(lerEmail(null)).toBeNull();
  });

  it("obras repetidas viram uma; qualquer valor fora do formato derruba a lista", () => {
    const obra = "0C000000-0000-4000-8000-0000000071A1";
    expect(lerObras([obra, obra.toLowerCase()])).toEqual([obra.toLowerCase()]);
    expect(lerObras([])).toEqual([]);
    expect(lerObras([obra, "1; drop table"])).toBeNull();
  });

  it("perfil só da lista; diretor e financeiro veem todas as obras", () => {
    expect(lerPerfil("gerente_obra")).toBe("gerente_obra");
    expect(lerPerfil("operador")).toBeNull();
    expect(perfilVeTodasObras("financeiro")).toBe(true);
    expect(perfilVeTodasObras("leitura")).toBe(false);
  });

  it("vínculo e convite viram situações próprias; convite não tem conta", () => {
    const vinculo = lerUsuarioCliente({ user_id: "x", email: "a@b.cd", perfil: "leitura", situacao: "ativo", obras: null });
    expect(vinculo.obras).toEqual([]);
    expect(rotuloSituacao(vinculo)).toBe("Ativo");
    expect(eConvite(vinculo)).toBe(false);
    expect(rotuloSituacao({ ...vinculo, situacao: "bloqueado" })).toBe("Bloqueado");

    const convite = lerUsuarioCliente({ user_id: null, email: "c@d.ef", perfil: "leitura", situacao: "pendente", obras: [] });
    expect(convite.usuarioId).toBeNull();
    expect(eConvite(convite)).toBe(true);
    expect(rotuloSituacao(convite)).toBe("Convite pendente");
    expect(rotuloSituacao({ ...convite, situacao: "vencido" })).toBe("Convite vencido");
  });

  it("recusa ao responder convite vira mensagem para quem foi convidado", () => {
    expect(mensagemRecusaConvite({ code: "PT404", hint: "convite" })).toBe(mensagens.convites.naoEncontrado);
    expect(mensagemRecusaConvite({ code: "PT403", hint: "limite" })).toBe(mensagens.convites.limitePlano);
    expect(mensagemRecusaConvite({ code: "PT409", hint: "equipe" })).toBe(mensagens.convites.contaEquipe);
    expect(mensagemRecusaConvite({ code: "42501", hint: "bloqueado" })).toBe(mensagens.convites.contaBloqueada);
    expect(mensagemRecusaConvite({ code: "57014" })).toBe(mensagens.convites.indisponivel);
  });

  it("recusa vira mensagem pelo código e pela dica, nunca pelo texto do banco", () => {
    expect(mensagemRecusa({ code: "PT401" })).toBe(mensagens.usuarios.semPermissao);
    expect(mensagemRecusa({ code: "42501", hint: "perfil" })).toBe(mensagens.usuarios.semPermissao);
    expect(mensagemRecusa({ code: "42501" })).toBe(mensagens.usuarios.semPermissao);
    expect(mensagemRecusa({ code: "42501", hint: "obra" })).toBe(mensagens.usuarios.obraInvalida);
    expect(mensagemRecusa({ code: "PT409", hint: "ultimo_diretor" })).toBe(mensagens.usuarios.ultimoDiretor);
    expect(mensagemRecusa({ code: "PT429", hint: "limite_envio" })).toBe(mensagens.usuarios.limiteConvitesHora);
    expect(mensagemRecusa({ code: "PT409", hint: "desconhecida" })).toBe(mensagens.usuarios.indisponivel);
    expect(mensagemRecusa({ code: "08006" })).toBe(mensagens.usuarios.indisponivel);
    expect(resultadoRecusa({ code: "42501" })).toBe("negado");
    expect(resultadoRecusa({ code: "PT409" })).toBe("recusada");
    expect(resultadoRecusa({ code: "57014" })).toBe("erro");
  });
});

describe("chave de serviço", () => {
  function arquivosDoPainel(): string[] {
    return ["app", "lib", "componentes"].flatMap((pasta) =>
      readdirSync(join(raizPainel, pasta), { recursive: true, withFileTypes: true })
        .filter((entrada) => entrada.isFile() && /\.(ts|tsx)$/.test(entrada.name))
        .map((entrada) => relative(raizPainel, join(entrada.parentPath, entrada.name)).split(sep).join("/")),
    );
  }

  it("só lib/supabase/administrador.ts lê a chave, e ele é server-only", () => {
    const leitores = arquivosDoPainel().filter((arquivo) =>
      readFileSync(join(raizPainel, arquivo), "utf8").includes("SUPABASE_SERVICE_ROLE_KEY"),
    );
    expect(leitores).toEqual(["lib/supabase/administrador.ts"]);
    expect(readFileSync(join(raizPainel, "lib/supabase/administrador.ts"), "utf8")).toMatch(/^import "server-only";/);
  });

  it("nenhuma variável pública carrega a chave de serviço", () => {
    for (const arquivo of arquivosDoPainel()) {
      expect(readFileSync(join(raizPainel, arquivo), "utf8"), arquivo).not.toMatch(/NEXT_PUBLIC_[A-Z_]*SERVICE/);
    }
  });
});
