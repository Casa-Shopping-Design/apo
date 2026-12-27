// Regras puras do cliente ativo na sessão: a lista que app.listar_clientes_usuario devolve, qual está ativo e
// quando o menu mostra o seletor. Sem Supabase nem Next, para o layout, a Server Action e os testes usarem a mesma leitura.
import { subdominioValido, urlDoCliente, type OrigemPedida } from "./endereco-cliente";
import { idValido } from "./uuid";

// endereco é para onde o seletor leva ao escolher o cliente; nulo com trocaAqui verdadeiro troca no lugar.
// endereco nulo com trocaAqui falso é o cliente sem endereço próprio visto do endereço de outro: ali não há como abrir.
export type ClienteUsuario = {
  id: string;
  razaoSocial: string;
  perfil: string;
  atual: boolean;
  subdominio: string | null;
  endereco: string | null;
  trocaAqui: boolean;
};

export const nomesPerfil: Record<string, string> = {
  diretor: "Diretor",
  financeiro: "Financeiro",
  comercial: "Comercial",
  gerente_obra: "Gerente de obra",
  leitura: "Leitura",
};

export function nomePerfil(perfil: string | null | undefined): string {
  if (!perfil) return "Sem perfil";
  return nomesPerfil[perfil] ?? perfil;
}

export function idClienteValido(valor: unknown): valor is string {
  return idValido(valor);
}

// Linha fora do contrato (sem id válido) sai da lista em vez de quebrar o menu.
export function lerClientesUsuario(linhas: unknown): ClienteUsuario[] {
  if (!Array.isArray(linhas)) return [];
  const clientes: ClienteUsuario[] = [];
  for (const linha of linhas) {
    if (typeof linha !== "object" || linha === null) continue;
    // subdominio chega a partir da 0086; banco sem a coluna devolve a linha sem o campo e a leitura segue.
    const { tenant_id: id, razao_social: razaoSocial, perfil, atual, subdominio } = linha as Record<string, unknown>;
    if (!idClienteValido(id)) continue;
    clientes.push({
      id,
      razaoSocial: typeof razaoSocial === "string" ? razaoSocial : "",
      perfil: typeof perfil === "string" ? perfil : "",
      atual: atual === true,
      subdominio: subdominioValido(subdominio) ? subdominio : null,
      endereco: null,
      trocaAqui: true,
    });
  }
  return clientes;
}

export function clienteAtual(clientes: ClienteUsuario[]): ClienteUsuario | null {
  return clientes.find((cliente) => cliente.atual) ?? null;
}

// Um vínculo só não tem o que escolher; o seletor aparece a partir do segundo.
export function mostrarSeletorCliente(clientes: ClienteUsuario[]): boolean {
  return clientes.length > 1;
}

// No endereço de um cliente a sessão é daquele host: escolher outro cliente leva ao endereço dele, onde a pessoa
// entra de novo. Trocar no lugar seria desfeito pelo proxy na requisição seguinte. Em host neutro nada muda.
export function enderecarClientes(clientes: ClienteUsuario[], origem: OrigemPedida, dominioBase: string | null): ClienteUsuario[] {
  if (origem.rotulo === null) return clientes;
  return clientes.map((cliente) => {
    if (cliente.atual) return cliente;
    return { ...cliente, endereco: urlDoCliente(cliente.subdominio, dominioBase, origem.protocolo, origem.porta), trocaAqui: false };
  });
}
