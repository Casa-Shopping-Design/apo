// Regra pura do caminho de volta depois do login. O valor chega pela URL de /entrar e pelo formulário, então é
// dado de fora: redirecionar para o que vier sem conferir abriria redirecionamento para outro site.

export const tamanhoMaximoVolta = 200;

export const avisoSessaoExpirada = "sessao-expirada";

// Só caminho e query simples. Ficam de fora ":" (esquema), "@", "\", "#", espaço e caractere de controle.
const formatoVolta = /^\/[A-Za-z0-9\-._~/?&=%+,]*$/;

// Os mesmos proibidos, conferidos de novo depois de decodificar %2F, %5C e %40.
const proibidoDecodificado = /\/\/|[\\@\u0000-\u001f\u007f]/;

// Telas de acesso e rotas que não são página: voltar para elas não leva ninguém para onde estava.
const raizesSemVolta = ["/entrar", "/sair", "/endereco-errado", "/esqueci-senha", "/manutencao", "/auth", "/api", "/_next"];

export function caminhoDeVolta(valor: unknown): string {
  if (typeof valor !== "string" || valor.length > tamanhoMaximoVolta) return "/";
  if (!formatoVolta.test(valor) || valor.includes("//")) return "/";
  let decodificado: string;
  try {
    decodificado = decodeURIComponent(valor);
  } catch {
    return "/";
  }
  if (proibidoDecodificado.test(decodificado)) return "/";
  const caminho = valor.split("?")[0];
  if (raizesSemVolta.some((raiz) => caminho === raiz || caminho.startsWith(`${raiz}/`))) return "/";
  return valor;
}

// Caminho que o proxy manda para /entrar quando a sessão acabou. O _rsc é do roteador do Next e não volta.
export function montarVolta(caminho: string, busca: string): string {
  const parametros = new URLSearchParams(busca);
  parametros.delete("_rsc");
  const texto = parametros.toString();
  return caminhoDeVolta(texto ? `${caminho}?${texto}` : caminho);
}
