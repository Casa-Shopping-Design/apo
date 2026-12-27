import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ChatAssistente } from "../componentes/ChatAssistente";
import { classeFolgaBotaoAssistente } from "../lib/assistente/folga-botao";

const rota = vi.hoisted(() => ({ caminho: "/" }));

vi.mock("next/navigation", () => ({ usePathname: () => rota.caminho }));
vi.mock("@/imagens/assistente-padrao.webp", () => ({ default: { src: "/assistente-padrao.webp" } }));

function desenhar(caminho: string): string {
  rota.caminho = caminho;
  return renderToStaticMarkup(createElement(ChatAssistente, { nome: "Assistente", avatarUrl: null, idUsuario: "usuario-a" }));
}

describe("botão flutuante do assistente", () => {
  it("é redondo e só com o avatar em toda largura; o nome vai no aria-label e, com mouse, num rótulo ao lado", () => {
    const html = desenhar("/obras");
    expect(html).toContain('aria-label="Perguntar ao assistente"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toMatch(/class="[^"]*\bsize-14\b[^"]*\brounded-full\b/);
    expect(html).not.toContain("md:size-auto");
    expect(html).toMatch(/<span aria-hidden="true" class="[^"]*\bpointer-fine:block\b[^"]*">Perguntar<\/span>/);
    expect(html).toContain("env(safe-area-inset-bottom)");
  });

  it("sai sem style, que a CSP descarta, e sem o espaçador que empurrava o rodapé", () => {
    const html = desenhar("/obras");
    expect(html).not.toContain("style=");
    expect(html).not.toContain("h-20");
    expect(html).not.toContain('role="dialog"');
  });

  it("não aparece na tela completa do assistente", () => {
    expect(desenhar("/assistente")).toBe("");
    expect(desenhar("/assistente/configuracao")).toBe("");
  });

  it("a folga que o layout reserva cobre o botão, a distância da borda e a área segura", () => {
    expect(classeFolgaBotaoAssistente).toBe("pb-[calc(env(safe-area-inset-bottom)_+_5.5rem)]");
  });
});
