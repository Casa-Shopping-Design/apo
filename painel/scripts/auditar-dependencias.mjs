// Roda o npm audit e reprova alerta moderado ou pior, salvo os aceites abaixo, que valem só até o prazo.
import { execFileSync } from "node:child_process";

const aceites = [
  {
    alerta: "https://github.com/advisories/GHSA-vfj7-8cjw-p6xm",
    pacote: "braces",
    prazo: "2026-11-30",
    motivo: "chega só pelo eslint-config-next, no lint; não há versão corrigida e não vai para a Vercel",
  },
  {
    alerta: "https://github.com/advisories/GHSA-3g3m-2fjr-6pw4",
    pacote: "glob",
    prazo: "2026-11-30",
    motivo: "chega só pelo @sentry/bundler-plugins, no build, varrendo arquivos nossos; o Sentry 11.10 ainda pede glob ^13",
  },
  {
    alerta: "https://github.com/advisories/GHSA-g3hv-75wg-m249",
    pacote: "minimatch",
    prazo: "2026-11-30",
    motivo: "chega pelo eslint 9, pelo typescript-eslint e pelo glob do build, sempre com padrões nossos; sem versão corrigida nessas linhas",
  },
];

const severidadesQueReprovam = new Set(["moderate", "high", "critical"]);

function lerAuditoria() {
  try {
    return execFileSync("npm", ["audit", "--json"], { encoding: "utf8" });
  } catch (erro) {
    // npm audit sai com código 1 quando acha alerta; o JSON vem mesmo assim.
    if (erro.stdout) return erro.stdout;
    throw erro;
  }
}

// Sem rede, sem lockfile ou com o registro fora do ar, o npm devolve só { error } (ou nada que seja JSON), sem
// a lista de vulnerabilidades. Ler isso como "nenhum alerta" aprovaria o commit sem auditoria nenhuma.
function lerRelatorio() {
  let relatorio;
  try {
    relatorio = JSON.parse(lerAuditoria());
  } catch {
    return { falha: "a saída não é JSON" };
  }
  if (relatorio?.error) return { falha: [relatorio.error.code, relatorio.error.summary].filter(Boolean).join(": ") || "erro sem código" };
  const completo = relatorio?.metadata?.vulnerabilities && typeof relatorio.vulnerabilities === "object";
  return completo ? { relatorio } : { falha: "o relatório veio sem a lista de vulnerabilidades" };
}

const { relatorio: auditoria, falha } = lerRelatorio();
if (falha) {
  process.stderr.write(`A auditoria de dependências não rodou (${falha}).\n`);
  process.stderr.write("Confira a rede e o package-lock.json, rode npm audit à mão e tente de novo.\n");
  process.exit(2);
}

const hoje = new Date().toISOString().slice(0, 10);
const reprovados = new Map();
const aceitos = new Map();

for (const [pacote, vulnerabilidade] of Object.entries(auditoria.vulnerabilities)) {
  for (const origem of vulnerabilidade.via) {
    // Entrada em texto só aponta o pacote de onde o alerta vem; o alerta é julgado lá.
    if (typeof origem === "string" || !severidadesQueReprovam.has(origem.severity)) continue;
    const aceite = aceites.find((item) => item.alerta === origem.url && hoje <= item.prazo);
    const destino = aceite ? aceitos : reprovados;
    destino.set(origem.url, `${pacote} (${origem.severity}): ${origem.title} ${origem.url}`);
  }
}

for (const linha of aceitos.values()) {
  const aceite = aceites.find((item) => linha.endsWith(item.alerta));
  process.stdout.write(`Aceito até ${aceite.prazo}: ${linha}\n`);
}

if (reprovados.size > 0) {
  process.stderr.write("Alertas de dependência sem aceite válido:\n");
  for (const linha of reprovados.values()) process.stderr.write(`  ${linha}\n`);
  process.stderr.write("Atualize o pacote ou, se não houver correção, registre um aceite com prazo neste arquivo.\n");
  process.exit(1);
}

process.stdout.write("Auditoria de dependências sem alerta pendente.\n");
