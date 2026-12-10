import { afterEach, describe, expect, it, vi } from "vitest";
import { montarPoliticaConteudo } from "@/lib/politica-conteudo";

function connectSrc(): string {
  const diretiva = montarPoliticaConteudo("nonce-teste")
    .split("; ")
    .find((parte) => parte.startsWith("connect-src "));
  return diretiva ?? "";
}

describe("connect-src da CSP", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("libera só o próprio painel e o Supabase quando o Sentry está desligado", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://projeto.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "");
    expect(connectSrc()).toBe("connect-src 'self' https://projeto.supabase.co");
  });

  it("acrescenta só a origem do DSN do Sentry, sem a chave", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://projeto.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "https://chavepublica@o123.ingest.us.sentry.io/456");
    expect(connectSrc()).toBe("connect-src 'self' https://projeto.supabase.co https://o123.ingest.us.sentry.io");
  });

  it("ignora DSN sem https ou malformado", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://projeto.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "http://chave@o123.ingest.us.sentry.io/456");
    expect(connectSrc()).toBe("connect-src 'self' https://projeto.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "não é endereço");
    expect(connectSrc()).toBe("connect-src 'self' https://projeto.supabase.co");
  });
});

function imgSrc(): string {
  return (
    montarPoliticaConteudo("nonce-teste")
      .split("; ")
      .find((parte) => parte.startsWith("img-src ")) ?? ""
  );
}

describe("img-src da CSP", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("libera só a origem do Supabase, para a imagem do assistente por URL assinada", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://projeto.supabase.co/");
    expect(imgSrc()).toBe("img-src 'self' blob: data: https://projeto.supabase.co");
  });

  it("aceita o Supabase local em http, sem caminho", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321/rest/v1");
    expect(imgSrc()).toBe("img-src 'self' blob: data: http://127.0.0.1:54321");
  });

  it("sem URL válida fica só com as origens de antes", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    expect(imgSrc()).toBe("img-src 'self' blob: data:");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "javascript:alert(1)");
    expect(imgSrc()).toBe("img-src 'self' blob: data:");
  });
});
