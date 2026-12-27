// Conferência de origem dos POST de Route Handler que usam o cookie de sessão. Subdomínios irmãos são o mesmo
// site para SameSite=Lax, então o cookie acompanha um POST disparado do endereço de outro cliente. Server Action
// não passa por aqui: o Next já compara a origem dela.

// Sem o cabeçalho (cliente que não é navegador) a requisição segue: sem Origin não há página de terceiro por trás.
// "null" é o que o navegador manda de iframe isolado e de redirecionamento entre sites, e conta como outra origem.
export function origemAceita(origem: string | null, hostRequisicao: string): boolean {
  if (origem === null) return true;
  try {
    return new URL(origem).host === hostRequisicao.trim().toLowerCase();
  } catch {
    return false;
  }
}

// O Host é o que o navegador pediu. Fora da Vercel, request.url traz o endereço em que o servidor escuta, e a
// comparação com ele recusaria todo POST feito pelo endereço de um cliente.
export function requisicaoDeOutraOrigem(request: Request): boolean {
  const host = request.headers.get("host") ?? new URL(request.url).host;
  return !origemAceita(request.headers.get("origin"), host);
}
