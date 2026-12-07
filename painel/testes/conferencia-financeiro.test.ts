import { describe, expect, it } from "vitest";
import { lerObraConferencia, obraTemMovimento, somarConferencia } from "../lib/conferencia-financeiro";

const linhaLeste = {
  centro_custo_id: "0c000000-0000-4000-8000-0000000072a1",
  obra: "Obra Leste",
  obra_id_origem: 721,
  empresa_id_origem: 7,
  titulos_abertos: 2,
  a_pagar_aberto: "900.10",
  a_pagar_vencido: "600.10",
  pago: 500,
  parcelas_abertas: 2,
  a_receber_aberto: "3100.20",
  a_receber_vencido: 1100,
  recebido: 500,
  unidades: 4,
  unidades_disponiveis: 2,
  unidades_reservadas: 1,
  unidades_vendidas: 1,
  estoque_disponivel: "310000",
  disponiveis_sem_valor: 1,
};

const linhaParada = {
  centro_custo_id: "0c000000-0000-4000-8000-0000000072a3",
  obra: "Obra Parada",
  obra_id_origem: 723,
  empresa_id_origem: null,
  titulos_abertos: 0,
  a_pagar_aberto: 0,
  a_pagar_vencido: 0,
  pago: 0,
  parcelas_abertas: 0,
  a_receber_aberto: 0,
  a_receber_vencido: 0,
  recebido: 0,
  unidades: 0,
  unidades_disponiveis: 0,
  unidades_reservadas: 0,
  unidades_vendidas: 0,
  estoque_disponivel: 0,
  disponiveis_sem_valor: 0,
};

describe("lerObraConferencia", () => {
  it("converte o numeric que o PostgREST devolve como texto e mantém a empresa nula", () => {
    const leste = lerObraConferencia(linhaLeste);
    expect(leste.aPagarAberto).toBe(900.1);
    expect(leste.estoqueDisponivel).toBe(310000);
    expect(leste.empresaIdOrigem).toBe(7);
    expect(lerObraConferencia(linhaParada).empresaIdOrigem).toBeNull();
  });
});

describe("somarConferencia", () => {
  it("soma em centavos, sem resíduo de ponto flutuante na linha de total", () => {
    const obras = [
      lerObraConferencia({ ...linhaLeste, a_pagar_aberto: "0.1" }),
      lerObraConferencia({ ...linhaLeste, a_pagar_aberto: "0.2" }),
    ];
    const totais = somarConferencia(obras);
    expect(totais.aPagarAberto).toBe(0.3);
    expect(totais.titulosAbertos).toBe(4);
    expect(totais.unidadesDisponiveis).toBe(4);
  });

  it("lista vazia dá tudo zero", () => {
    expect(Object.values(somarConferencia([])).every((valor) => valor === 0)).toBe(true);
  });
});

describe("obraTemMovimento", () => {
  it("separa a obra sem título, parcela nem unidade", () => {
    expect(obraTemMovimento(lerObraConferencia(linhaLeste))).toBe(true);
    expect(obraTemMovimento(lerObraConferencia(linhaParada))).toBe(false);
    expect(obraTemMovimento(lerObraConferencia({ ...linhaParada, unidades: 1 }))).toBe(true);
  });
});
