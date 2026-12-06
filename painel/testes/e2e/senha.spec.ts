import { expect, test } from "@playwright/test";
import { caixaEmail, caminhoDoUltimoLink } from "./caixa-email";

// Conta própria do CI, sem vínculo com cliente, porque o teste troca a senha dela. O e-mail sai do Auth local
// para o Mailpit, que o teste lê pela API. Nunca apontar para o projeto remoto.
const email = process.env.E2E_EMAIL_RECUPERACAO ?? "";

// No CI a falta das variáveis é erro, para o teste não ficar verde sem rodar; fora dele, só pula.
if (process.env.CI && (!email || !caixaEmail)) throw new Error("E2E_EMAIL_RECUPERACAO e E2E_CAIXA_EMAIL_URL não definidas no CI");
test.skip(!email || !caixaEmail, "E2E_EMAIL_RECUPERACAO e E2E_CAIXA_EMAIL_URL não definidas");

test("esqueci a senha manda o link, o link só vale no clique e a senha nova entra", async ({ page, request }) => {
  const desde = Date.now() - 1_000;
  await page.goto("/entrar");
  await page.getByRole("link", { name: "Esqueci a senha" }).click();
  // A entrada também tem um campo E-mail: sem esperar a página nova, o preenchimento cai na tela velha.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Esqueci a senha");
  await page.getByLabel("E-mail").fill(email);
  await page.getByRole("button", { name: "Mandar link" }).click();
  await expect(page.getByRole("status")).toContainText("Se este e-mail tiver acesso ao painel");

  const caminho = await caminhoDoUltimoLink(request, email, "recovery", desde);
  expect(caminho).toContain("type=recovery");

  // Abrir a página não gasta o token: abrir duas vezes e só então clicar ainda funciona.
  await page.goto(caminho);
  await page.goto(caminho);
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page).toHaveURL(/\/seguranca\/senha$/);
  await expect(page.getByLabel("Senha atual")).toHaveCount(0);

  const senhaNova = `frase nova de teste ${Date.now()}`;
  await page.getByLabel("Senha nova", { exact: true }).fill(senhaNova);
  await page.getByLabel("Repita a senha nova").fill(senhaNova);
  await page.getByRole("button", { name: "Salvar senha" }).click();
  await page.waitForURL((url) => url.pathname !== "/seguranca/senha");

  // O mesmo link não vale de novo.
  await page.context().clearCookies();
  await page.goto(caminho);
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page).toHaveURL(/\/entrar\?aviso=link-invalido$/);
  await expect(page.getByRole("status")).toContainText("venceu ou já foi usado");

  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(senhaNova);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.waitForURL((url) => url.pathname !== "/entrar");
});

test("e-mail sem conta recebe a mesma resposta e nenhum link", async ({ page, request }) => {
  const desde = Date.now() - 1_000;
  await page.goto("/esqueci-senha");
  await page.getByLabel("E-mail").fill("ninguem.e2e@teste.invalid");
  await page.getByRole("button", { name: "Mandar link" }).click();
  await expect(page.getByRole("status")).toContainText("Se este e-mail tiver acesso ao painel");

  const busca = await request.get(`${caixaEmail}/api/v1/search?query=${encodeURIComponent('to:"ninguem.e2e@teste.invalid"')}`);
  const mensagens = ((await busca.json()) as { messages?: { Created: string }[] }).messages ?? [];
  expect(mensagens.filter((mensagem) => Date.parse(mensagem.Created) >= desde)).toEqual([]);
});

test("link adulterado ou de outro tipo não chega a chamar o Auth", async ({ page }) => {
  await page.goto(`/auth/confirmar?${new URLSearchParams({ token_hash: "ab".repeat(8), type: "signup" })}`);
  await expect(page.getByRole("heading", { name: "Link inválido" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continuar" })).toHaveCount(0);
});
