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
  | "sem_from"
  | "coluna_sem_referencia"
  | "falha_inesperada";

export type ResultadoValidacao = { ok: true; sql: string } | { ok: false; motivo: MotivoRecusa };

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

// As CTEs mudam a cada with; as relações do catálogo valem para a instrução inteira. dentroDeAmplificadora diz
// que a expressão está nos argumentos de replace, concat ou string_agg, inclusive dentro de subconsulta.
type Escopo = { relacoes: ReadonlySet<string>; ctes: ReadonlySet<string>; dentroDeAmplificadora?: boolean };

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

// Cada nível de replace aninhado multiplica o texto: sete níveis sobre uma palavra dão uma célula de 100 MB.
// Uma amplificadora dentro da outra é recusada; uma só, sobre coluna, não passa do tamanho da coluna ao quadrado.
const funcoesAmplificadoras = new Set(["replace", "concat", "concat_ws", "string_agg"]);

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
  if (tipo.schema || !tiposPermitidos.has(tipo.name.toLowerCase())) recusar("tipo_nao_permitido");
}

function verificarOrdenacao(ordens: OrderByStatement[] | null | undefined, escopo: Escopo): void {
  ordens?.forEach((ordem) => verificarExpressao(ordem.by, escopo));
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
      verificarExpressao(expressao.left, escopo);
      return verificarExpressao(expressao.right, escopo);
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
    case "array":
      expressao.expressions.forEach((item) => verificarExpressao(item, escopo));
      return;
    case "extract":
      return verificarExpressao(expressao.from, escopo);
    case "substring":
      [expressao.value, expressao.from, expressao.for].forEach((parte) => verificarExpressao(parte, escopo));
      return;
    case "overlay":
      [expressao.value, expressao.placing, expressao.from, expressao.for].forEach((parte) => verificarExpressao(parte, escopo));
      return;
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
      const amplificadora = funcoesAmplificadoras.has(nome);
      if (amplificadora && escopo.dentroDeAmplificadora) recusar("texto_amplificado");
      const escopoArgumentos = amplificadora ? { ...escopo, dentroDeAmplificadora: true } : escopo;
      expressao.args.forEach((argumento) => verificarExpressao(argumento, escopoArgumentos));
      verificarExpressao(expressao.filter, escopo);
      verificarOrdenacao(expressao.orderBy, escopo);
      if (expressao.withinGroup) verificarExpressao(expressao.withinGroup.by, escopo);
      expressao.over?.partitionBy?.forEach((parte) => verificarExpressao(parte, escopo));
      return verificarOrdenacao(expressao.over?.orderBy, escopo);
    }
    case "array select":
      return verificarInstrucao(expressao.select, escopo);
    case "select":
    case "union":
    case "union all":
    case "values":
    case "with":
      return verificarInstrucao(expressao, escopo);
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
    verificarInstrucao(origem.statement, escopo);
  } else {
    recusar("funcao_no_from");
  }
  verificarExpressao(origem.join?.on, escopo);
}

function verificarSelect(select: SelectFromStatement, escopo: Escopo): void {
  if (select.for || select.skip) recusar("trava_de_linha");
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
    case "union all":
      verificarInstrucao(instrucao.left, escopo);
      return verificarInstrucao(instrucao.right, escopo);
    case "values":
      instrucao.values.forEach((linha) => linha.forEach((valor) => verificarExpressao(valor, escopo)));
      return;
    case "with": {
      const visiveis = new Set(escopo.ctes);
      const interno: Escopo = { ...escopo, ctes: visiveis };
      instrucao.bind.forEach(({ alias, statement }) => {
        verificarInstrucao(statement, interno);
        visiveis.add(alias.name);
      });
      return verificarInstrucao(instrucao.in, interno);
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

function analisar(sql: string): Statement {
  let instrucoes: Statement[];
  try {
    instrucoes = parse(sql);
  } catch {
    recusar("sql_nao_reconhecido");
  }
  if (instrucoes.length !== 1) recusar("mais_de_uma_instrucao");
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

function serializar(sql: string, relacoes: ReadonlySet<string>): string {
  const instrucao = analisar(sql);
  verificarInstrucao(instrucao, { relacoes, ctes: new Set() });
  verificarSaida(instrucao);
  return toSql.statement(aplicarLimite(instrucao as SelectStatement));
}

// O(t) no tamanho do texto: um parse e uma caminhada na árvore, repetidos uma vez sobre o texto gerado.
// A segunda volta prova que o SQL reescrito é lido do mesmo jeito; o banco executa só esse texto.
// perfil é o valor cru de app.perfil_atual (ou do claim), nunca o nome de exibição.
export function validarSql(sql: string, perfil: string | null = null): ResultadoValidacao {
  try {
    const relacoes = relacoesPermitidasDoPerfil(perfil);
    const reescrito = serializar(sql, relacoes);
    if (serializar(reescrito, relacoes) !== reescrito) recusar("reescrita_instavel");
    return { ok: true, sql: reescrito };
  } catch (erro) {
    if (erro instanceof ConsultaRecusada) return { ok: false, motivo: erro.motivo };
    return { ok: false, motivo: "falha_inesperada" };
  }
}
