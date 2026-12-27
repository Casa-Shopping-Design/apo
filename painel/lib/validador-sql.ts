import {
  parse,
  toSql,
  type DataTypeDef,
  type Expr,
  type From,
  type OrderByStatement,
  type SelectFromStatement,
  type SelectStatement,
  type Statement,
} from "pgsql-ast-parser";
import { catalogoDoPerfil } from "./catalogo-views";

// Código fixo, nunca o identificador escrito pelo modelo: o motivo vai para o prompt da segunda geração e para o
// log, e nome de tabela ou função inventado pelo modelo não pode chegar a nenhum dos dois.
export type MotivoRecusa =
  | "funcao_nao_permitida"
  | "relacao_fora_do_catalogo"
  | "tipo_nao_permitido"
  | "palavra_nao_permitida"
  | "nome_de_sistema"
  | "operador_qualificado"
  | "construcao_nao_permitida"
  | "funcao_no_from"
  | "trava_de_linha"
  | "instrucao_nao_permitida"
  | "limite_nao_literal"
  | "limite_acima_do_teto"
  | "sql_nao_reconhecido"
  | "mais_de_uma_instrucao"
  | "reescrita_instavel"
  | "texto_amplificado"
  | "juncao_sem_condicao"
  | "numero_mal_lido"
  | "sem_from"
  | "coluna_sem_referencia"
  | "falha_inesperada";

// numeroDigitado avisa que alguma coluna devolvida faz conta com número escrito na consulta, que não veio do banco.
export type ResultadoValidacao =
  | { ok: true; sql: string; numeroDigitado: boolean }
  | { ok: false; motivo: MotivoRecusa };

export const limiteLinhasConsulta = 500;

// As relações vêm do catálogo do perfil de quem pergunta (correção C4 do plano APO): o gerente não chega à DRE
// nem pelo SQL gerado. Sem perfil lido vale o catálogo sem as views restritas. marts.obra_nome entra para a
// consulta trocar o id da obra pelo nome. Um conjunto por perfil, montado uma vez.
const relacoesPorPerfil = new Map<string | null, ReadonlySet<string>>();

function relacoesPermitidasDoPerfil(perfil: string | null): ReadonlySet<string> {
  const guardado = relacoesPorPerfil.get(perfil);
  if (guardado) return guardado;
  const relacoes = new Set([...catalogoDoPerfil(perfil).map((view) => view.nome), "marts.obra_nome"]);
  relacoesPorPerfil.set(perfil, relacoes);
  return relacoes;
}

// As CTEs mudam a cada with; as relações do catálogo valem para a instrução inteira. interno marca CTE, tabela
// derivada, lado de union e subconsulta; dentroDeAmplificadora, os argumentos de uma amplificadora; umaViewSo,
// o select que lê uma única view do catálogo, sem junção.
type Escopo = {
  relacoes: ReadonlySet<string>;
  ctes: ReadonlySet<string>;
  interno?: boolean;
  dentroDeAmplificadora?: boolean;
  umaViewSo?: boolean;
};

// Lista fechada: função fora dela pode ler ou mudar estado da sessão (set_config troca os claims que o RLS lê,
// query_to_xml roda SQL em texto), então só entra o que agrega, calcula ou formata.
const funcoesPermitidas = new Set([
  "count", "sum", "avg", "min", "max", "stddev", "variance", "percentile_cont", "percentile_disc",
  "bool_and", "bool_or", "string_agg", "array_agg",
  "row_number", "rank", "dense_rank", "percent_rank", "cume_dist", "ntile", "lag", "lead", "first_value", "last_value",
  "coalesce", "nullif", "greatest", "least",
  "round", "trunc", "abs", "ceil", "ceiling", "floor", "sign", "mod", "div", "power", "sqrt",
  "date_trunc", "date_part", "make_date", "age", "now", "to_char", "to_date", "to_number",
  "lower", "upper", "initcap", "btrim", "ltrim", "rtrim", "length", "concat", "concat_ws", "substr",
  "left", "right", "replace", "split_part",
  "exists",
]);

const tiposPermitidos = new Set([
  "text", "varchar", "character varying", "char", "character",
  "numeric", "decimal", "int", "integer", "int2", "int4", "int8", "smallint", "bigint",
  "real", "float", "float4", "float8", "double precision",
  "date", "timestamp", "timestamptz", "timestamp with time zone", "timestamp without time zone", "interval",
  "boolean", "bool",
]);

const palavrasPermitidas = new Set(["current_date", "current_timestamp", "current_time", "localtimestamp", "localtime"]);

// O parser lê system_user como coluna, e o Postgres a executa como função. Os demais nomes desta lista o
// parser já lê como palavra reservada; ficam aqui para a regra não depender do parser.
const nomesDeSistema = new Set([
  "system_user", "session_user", "current_user", "current_role", "user",
  "current_catalog", "current_schema", "current_database",
]);

// Cada nível de replace aninhado multiplica o texto: sete níveis sobre uma palavra dão uma célula de 100 MB. O
// mesmo vale para o valor que passa de uma CTE para a seguinte (n || n dobra a cada nível). Por isso a
// amplificadora só entra no select de fora, que lê coluna de view e nunca o resultado de outra amplificadora, e
// nunca uma dentro da outra. Contam também overlay, array[...], (a, b) e o operador ||.
const funcoesAmplificadoras = new Set(["replace", "concat", "concat_ws", "string_agg", "array_agg"]);

// Estas juntam o texto de todas as linhas lidas: sobre junção o total de linhas é o produto das relações, e
// com over cada linha carrega o texto de todas as outras. Só valem sobre uma view do catálogo, sem junção.
const funcoesQueJuntamLinhas = new Set(["string_agg", "array_agg"]);

// char(n) completa o texto com espaços até n, e n vai até 10 MB por célula.
const tiposDeLarguraFixa = new Set(["char", "character", "bpchar"]);
const larguraFixaMaxima = 200;

class ConsultaRecusada extends Error {
  constructor(readonly motivo: MotivoRecusa) {
    super(motivo);
  }
}

function recusar(motivo: MotivoRecusa): never {
  throw new ConsultaRecusada(motivo);
}

function verificarTipo(tipo: DataTypeDef): void {
  if (tipo.kind === "array") return verificarTipo(tipo.arrayOf);
  const nome = tipo.name.toLowerCase();
  if (tipo.schema || !tiposPermitidos.has(nome)) recusar("tipo_nao_permitido");
  if (tiposDeLarguraFixa.has(nome) && tipo.config?.some((largura) => largura > larguraFixaMaxima)) {
    recusar("texto_amplificado");
  }
}

function verificarOrdenacao(ordens: OrderByStatement[] | null | undefined, escopo: Escopo): void {
  ordens?.forEach((ordem) => verificarExpressao(ordem.by, escopo));
}

function entrarEmAmplificadora(escopo: Escopo): Escopo {
  if (escopo.interno || escopo.dentroDeAmplificadora) recusar("texto_amplificado");
  return { ...escopo, dentroDeAmplificadora: true };
}

function leUmaViewSo(instrucao: Statement): boolean {
  if (instrucao.type !== "select" || instrucao.from?.length !== 1) return false;
  const [origem] = instrucao.from;
  return origem.type === "table" && Boolean(origem.name.schema);
}

function verificarExpressao(expressao: Expr | null | undefined, escopo: Escopo): void {
  if (!expressao) return;
  switch (expressao.type) {
    case "ref":
      if (!expressao.table && nomesDeSistema.has(expressao.name.toLowerCase())) recusar("nome_de_sistema");
      return;
    case "integer":
    case "numeric":
    case "string":
    case "boolean":
    case "null":
      return;
    case "keyword":
      if (!palavrasPermitidas.has(expressao.keyword)) recusar("palavra_nao_permitida");
      return;
    case "constant":
      return verificarTipo(expressao.dataType);
    case "cast":
      verificarTipo(expressao.to);
      return verificarExpressao(expressao.operand, escopo);
    case "binary":
      if (expressao.opSchema) recusar("operador_qualificado");
      // a || b soma tamanhos em vez de multiplicar: no select de fora os operandos seguem com o mesmo escopo,
      // e obra || ' - ' || replace(tipo, '_', ' ') passa. Em CTE ou dentro de replace o valor seria reusado.
      if (expressao.op === "||") entrarEmAmplificadora(escopo);
      // Lista ao lado de comparação (in, igualdade de linha) vira booleano e não leva texto adiante.
      [expressao.left, expressao.right].forEach((lado) => {
        if (lado.type === "list") lado.expressions.forEach((item) => verificarExpressao(item, escopo));
        else verificarExpressao(lado, escopo);
      });
      return;
    case "unary":
      if (expressao.opSchema) recusar("operador_qualificado");
      return verificarExpressao(expressao.operand, escopo);
    case "ternary":
      [expressao.value, expressao.lo, expressao.hi].forEach((parte) => verificarExpressao(parte, escopo));
      return;
    case "member":
      return verificarExpressao(expressao.operand, escopo);
    case "arrayIndex":
      verificarExpressao(expressao.array, escopo);
      return verificarExpressao(expressao.index, escopo);
    case "list":
    case "array": {
      const escopoItens = entrarEmAmplificadora(escopo);
      expressao.expressions.forEach((item) => verificarExpressao(item, escopoItens));
      return;
    }
    case "extract":
      return verificarExpressao(expressao.from, escopo);
    case "substring":
      [expressao.value, expressao.from, expressao.for].forEach((parte) => verificarExpressao(parte, escopo));
      return;
    case "overlay": {
      const escopoPartes = entrarEmAmplificadora(escopo);
      [expressao.value, expressao.placing, expressao.from, expressao.for].forEach((parte) =>
        verificarExpressao(parte, escopoPartes),
      );
      return;
    }
    case "case":
      verificarExpressao(expressao.value, escopo);
      expressao.whens.forEach(({ when, value }) => {
        verificarExpressao(when, escopo);
        verificarExpressao(value, escopo);
      });
      return verificarExpressao(expressao.else, escopo);
    case "call": {
      const { function: funcao } = expressao;
      const nome = funcao.name.toLowerCase();
      if (funcao.schema || !funcoesPermitidas.has(nome)) recusar("funcao_nao_permitida");
      if (funcoesQueJuntamLinhas.has(nome) && (!escopo.umaViewSo || expressao.over)) recusar("texto_amplificado");
      const escopoArgumentos = funcoesAmplificadoras.has(nome) ? entrarEmAmplificadora(escopo) : escopo;
      expressao.args.forEach((argumento) => verificarExpressao(argumento, escopoArgumentos));
      verificarExpressao(expressao.filter, escopo);
      verificarOrdenacao(expressao.orderBy, escopo);
      if (expressao.withinGroup) verificarExpressao(expressao.withinGroup.by, escopo);
      expressao.over?.partitionBy?.forEach((parte) => verificarExpressao(parte, escopo));
      return verificarOrdenacao(expressao.over?.orderBy, escopo);
    }
    case "array select":
      if (!leUmaViewSo(expressao.select)) recusar("texto_amplificado");
      return verificarInstrucao(expressao.select, { ...entrarEmAmplificadora(escopo), interno: true });
    case "select":
    case "union":
    case "union all":
    case "values":
    case "with":
      return verificarInstrucao(expressao, { ...escopo, interno: true });
    default:
      recusar("construcao_nao_permitida");
  }
}

function verificarOrigem(origem: From, escopo: Escopo): void {
  if (origem.type === "table") {
    const { schema, name } = origem.name;
    if (schema ? !escopo.relacoes.has(`${schema}.${name}`) : !escopo.ctes.has(name)) {
      recusar("relacao_fora_do_catalogo");
    }
  } else if (origem.type === "statement") {
    verificarInstrucao(origem.statement, { ...escopo, interno: true });
  } else {
    recusar("funcao_no_from");
  }
  verificarExpressao(origem.join?.on, escopo);
}

// Vírgula, cross join e join com on sem coluna (on true) multiplicam as linhas das duas relações.
function semCondicaoDeJuncao(origem: From): boolean {
  const juncao = origem.join;
  if (!juncao || juncao.type === "CROSS JOIN") return true;
  return !juncao.using?.length && !temReferencia(juncao.on);
}

function verificarSelect(select: SelectFromStatement, escopoDeFora: Escopo): void {
  if (select.for || select.skip) recusar("trava_de_linha");
  const origens = select.from ?? [];
  if (origens.slice(1).filter(semCondicaoDeJuncao).length > 1) recusar("juncao_sem_condicao");
  const escopo: Escopo = { ...escopoDeFora, umaViewSo: leUmaViewSo(select) };
  select.columns?.forEach((coluna) => verificarExpressao(coluna.expr, escopo));
  select.from?.forEach((origem) => verificarOrigem(origem, escopo));
  verificarExpressao(select.where, escopo);
  select.groupBy?.forEach((grupo) => verificarExpressao(grupo, escopo));
  verificarExpressao(select.having, escopo);
  verificarOrdenacao(select.orderBy, escopo);
  if (Array.isArray(select.distinct)) select.distinct.forEach((item) => verificarExpressao(item, escopo));
  verificarExpressao(select.limit?.limit, escopo);
  verificarExpressao(select.limit?.offset, escopo);
}

// Cada CTE enxerga as anteriores; nome de CTE só vale sem schema, então "staging.x" nunca vira CTE.
function verificarInstrucao(instrucao: Statement, escopo: Escopo): void {
  switch (instrucao.type) {
    case "select":
      return verificarSelect(instrucao, escopo);
    case "union":
    case "union all": {
      // O limite embrulha o union numa tabela derivada; os lados já contam como internos para a segunda leitura
      // do texto reescrito chegar à mesma decisão.
      const escopoLado: Escopo = { ...escopo, interno: true };
      verificarInstrucao(instrucao.left, escopoLado);
      return verificarInstrucao(instrucao.right, escopoLado);
    }
    case "values":
      instrucao.values.forEach((linha) => linha.forEach((valor) => verificarExpressao(valor, escopo)));
      return;
    case "with": {
      const visiveis = new Set(escopo.ctes);
      const escopoCte: Escopo = { ...escopo, ctes: visiveis, interno: true };
      instrucao.bind.forEach(({ alias, statement }) => {
        verificarInstrucao(statement, escopoCte);
        visiveis.add(alias.name);
      });
      return verificarInstrucao(instrucao.in, { ...escopo, ctes: visiveis });
    }
    default:
      recusar("instrucao_nao_permitida");
  }
}

function limiteLiteral(expressao: Expr | null | undefined): number | undefined {
  if (!expressao) return undefined;
  if (expressao.type !== "integer") recusar("limite_nao_literal");
  return expressao.value;
}

// Limite vale para a consulta de fora; union e values ficam dentro de um select para receber o limite.
function aplicarLimite(instrucao: SelectStatement): SelectStatement {
  if (instrucao.type === "with") return { ...instrucao, in: aplicarLimite(instrucao.in as SelectStatement) };
  if (instrucao.type !== "select") {
    return {
      type: "select",
      columns: [{ expr: { type: "ref", name: "*" } }],
      from: [{ type: "statement", statement: instrucao, alias: "consulta" }],
      limit: { limit: { type: "integer", value: limiteLinhasConsulta } },
    };
  }
  const limite = limiteLiteral(instrucao.limit?.limit);
  limiteLiteral(instrucao.limit?.offset);
  if (limite !== undefined && limite > limiteLinhasConsulta) recusar("limite_acima_do_teto");
  if (limite !== undefined) return instrucao;
  return { ...instrucao, limit: { ...instrucao.limit, limit: { type: "integer", value: limiteLinhasConsulta } } };
}

const algarismoNoFim = /\d\.?$/;
const comecoDeNome = /[A-Za-z_]/;

// O lexer do parser não conhece expoente nem separador: 1e3 vira "1 as e3" e 1_000 vira "1 as _000", e o número
// exibido sairia trocado como se viesse do banco. Nome nunca termina em algarismo colado numa letra (a letra
// faria parte do nome), então todo nó que termina assim é um número lido pela metade. Literal numérico sem
// posição não tem como ser conferido e também é recusado. O(nós).
function recusarNumeroLidoPelaMetade(no: unknown, sql: string): void {
  if (Array.isArray(no)) return no.forEach((item) => recusarNumeroLidoPelaMetade(item, sql));
  if (typeof no !== "object" || no === null) return;
  const { type: tipo, _location: posicao } = no as { type?: unknown; _location?: { end: number } };
  if (!posicao && (tipo === "integer" || tipo === "numeric")) recusar("numero_mal_lido");
  if (posicao && algarismoNoFim.test(sql.slice(Math.max(0, posicao.end - 2), posicao.end)) && comecoDeNome.test(sql.charAt(posicao.end))) {
    recusar("numero_mal_lido");
  }
  Object.values(no).forEach((filho) => recusarNumeroLidoPelaMetade(filho, sql));
}

function analisar(sql: string): Statement {
  let instrucoes: Statement[];
  try {
    instrucoes = parse(sql, { locationTracking: true });
  } catch {
    recusar("sql_nao_reconhecido");
  }
  if (instrucoes.length !== 1) recusar("mais_de_uma_instrucao");
  recusarNumeroLidoPelaMetade(instrucoes[0], sql);
  return instrucoes[0];
}

// Procura um nó ref em qualquer ponto da expressão, inclusive em subconsulta: O(nós).
function temReferencia(no: unknown): boolean {
  if (Array.isArray(no)) return no.some(temReferencia);
  if (typeof no !== "object" || no === null) return false;
  if ((no as { type?: unknown }).type === "ref") return true;
  return Object.values(no).some(temReferencia);
}

// Consulta só de constantes (select 42 as total) viraria "número devolvido pela consulta" na resposta: o select
// de fora precisa ler uma relação, e cada coluna de saída precisa citar ao menos uma coluna dela.
function verificarSaida(instrucao: Statement): void {
  switch (instrucao.type) {
    case "select":
      if (!instrucao.from?.length) recusar("sem_from");
      instrucao.columns?.forEach((coluna) => {
        if (!temReferencia(coluna.expr)) recusar("coluna_sem_referencia");
      });
      return;
    case "union":
    case "union all":
      verificarSaida(instrucao.left);
      return verificarSaida(instrucao.right);
    case "with":
      return verificarSaida(instrucao.in);
    default:
      recusar("sem_from");
  }
}

const operadoresDeConta = new Set(["+", "-", "*", "/", "%", "^", "||"]);
const funcoesQueRepassamArgumentos = new Set(["coalesce", "nullif", "greatest", "least", "power", "mod", "div"]);
const funcoesQueRepassamOPrimeiro = new Set([
  "abs", "round", "trunc", "ceil", "ceiling", "floor", "sign", "sqrt", "to_char",
  "sum", "avg", "min", "max", "first_value", "last_value", "lag", "lead",
]);

// Zero e um ficam de fora: são o coalesce(x, 0), o nullif(x, 0), o 1 - fração e o then 1 else 0 de toda consulta.
// Texto conta quando é número ('42000000'::numeric); vazio e não numérico ficam de fora.
function numeroDigitado(valor: unknown): boolean {
  if (typeof valor !== "number" && (typeof valor !== "string" || valor.trim() === "")) return false;
  const numero = Number(valor);
  return Number.isFinite(numero) && numero !== 0 && Math.abs(numero) !== 1;
}

// Segue só as posições em que o literal vira valor exibido: operando de conta, ramo de case, argumento que a
// função repassa. Casas de round, condição de when e de filter e limite não contam.
function expressaoUsaNumeroDigitado(expressao: Expr | null | undefined): boolean {
  if (!expressao) return false;
  switch (expressao.type) {
    case "integer":
    case "numeric":
    case "string":
    case "constant":
      return numeroDigitado(expressao.value);
    case "cast":
    case "unary":
      return expressaoUsaNumeroDigitado(expressao.operand);
    case "binary":
      return (
        operadoresDeConta.has(expressao.op) &&
        (expressaoUsaNumeroDigitado(expressao.left) || expressaoUsaNumeroDigitado(expressao.right))
      );
    case "case":
      return expressao.whens.some(({ value }) => expressaoUsaNumeroDigitado(value)) || expressaoUsaNumeroDigitado(expressao.else);
    case "list":
    case "array":
      return expressao.expressions.some(expressaoUsaNumeroDigitado);
    case "call": {
      const nome = expressao.function.name.toLowerCase();
      if (funcoesQueRepassamArgumentos.has(nome)) return expressao.args.some(expressaoUsaNumeroDigitado);
      return funcoesQueRepassamOPrimeiro.has(nome) && expressaoUsaNumeroDigitado(expressao.args[0]);
    }
    case "select":
    case "union":
    case "union all":
    case "values":
    case "with":
      return instrucaoUsaNumeroDigitado(expressao);
    default:
      return false;
  }
}

// Olha as colunas de todo select, inclusive de CTE e tabela derivada, porque o valor delas chega à saída.
// É aviso, não barreira: número montado por outro caminho (length de um texto, por exemplo) passa sem ele.
function instrucaoUsaNumeroDigitado(instrucao: Statement): boolean {
  switch (instrucao.type) {
    case "select":
      return (
        (instrucao.columns ?? []).some((coluna) => expressaoUsaNumeroDigitado(coluna.expr)) ||
        (instrucao.from ?? []).some((origem) => origem.type === "statement" && instrucaoUsaNumeroDigitado(origem.statement))
      );
    case "union":
    case "union all":
      return instrucaoUsaNumeroDigitado(instrucao.left) || instrucaoUsaNumeroDigitado(instrucao.right);
    case "values":
      return instrucao.values.some((linha) => linha.some(expressaoUsaNumeroDigitado));
    case "with":
      return instrucao.bind.some(({ statement }) => instrucaoUsaNumeroDigitado(statement)) || instrucaoUsaNumeroDigitado(instrucao.in);
    default:
      return false;
  }
}

function serializar(sql: string, relacoes: ReadonlySet<string>): { sql: string; numeroDigitado: boolean } {
  const instrucao = analisar(sql);
  verificarInstrucao(instrucao, { relacoes, ctes: new Set() });
  verificarSaida(instrucao);
  return {
    sql: toSql.statement(aplicarLimite(instrucao as SelectStatement)),
    numeroDigitado: instrucaoUsaNumeroDigitado(instrucao),
  };
}

// O(t) no tamanho do texto: um parse e uma caminhada na árvore, repetidos uma vez sobre o texto gerado.
// A segunda volta prova que o SQL reescrito é lido do mesmo jeito; o banco executa só esse texto.
// perfil é o valor cru de app.perfil_atual (ou do claim), nunca o nome de exibição.
export function validarSql(sql: string, perfil: string | null = null): ResultadoValidacao {
  try {
    const relacoes = relacoesPermitidasDoPerfil(perfil);
    const reescrito = serializar(sql, relacoes);
    if (serializar(reescrito.sql, relacoes).sql !== reescrito.sql) recusar("reescrita_instavel");
    return { ok: true, ...reescrito };
  } catch (erro) {
    if (erro instanceof ConsultaRecusada) return { ok: false, motivo: erro.motivo };
    return { ok: false, motivo: "falha_inesperada" };
  }
}
