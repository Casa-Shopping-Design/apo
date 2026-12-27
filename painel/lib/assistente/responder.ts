import "server-only";
import type { LinhaConsulta, UsoModelo } from "@/lib/assistente/executar";
import {
  criarMensagemRegistrada,
  lerTexto,
  type ClienteModelo,
  type FormatoDevolvido,
  type OpcoesChamada,
} from "@/lib/assistente/gerar-sql";
import {
  calcularUso,
  modeloAssistente,
  montarMensagemResposta,
  sistemaResposta,
  type FormatoColunaLivre,
} from "@/lib/assistente/prompt";
import { formatarValor } from "@/lib/assistente/formato-valor";
import type { LinhaResposta } from "@/lib/consultas/perguntas-prontas";
import { mensagens } from "@/lib/mensagens";
import type { ColunaResposta } from "@/lib/perguntas-prontas";

export type RespostaRedigida = { texto: string; uso: UsoModelo };

export type TabelaResposta = { colunas: ColunaResposta[]; linhas: LinhaResposta[] };

const usoZerado: UsoModelo = { tokensEntrada: 0, tokensSaida: 0, custoEstimado: 0 };
const referencia = /\{\{(\d+)\.([a-z_][a-z0-9_]*)\}\}/g;

export const maximoCaracteresResposta = 600;

// Qualquer algarismo Unicode: ASCII, largura cheia, sobrescrito, fração, numeral romano.
const algarismo = /\p{N}/u;

// Número por extenso que um texto do banco (nome de obra, origem de lead) poderia levar o modelo a escrever.
// "um" e "uma" ficam de fora: são artigo em quase toda frase. Borda por letra, não por \b, para "dez" não
// casar com "dezembro" e o acento não quebrar a palavra.
const numeroPorExtenso = new RegExp(
  `(?<!\\p{L})(?:${[
    "zero", "dois", "duas", "tr[eê]s", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze",
    "treze", "quatorze", "catorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove", "vinte", "trinta",
    "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa", "cem", "cento", "duzent[oa]s",
    "trezent[oa]s", "quatrocent[oa]s", "quinhent[oa]s", "seiscent[oa]s", "setecent[oa]s", "oitocent[oa]s",
    "novecent[oa]s", "mil", "milhares", "milhar", "milh[aã]o", "milh[oõ]es", "bilh[aã]o", "bilh[oõ]es",
    "trilh[aã]o", "trilh[oõ]es", "metade", "dobro", "triplo", "qu[aá]druplo", "ter[cç]o", "dezenas?", "d[uú]zias?",
    "centenas?",
  ].join("|")})(?!\\p{L})`,
  "iu",
);

const endereco = /https?:\/\/|www\.|(?<!\p{L})[a-z0-9-]+\.(?:com|br|net|org|io|app|dev|info|xyz|me|co)(?!\p{L})/iu;

// O texto sem as referências não pode trazer número de outra fonte que não seja o banco, nem endereço.
function textoLivreAceito(semReferencias: string): boolean {
  return !algarismo.test(semReferencias) && !numeroPorExtenso.test(semReferencias) && !endereco.test(semReferencias);
}

function rotular(chave: string): string {
  const texto = chave.replace(/_/g, " ");
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

// O jsonb do banco não guarda a ordem das colunas; a ordem vem dos formatos que o gerador devolveu,
// e coluna sem formato entra no fim como texto. O(c + n·c), com c colunas e n linhas.
export function montarTabela(linhas: readonly LinhaConsulta[], formatos: readonly FormatoDevolvido[]): TabelaResposta {
  const presentes = new Set(Object.keys(linhas[0] ?? {}));
  const formatoPorColuna = new Map<string, FormatoColunaLivre>();
  formatos.forEach(({ coluna, formato }) => {
    if (presentes.has(coluna) && !formatoPorColuna.has(coluna)) formatoPorColuna.set(coluna, formato);
  });
  // Coluna que o modelo não classificou: número sai no formato decimal brasileiro, e não cru como o banco
  // devolve (40955703.05); o resto segue como texto.
  presentes.forEach((coluna) => {
    if (formatoPorColuna.has(coluna)) return;
    const numerica = linhas.some((linha) => typeof linha[coluna] === "number");
    formatoPorColuna.set(coluna, numerica ? "decimal" : "texto");
  });

  // Decimal não existe na tabela das perguntas prontas: segue já formatado, como texto.
  const colunas: ColunaResposta[] = [...formatoPorColuna].map(([chave, formato]) => ({
    chave,
    rotulo: rotular(chave),
    formato: formato === "decimal" ? "texto" : formato,
  }));
  const linhasTabela = linhas.map((linha) => {
    const celulas: LinhaResposta = {};
    formatoPorColuna.forEach((formato, chave) => {
      const valor = linha[chave];
      if (formato === "decimal") celulas[chave] = formatarValor(valor, formato);
      else if (typeof valor === "number" || valor === null) celulas[chave] = valor;
      // Vetor e linha inteira viram JSON: String() mostraria "[object Object]".
      else celulas[chave] = typeof valor === "object" ? JSON.stringify(valor) : String(valor ?? "");
    });
    return celulas;
  });
  return { colunas, linhas: linhasTabela };
}

// Troca cada {{linha.coluna}} pelo valor formatado. Algarismo ou número por extenso escrito pelo modelo fora de
// uma referência, endereço, texto longo demais ou referência a linha ou coluna que não existe descarta o texto:
// número só entra se veio do banco.
export function preencherReferencias(
  modelo: string,
  linhas: readonly LinhaConsulta[],
  formatos: readonly FormatoDevolvido[],
): string | null {
  if (!textoLivreAceito(modelo.replace(referencia, " "))) return null;
  const formatoPorColuna = new Map(formatos.map(({ coluna, formato }) => [coluna, formato]));
  let valida = true;
  const texto = modelo.replace(referencia, (_trecho, indice: string, coluna: string) => {
    const linha = linhas[Number(indice)];
    // hasOwn e não in: {{0.constructor}} acharia a chave no protótipo e escreveria o código da função na resposta.
    if (!linha || !Object.hasOwn(linha, coluna)) {
      valida = false;
      return "";
    }
    return formatarValor(linha[coluna], formatoPorColuna.get(coluna) ?? "texto");
  });
  const final = texto.trim();
  return valida && final.length <= maximoCaracteresResposta ? final : null;
}

// Segunda chamada: linhas como dado na mensagem do usuário, nunca no bloco de sistema.
// Sem linhas não há chamada: a resposta é fixa e não custa nada.
export async function redigirResposta(
  cliente: ClienteModelo,
  pergunta: string,
  linhas: readonly LinhaConsulta[],
  formatos: readonly FormatoDevolvido[],
  opcoes?: OpcoesChamada,
): Promise<RespostaRedigida> {
  if (linhas.length === 0) return { texto: mensagens.assistente.semDados, uso: usoZerado };

  const resposta = await criarMensagemRegistrada(cliente, {
    model: modeloAssistente,
    max_tokens: 2000,
    system: sistemaResposta,
    output_config: { effort: "low" },
    messages: [{ role: "user", content: montarMensagemResposta(pergunta, linhas) }],
  }, opcoes);
  const modelo = lerTexto(resposta);
  const texto = modelo ? preencherReferencias(modelo, linhas, formatos) : null;
  return { texto: texto || mensagens.assistente.respostaSoTabela, uso: calcularUso(resposta.usage) };
}
