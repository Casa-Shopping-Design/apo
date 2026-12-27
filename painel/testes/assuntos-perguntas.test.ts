import { describe, expect, it } from "vitest";
import { agruparPorAssunto, assuntosPergunta } from "../lib/assuntos-perguntas";
import { perguntasProntas, perguntasProntasDoPerfil } from "../lib/perguntas-prontas";

describe("agruparPorAssunto", () => {
  it("distribui todas as perguntas do catálogo, sem perder nem repetir", () => {
    const grupos = agruparPorAssunto(perguntasProntas);
    const ids = grupos.flatMap((grupo) => grupo.perguntas.map((pergunta) => pergunta.id));
    expect([...ids].sort()).toEqual(perguntasProntas.map((pergunta) => pergunta.id).sort());
  });

  it("segue a ordem dos assuntos e a ordem do catálogo dentro de cada um", () => {
    const grupos = agruparPorAssunto(perguntasProntas);
    expect(grupos.map((grupo) => grupo.assunto)).toEqual([...assuntosPergunta]);
    const ordemNoCatalogo = new Map<string, number>(perguntasProntas.map((pergunta, posicao) => [pergunta.id, posicao]));
    for (const grupo of grupos) {
      const posicoes = grupo.perguntas.map((pergunta) => ordemNoCatalogo.get(pergunta.id) ?? -1);
      expect(posicoes).toEqual([...posicoes].sort((a, b) => a - b));
    }
  });

  it("some com o assunto que o perfil não pode ver", () => {
    const doComercial = agruparPorAssunto(perguntasProntasDoPerfil("comercial", "demo"));
    expect(doComercial.map((grupo) => grupo.assunto)).not.toContain("empresas");
    expect(doComercial.every((grupo) => grupo.perguntas.length > 0)).toBe(true);
  });

  it("devolve lista vazia sem perguntas", () => {
    expect(agruparPorAssunto([])).toEqual([]);
  });
});
