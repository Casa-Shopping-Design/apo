import { describe, expect, it } from "vitest";
import { clienteAtual, enderecarClientes, idClienteValido, lerClientesUsuario, mostrarSeletorCliente, nomePerfil } from "../lib/cliente-ativo";

const tenantA = "0e000000-0000-4000-8000-0000000047a0";
const tenantB = "0e000000-0000-4000-8000-0000000047b0";

describe("lerClientesUsuario", () => {
  it("lê as linhas de app.listar_clientes_usuario", () => {
    const clientes = lerClientesUsuario([
      { tenant_id: tenantA, razao_social: "Construtora A", perfil: "diretor", atual: false },
      { tenant_id: tenantB, razao_social: "Construtora B", perfil: "financeiro", atual: true },
    ]);
    expect(clientes).toEqual([
      { id: tenantA, razaoSocial: "Construtora A", perfil: "diretor", atual: false, subdominio: null, endereco: null, trocaAqui: true },
      { id: tenantB, razaoSocial: "Construtora B", perfil: "financeiro", atual: true, subdominio: null, endereco: null, trocaAqui: true },
    ]);
  });

  it("traz o subdomínio quando o banco devolve a coluna e ignora o que está fora do formato", () => {
    const clientes = lerClientesUsuario([
      { tenant_id: tenantA, razao_social: "Construtora A", perfil: "diretor", atual: false, subdominio: "aurora" },
      { tenant_id: tenantB, razao_social: "Construtora B", perfil: "financeiro", atual: true, subdominio: "atacante.com/x" },
    ]);
    expect(clientes.map((cliente) => cliente.subdominio)).toEqual(["aurora", null]);
  });

  it("descarta linha sem id válido e o que não é lista", () => {
    expect(lerClientesUsuario([{ tenant_id: "x", razao_social: "Ruim" }, null, 7])).toEqual([]);
    expect(lerClientesUsuario(null)).toEqual([]);
    expect(lerClientesUsuario({ tenant_id: tenantA })).toEqual([]);
  });

  it("preenche nome e perfil vazios quando a linha vem incompleta", () => {
    expect(lerClientesUsuario([{ tenant_id: tenantA }])).toEqual([
      { id: tenantA, razaoSocial: "", perfil: "", atual: false, subdominio: null, endereco: null, trocaAqui: true },
    ]);
  });
});

describe("clienteAtual e mostrarSeletorCliente", () => {
  const clientes = lerClientesUsuario([
    { tenant_id: tenantA, razao_social: "Construtora A", perfil: "diretor", atual: false },
    { tenant_id: tenantB, razao_social: "Construtora B", perfil: "financeiro", atual: true },
  ]);

  it("devolve o cliente marcado como atual", () => {
    expect(clienteAtual(clientes)?.id).toBe(tenantB);
    expect(clienteAtual([])).toBeNull();
    expect(clienteAtual(clientes.map((cliente) => ({ ...cliente, atual: false })))).toBeNull();
  });

  it("mostra o seletor só a partir do segundo vínculo", () => {
    expect(mostrarSeletorCliente(clientes)).toBe(true);
    expect(mostrarSeletorCliente(clientes.slice(0, 1))).toBe(false);
    expect(mostrarSeletorCliente([])).toBe(false);
  });
});

describe("enderecarClientes", () => {
  const tenantC = "0e000000-0000-4000-8000-0000000047c0";
  const clientes = lerClientesUsuario([
    { tenant_id: tenantA, razao_social: "Construtora A", perfil: "diretor", atual: true, subdominio: "aurora" },
    { tenant_id: tenantB, razao_social: "Construtora B", perfil: "financeiro", atual: false, subdominio: "vizinha" },
    { tenant_id: tenantC, razao_social: "Construtora C", perfil: "leitura", atual: false },
  ]);

  it("em host neutro todos trocam no lugar", () => {
    const neutro = enderecarClientes(clientes, { rotulo: null, protocolo: "https:", porta: "" }, "apotecs.com.br");
    expect(neutro.map((cliente) => [cliente.endereco, cliente.trocaAqui])).toEqual([[null, true], [null, true], [null, true]]);
  });

  it("no endereço de um cliente, o outro abre pelo endereço dele e quem não tem endereço fica sem troca", () => {
    const noEndereco = enderecarClientes(clientes, { rotulo: "aurora", protocolo: "http:", porta: "3000" }, "localhost");
    expect(noEndereco.map((cliente) => [cliente.endereco, cliente.trocaAqui])).toEqual([
      [null, true],
      ["http://vizinha.localhost:3000", false],
      [null, false],
    ]);
  });

  it("sem domínio base configurado não há rótulo e nada muda", () => {
    expect(enderecarClientes(clientes, { rotulo: null, protocolo: "https:", porta: "" }, null)).toEqual(clientes);
  });
});

describe("nomePerfil e idClienteValido", () => {
  it("traduz o código do perfil e mantém o desconhecido", () => {
    expect(nomePerfil("gerente_obra")).toBe("Gerente de obra");
    expect(nomePerfil("consultor")).toBe("consultor");
    expect(nomePerfil(null)).toBe("Sem perfil");
    expect(nomePerfil("")).toBe("Sem perfil");
  });

  it("aceita só uuid", () => {
    expect(idClienteValido(tenantA)).toBe(true);
    expect(idClienteValido("0e000000-0000-4000-8000-0000000047a")).toBe(false);
    expect(idClienteValido(7)).toBe(false);
    expect(idClienteValido(null)).toBe(false);
  });
});
