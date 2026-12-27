import * as Sentry from "@sentry/nextjs";
import { amostrarRastro, coletaDeDados, ocultarChaveDaOrigem, removerDadosPessoais } from "@/lib/filtro-sentry";

// Vale para os runtimes Node.js e Edge; o pacote escolhe a implementação de cada um.
// Sem SENTRY_DSN (desenvolvimento, CI) o SDK não envia nada.
Sentry.init({
  dsn: process.env.SENTRY_DSN,
  enabled: Boolean(process.env.SENTRY_DSN),
  release: process.env.VERCEL_GIT_COMMIT_SHA,
  environment: process.env.VERCEL_ENV ?? "local",
  tracesSampler: amostrarRastro,
  dataCollection: coletaDeDados,
  beforeSend: removerDadosPessoais,
  // Segunda barreira: se o amostrador não reconhecer a rota de origem, o trecho ainda sai sem o token.
  beforeSendSpan: (trecho) => ocultarChaveDaOrigem(trecho),
});
