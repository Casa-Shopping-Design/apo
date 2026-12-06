import { expect, type APIRequestContext } from "@playwright/test";

// O Auth local entrega os e-mails ao Mailpit, que os testes leem pela API. Nunca apontar para o projeto remoto.
export const caixaEmail = process.env.E2E_CAIXA_EMAIL_URL ?? "";

// Caminho do link do último e-mail para o endereço, sem a origem: o Auth local monta com 127.0.0.1 e o teste
// navega por localhost, que é onde ficam os cookies da sessão. tipo é o type do link (recovery ou invite).
export async function caminhoDoUltimoLink(request: APIRequestContext, email: string, tipo: string, desde: number): Promise<string> {
  let caminho = "";
  await expect
    .poll(
      async () => {
        const busca = await request.get(`${caixaEmail}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
        const mensagens = ((await busca.json()) as { messages?: { ID: string; Created: string }[] }).messages ?? [];
        const recente = mensagens.find((mensagem) => Date.parse(mensagem.Created) >= desde);
        if (!recente) return "";
        const corpo = (await (await request.get(`${caixaEmail}/api/v1/message/${recente.ID}`)).json()) as { HTML: string };
        const achado = corpo.HTML.match(/href="https?:\/\/[^/"]+(\/auth\/confirmar\?token_hash=[^"]+)"/);
        caminho = achado ? achado[1].replaceAll("&amp;", "&") : "";
        return caminho.includes(`type=${tipo}`) ? caminho : "";
      },
      { timeout: 15_000 },
    )
    .not.toBe("");
  return caminho;
}
