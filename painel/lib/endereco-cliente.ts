// Regras puras do endereço por cliente (<subdominio>.<dominio base>), sem Supabase nem Next, para o proxy, as
// páginas e os testes usarem a mesma leitura.
// O host vem do navegador e nunca decide acesso sozinho: só é comparado com o claim que o Auth assinou, e quem filtra o dado é o RLS.

// O proxy grava neste cabeçalho a origem pedida (protocolo, host e porta) e sobrescreve o que vier de fora.
export const cabecalhoOrigemPedida = "x-origem-pedida";

export const caminhoEnderecoErrado = "/endereco-errado";

// O mesmo formato do check de app.tenant.subdominio (migration 0056).
const formatoSubdominio = /^[a-z][a-z0-9-]{1,28}[a-z0-9]$/;

// Endereços da plataforma, onde o painel não confere o endereço e o cliente vem só do JWT.
const rotulosNeutros: ReadonlySet<string> = new Set(["app", "www", "demo"]);

const formatoDominioBase = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/;

// Rotas fora da conferência: as que não têm sessão (entrada, link do e-mail, monitor, webhooks da origem) e as
// que precisam abrir com o endereço errado, senão o redirecionamento entraria em laço.
const caminhosSemConferencia: ReadonlySet<string> = new Set([
  caminhoEnderecoErrado,
  "/entrar",
  "/sair",
  "/manutencao",
  "/esqueci-senha",
  "/auth/confirmar",
  "/api/saude",
]);

export type DecisaoEndereco = "liberado" | "trocar" | "sem-sessao";

export type OrigemPedida = { rotulo: string | null; protocolo: string; porta: string };

export function subdominioValido(valor: unknown): valor is string {
  return typeof valor === "string" && formatoSubdominio.test(valor) && !valor.includes("--") && !rotulosNeutros.has(valor);
}

// Vazio ou ausente desliga o endereço por cliente: o painel ignora o host e o cliente vem só do JWT.
export function lerDominioBase(valor: string | undefined = process.env.PAINEL_DOMINIO_BASE): string | null {
  const dominio = (valor ?? "").trim().toLowerCase();
  return formatoDominioBase.test(dominio) ? dominio : null;
}

// Só um nível abaixo do domínio base vira rótulo. O próprio domínio, endereço da plataforma, host de outro
// domínio (deploy de preview, IP, localhost puro) e dois níveis devolvem null.
export function subdominioDoHost(host: string | null | undefined, dominioBase: string | null): string | null {
  if (!host || !dominioBase) return null;
  const nome = host.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  const sufixo = `.${dominioBase}`;
  if (!nome.endsWith(sufixo)) return null;
  const rotulo = nome.slice(0, -sufixo.length);
  return subdominioValido(rotulo) ? rotulo : null;
}

export function decidirEndereco({
  rotulo,
  subdominioClaim,
  temSessao,
}: {
  rotulo: string | null;
  subdominioClaim: string | null;
  temSessao: boolean;
}): DecisaoEndereco {
  if (rotulo === null) return "liberado";
  if (!temSessao) return "sem-sessao";
  return subdominioClaim === rotulo ? "liberado" : "trocar";
}

export function caminhoConfereEndereco(caminho: string): boolean {
  return !caminhosSemConferencia.has(caminho) && !caminho.startsWith("/api/origem/");
}

// Monta o endereço a partir do subdomínio do claim assinado, nunca de cabeçalho. Valor fora do formato devolve null.
export function urlDoCliente(
  subdominio: string | null | undefined,
  dominioBase: string | null,
  protocolo: string,
  porta?: string | null,
): string | null {
  if (!subdominioValido(subdominio) || !dominioBase) return null;
  const esquema = protocolo.replace(/:$/, "");
  if (esquema !== "http" && esquema !== "https") return null;
  const sufixoPorta = porta && /^\d{1,5}$/.test(porta) ? `:${porta}` : "";
  return `${esquema}://${subdominio}.${dominioBase}${sufixoPorta}`;
}

// Protocolo e porta só servem para montar o link do outro endereço no mesmo ambiente (http e porta no local).
export function lerOrigemPedida(valor: string | null | undefined, dominioBase: string | null): OrigemPedida {
  try {
    const origem = new URL(valor ?? "");
    return { rotulo: subdominioDoHost(origem.host, dominioBase), protocolo: origem.protocol, porta: origem.port };
  } catch {
    return { rotulo: null, protocolo: "https:", porta: "" };
  }
}
