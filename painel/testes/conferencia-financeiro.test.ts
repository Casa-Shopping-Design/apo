import { describe, expect, it } from "vitest";
import {
  lerObraConferencia,
  lerTotalConferencia,
  linhasForaDasObras,
  obraTemMovimento,
  somarConferencia,
  totaisDaFolha,
} from "../lib/conferencia-financeiro";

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

describe("rodapé do contas a pagar", () => {
  // Caso da 0073: título rateado em terços entre três obras, um só da Norte e um sem obra com saldo de 800.
  const obras = [
    lerObraConferencia({ ...linhaParada, obra: "Obra Norte", titulos_abertos: 2, a_pagar_aberto: "150.00" }),
    lerObraConferencia({ ...linhaParada, obra: "Obra Sul", titulos_abertos: 1, a_pagar_aberto: "100.00" }),
    lerObraConferencia({ ...linhaParada, obra: "Obra Centro", titulos_abertos: 1, a_pagar_aberto: "100.00" }),
  ];
  const total = lerTotalConferencia({ titulos_abertos: 2, titulos_sem_obra: 1, a_pagar_sem_obra: "800.10" });

  it("conta o título rateado uma vez no total de títulos e mantém a soma dos valores", () => {
    expect(somarConferencia(obras).titulosAbertos).toBe(4);
    const totais = totaisDaFolha(obras, total);
    expect(totais.titulosAbertos).toBe(2);
    expect(totais.aPagarAberto).toBe(350);
  });

  it("mostra o que está fora das obras e o total que fecha com o ERP", () => {
    const [fora, geral] = linhasForaDasObras(totaisDaFolha(obras, total), total);
    expect(fora).toEqual({ rotulo: "Fora das obras", valores: { titulosAbertos: 1, aPagarAberto: 800.1 } });
    expect(geral.valores).toEqual({ titulosAbertos: 3, aPagarAberto: 1150.1 });
  });

  it("sem linha no banco, o tenant não tem título em aberto", () => {
    expect(lerTotalConferencia(null)).toEqual({ titulosAbertos: 0, titulosSemObra: 0, aPagarSemObra: 0 });
  });
});
