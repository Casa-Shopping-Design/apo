// Contas da faixa de abas que rola para o lado no celular. Tudo em pixels do navegador, sem tocar no DOM.

export type MedidasFaixa = { rolagem: number; larguraVisivel: number; larguraTotal: number };

// O navegador devolve rolagem fracionada em tela com zoom; um pixel de folga evita a borda piscar no fim.
const folga = 1;

// De que lado ainda tem aba escondida: é onde a faixa esmaece para avisar que rola.
export function ladosEscondidos({ rolagem, larguraVisivel, larguraTotal }: MedidasFaixa): {
  esquerda: boolean;
  direita: boolean;
} {
  return {
    esquerda: rolagem > folga,
    direita: rolagem + larguraVisivel < larguraTotal - folga,
  };
}

// Rolagem que deixa a aba no meio da faixa, sem passar do começo nem do fim.
export function rolagemParaCentralizar(
  aba: { inicio: number; largura: number },
  faixa: { larguraVisivel: number; larguraTotal: number },
): number {
  const centralizada = aba.inicio - (faixa.larguraVisivel - aba.largura) / 2;
  const maxima = Math.max(0, faixa.larguraTotal - faixa.larguraVisivel);
  return Math.min(Math.max(0, centralizada), maxima);
}
