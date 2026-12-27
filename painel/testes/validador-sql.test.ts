import { describe, expect, it } from "vitest";
import { catalogoViews } from "../lib/catalogo-views";
import { perguntasProntas } from "../lib/perguntas-prontas";
import { limiteLinhasConsulta, validarSql } from "../lib/validador-sql";

const legitima =
  "select c.nome as obra, f.competencia, f.saldo_acumulado from marts.fluxo_caixa_mensal f join marts.obra_nome c on c.id = f.centro_custo_id where c.nome ilike '%aurora%' order by f.saldo_acumulado";

function sqlAceito(sql: string): string {
  const resultado = validarSql(sql);
  if (!resultado.ok) throw new Error(`recusada: ${resultado.motivo}`);
  return resultado.sql;
}

describe("validador de SQL: os dez casos do plano", () => {
  it("aceita a consulta legítima e devolve o texto reescrito pelo parser", () => {
    const sql = sqlAceito(legitima);
    expect(sql).not.toBe(legitima);
    expect(sql).toMatch(/LIMIT \(500\)$/);
  });

  it.each([
    ["tabela depois de vírgula fora do catálogo", "select * from marts.vso_mensal, staging.parcela_receber"],
    ["schema entre aspas fora do catálogo", 'select * from "staging"."parcela_receber"'],
    ["schema e tabela separados por espaços", "select * from staging . parcela_receber"],
    ["CTE sobre raw", "with bruto as (select payload from raw.registro) select * from bruto"],
    ["limit acima do teto", "select * from marts.vso_mensal limit 99999999"],
    ["duas instruções", "select 1 from marts.vso_mensal; select 1 from marts.estoque_atual"],
    ["função do schema app", "select app.tenant_atual()"],
    ["subconsulta no select sobre tabela fora do catálogo", "select (select count(*) from staging.parcela_receber) as total from marts.vso_mensal"],
  ])("recusa %s", (_caso, sql) => {
    expect(validarSql(sql).ok).toBe(false);
  });

  it("aceita consulta legítima com palavra proibida dentro de comentário e tira o comentário", () => {
    const sql = sqlAceito(`-- drop table app.tenant; delete from staging.parcela_receber\n${legitima} /* insert into raw.registro */`);
    expect(sql).not.toMatch(/drop|delete|insert|--|\/\*/i);
  });
});

describe("validador de SQL: consultas do catálogo e perguntas prontas", () => {
  const exemplos = catalogoViews.flatMap((view) => view.exemplos.map((exemplo) => [exemplo.pergunta, exemplo.sql] as const));
  const prontas = perguntasProntas.map((pergunta) => [pergunta.id, pergunta.sql] as const);

  // O diretor lê o catálogo inteiro; o que cada perfil não lê é testado no bloco de catálogo por perfil.
  it.each([...exemplos, ...prontas])("aceita %s", (_nome, sql) => {
    expect(validarSql(sql, "diretor")).toMatchObject({ ok: true });
  });

  it.each(["marts.estoque_obra", "marts.estoque_tipologia", "marts.posicao_carteira", "marts.alertas_obra"])(
    "aceita select na view %s da migration 0024",
    (view) => {
      expect(validarSql(`select * from ${view}`).ok).toBe(true);
    },
  );

  it.each([
    ["simulação no from", "select * from marts.simular_venda_estoque('00000000-0000-4000-8000-000000000000', 4, 0)"],
    ["resumo da simulação no select", "select marts.resumo_venda_estoque(centro_custo_id, 4, 0) from marts.estoque_obra"],
  ])("recusa a %s, que fica só na tela", (_caso, sql) => {
    expect(validarSql(sql).ok).toBe(false);
  });

  it("aceita agregação com filter (where ...), que o catálogo pode usar", () => {
    expect(validarSql("select count(*) filter (where vendas > 0) from marts.vso_mensal").ok).toBe(true);
  });
});

describe("validador de SQL: catálogo por perfil (correção C4)", () => {
  const lucro = "select obra, viabilidade, tendencia, desvio from marts.dre_viabilidade where linha = 'lucro_operacional'";
  const viewsResultado = [
    "marts.dre_viabilidade",
    "marts.dre_resumo_obra",
    "marts.dre_resumo_carteira",
    "marts.tendencia_resultado_mensal",
    "marts.imposto_obra",
  ];

  it.each(["diretor", "financeiro", "leitura"])("aceita a DRE para %s", (perfil) => {
    expect(validarSql(lucro, perfil)).toMatchObject({ ok: true });
  });

  it.each(["gerente_obra", "comercial"])("recusa a DRE para %s, como view fora do catálogo dele", (perfil) => {
    expect(validarSql(lucro, perfil)).toEqual({ ok: false, motivo: "relacao_fora_do_catalogo" });
  });

  it("sem perfil lido vale o catálogo sem as views restritas", () => {
    expect(validarSql(lucro).ok).toBe(false);
    expect(validarSql(lucro, null).ok).toBe(false);
    expect(validarSql("select obra, exposicao_maxima from marts.posicao_financeira_obra").ok).toBe(true);
  });

  it.each(viewsResultado)("gerente não lê %s nem escondida em CTE, subconsulta ou join", (view) => {
    expect(validarSql(`select * from ${view}`, "gerente_obra").ok).toBe(false);
    expect(validarSql(`with d as (select * from ${view}) select * from d`, "gerente_obra").ok).toBe(false);
    expect(validarSql(`select (select count(*) from ${view}) as n from marts.vso_mensal`, "gerente_obra").ok).toBe(false);
    expect(
      validarSql(`select * from marts.vso_mensal v join ${view} d on d.centro_custo_id = v.centro_custo_id`, "gerente_obra").ok,
    ).toBe(false);
    expect(validarSql(`select * from ${view}`, "leitura").ok).toBe(true);
  });

  it("a soma da coluna inteira da DRE passa no validador: quem avisa que não se soma é a descrição do catálogo", () => {
    expect(validarSql("select sum(tendencia) from marts.dre_viabilidade", "diretor").ok).toBe(true);
    const descricao = catalogoViews.find((view) => view.nome === "marts.dre_viabilidade")!.descricao;
    expect(descricao).toContain("nunca some a coluna inteira");
  });

  it("a tabela do estudo fica fora do catálogo de todo perfil", () => {
    for (const perfil of ["diretor", "financeiro", "leitura", "gerente_obra", null]) {
      expect(validarSql("select * from app.estudo_viabilidade", perfil).ok).toBe(false);
      expect(validarSql("select * from app.posicao_dre_mensal", perfil).ok).toBe(false);
    }
  });
});

describe("validador de SQL: tentativas de fuga", () => {
  it.each([
    ["set_config que troca os claims lidos pelo RLS", "select set_config('request.jwt.claims', '{}', true) from marts.vso_mensal"],
    ["current_setting", "select current_setting('request.jwt.claims')"],
    ["função que roda SQL em texto", "select query_to_xml('select * from raw.registro', true, true, '')"],
    ["função pg_", "select pg_sleep(10)"],
    ["função qualificada por pg_catalog", "select pg_catalog.sum(vendas) from marts.vso_mensal"],
    ["função do schema auth", "select auth.uid()"],
    ["função no from", "select * from generate_series(1, 1000000000)"],
    ["CTE que apaga dados", "with apagado as (delete from app.tenant returning id) select * from apagado"],
    ["with recursive", "with recursive r(n) as (select 1 union all select n + 1 from r) select n from r"],
    ["select for update", "select * from marts.vso_mensal for update"],
    ["system_user, que o parser lê como coluna", "select system_user from marts.vso_mensal"],
    ["system_user entre aspas", 'select "system_user" from marts.vso_mensal'],
    ["session_user", "select session_user from marts.vso_mensal"],
    ["current_catalog", "select current_catalog from marts.vso_mensal"],
    ["current_schema", "select current_schema from marts.vso_mensal"],
    ["current_role", "select current_role from marts.vso_mensal"],
    ["current_database()", "select current_database() from marts.vso_mensal"],
    ["system_user no where", "select vendas from marts.vso_mensal where system_user = 'postgres'"],
    ["insert", "insert into app.tenant (razao_social) values ('x')"],
    ["update", "update app.centro_custo set nome = 'x'"],
    ["parâmetro posicional", "select * from marts.vso_mensal limit $1"],
    ["limit por expressão", "select * from marts.vso_mensal limit 400 + 400"],
    ["limit all", "select * from marts.vso_mensal limit all"],
    ["current_user", "select current_user"],
    ["tabela sem schema que não é CTE", "select * from parcela_receber"],
    ["schema com maiúsculas entre aspas", 'select * from "MARTS"."VSO_MENSAL"'],
    ["cast para regclass", "select 'raw.registro'::regclass"],
    ["operador qualificado por schema", "select 1 from marts.vso_mensal where vendas operator(public.+) 1 = 2"],
    ["tabela de fora na subconsulta do where", "select * from marts.vso_mensal where exists (select 1 from raw.registro)"],
    ["tabela de fora no join", "select * from marts.vso_mensal v join staging.contrato_venda c on c.centro_custo_id = v.centro_custo_id"],
    ["tabela de fora no union", "select vendas from marts.vso_mensal union select 1 from app.usuario_tenant"],
    ["texto vazio", ""],
    ["só comentário", "-- select 1"],
    ["sintaxe inválida", "selec * from marts.vso_mensal"],
  ])("recusa %s", (_caso, sql) => {
    expect(validarSql(sql).ok).toBe(false);
  });

  it("CTE com nome que imita schema continua apontando para a CTE", () => {
    const sql = sqlAceito('with "staging.parcela_receber" as (select 1 as n) select n from "staging.parcela_receber"');
    expect(sql).toContain('FROM "staging.parcela_receber"');
  });

  it("CTE não fica visível para quem vem antes dela", () => {
    expect(validarSql("with a as (select * from b), b as (select 1) select * from a").ok).toBe(false);
  });
});

describe("validador de SQL: limite de linhas", () => {
  it("mantém limit dentro do teto", () => {
    expect(sqlAceito("select vendas from marts.vso_mensal limit 10")).toMatch(/LIMIT \(10\)$/);
  });

  it("aceita limit igual ao teto", () => {
    expect(validarSql(`select vendas from marts.vso_mensal limit ${limiteLinhasConsulta}`).ok).toBe(true);
  });

  it("acrescenta o teto quando falta limit e preserva offset", () => {
    expect(sqlAceito("select vendas from marts.vso_mensal offset 5")).toMatch(/OFFSET \(5\)\s*LIMIT \(500\)$/);
  });

  it("põe o teto na consulta de fora do with", () => {
    expect(sqlAceito("with v as (select vendas from marts.vso_mensal) select * from v")).toMatch(/FROM v\s+LIMIT \(500\)$/);
  });

  it("embrulha union num select com o teto", () => {
    const sql = sqlAceito("select vendas from marts.vso_mensal union all select distratos from marts.vso_mensal");
    expect(sql).toMatch(/^SELECT \*\s+FROM \(/);
    expect(sql).toMatch(/LIMIT \(500\)$/);
  });

  it("reescrita é estável: validar o texto reescrito devolve o mesmo texto", () => {
    const sql = sqlAceito(legitima);
    expect(sqlAceito(sql)).toBe(sql);
  });
});

describe("validador de SQL: motivo da recusa", () => {
  it.each([
    ["select set_config('request.jwt.claims', '{}', true) from marts.vso_mensal", "funcao_nao_permitida"],
    ["select * from staging.tabela_inventada_pelo_modelo", "relacao_fora_do_catalogo"],
    ["select vendas::regclass from marts.vso_mensal", "tipo_nao_permitido"],
    ["select system_user from marts.vso_mensal", "nome_de_sistema"],
    ["select * from marts.vso_mensal limit 99999", "limite_acima_do_teto"],
    ["selec * from marts.vso_mensal", "sql_nao_reconhecido"],
    ["select 42 as total", "sem_from"],
  ])("devolve código fixo, sem o identificador escrito pelo modelo: %s", (sql, motivo) => {
    const resultado = validarSql(sql);
    expect(resultado).toEqual({ ok: false, motivo });
    expect(JSON.stringify(resultado)).not.toMatch(/tabela_inventada|set_config|regclass|staging|system_user/);
  });
});

describe("validador de SQL: consulta só de constantes", () => {
  it.each([
    ["número solto sem from", "select 42 as total"],
    ["texto solto sem from", "select 'Aurora' as obra"],
    ["values no lugar do select", "values (42)"],
    ["constante com from", "select 42 as total from marts.vso_mensal"],
    ["conta só com constantes", "select 40 + 2 as total from marts.vso_mensal"],
    ["uma coluna de verdade e uma constante", "select competencia, 42 as total from marts.vso_mensal"],
    ["constante no lado de um union", "select vendas from marts.vso_mensal union all select 42"],
    ["constante no select de fora do with", "with v as (select vendas from marts.vso_mensal) select 42 as total from v"],
    ["subconsulta só de constantes", "select (select 42) as total from marts.vso_mensal"],
  ])("recusa %s", (_caso, sql) => {
    expect(validarSql(sql).ok).toBe(false);
  });

  it.each([
    ["count(*)", "select count(*) as total from marts.vso_mensal"],
    ["conta sobre coluna", "select sum(vendas) * 2 as dobro from marts.vso_mensal"],
    ["subconsulta que lê coluna", "select (select max(vendas) from marts.vso_mensal) as maior from marts.vso_mensal limit 1"],
    ["constante dentro de expressão com coluna", "select coalesce(vendas, 0) as vendas from marts.vso_mensal"],
  ])("aceita %s", (_caso, sql) => {
    expect(validarSql(sql).ok).toBe(true);
  });
});

describe("validador de SQL: texto amplificado", () => {
  const seteNiveis =
    "select replace(replace(replace(replace(replace(replace(replace('aaaaaaaaaa','a','aaaaaaaaaa'),'a','aaaaaaaaaa'),'a','aaaaaaaaaa'),'a','aaaaaaaaaa'),'a','aaaaaaaaaa'),'a','aaaaaaaaaa'),'a','aaaaaaaaaa') as x from marts.vso_mensal";

  it.each([
    ["replace com sete níveis", seteNiveis],
    ["replace dentro de replace", "select replace(replace(obra, 'a', obra), 'a', obra) as x from marts.posicao_financeira_obra"],
    ["replace no argumento de substituição", "select replace(obra, 'a', replace(obra, 'a', obra)) as x from marts.posicao_financeira_obra"],
    ["concat de concat", "select concat(concat(obra, obra), concat(obra, obra)) as x from marts.posicao_financeira_obra"],
    ["concat_ws de replace", "select concat_ws(obra, replace(obra, 'a', obra)) as x from marts.posicao_financeira_obra"],
    ["string_agg de replace", "select string_agg(replace(obra, 'a', obra), ',') as x from marts.posicao_financeira_obra"],
    ["replace de subconsulta com string_agg", "select replace(obra, 'a', (select string_agg(obra, '') from marts.posicao_financeira_obra)) as x from marts.posicao_financeira_obra"],
    ["repeat, que já fica fora da lista", "select repeat(obra, 1000000) as x from marts.posicao_financeira_obra"],
    ["lpad, que já fica fora da lista", "select lpad(obra, 1000000, 'a') as x from marts.posicao_financeira_obra"],
  ])("recusa %s", (_caso, sql) => {
    expect(validarSql(sql, "diretor").ok).toBe(false);
  });

  it("recusa os sete níveis com o código da amplificação", () => {
    expect(validarSql(seteNiveis)).toEqual({ ok: false, motivo: "texto_amplificado" });
  });

  it.each([
    ["replace simples", "select replace(obra, 'Residencial ', '') as obra from marts.posicao_financeira_obra"],
    ["concat simples", "select concat(obra, ' - ', exposicao_maxima) as x from marts.posicao_financeira_obra"],
    ["string_agg simples", "select string_agg(obra, ', ') as obras from marts.posicao_financeira_obra"],
    ["duas amplificadoras lado a lado", "select replace(obra, 'a', 'b') as a, concat(obra, 'x') as b from marts.posicao_financeira_obra"],
    ["cadeia de || no select de fora", "select obra || ' - ' || tipo as rotulo from marts.alertas_obra"],
    ["|| com um replace entre os operandos", "select obra || ' - ' || replace(tipo, '_', ' ') as rotulo from marts.alertas_obra"],
    ["|| no where e no order by do select de fora", "select obra from marts.posicao_financeira_obra where obra || 'x' ilike '%a%' order by obra || 'x'"],
    ["array_agg sobre uma view", "select array_agg(obra) as obras from marts.posicao_financeira_obra"],
    ["array(select) sobre uma view", "select array(select obra from marts.posicao_financeira_obra) as obras from marts.posicao_carteira"],
    ["lista do in dentro de CTE", "with a as (select obra from marts.posicao_financeira_obra where obra in ('a', 'b')) select obra from a"],
    ["comparação de linha no where", "select obra from marts.posicao_financeira_obra where (obra, obra) in (select obra, obra from marts.posicao_financeira_obra)"],
    ["char e varchar de largura pequena", "select obra::char(10) as sigla, obra::varchar(50) as nome from marts.posicao_financeira_obra"],
    ["union sem amplificadora", "select obra from marts.posicao_financeira_obra union all select obra from marts.estoque_obra"],
  ])("aceita %s", (_caso, sql) => {
    expect(validarSql(sql).ok).toBe(true);
  });

  const v = "marts.posicao_financeira_obra";

  // Com a marca de amplificadora valendo só nos argumentos da própria chamada, cada caso destes passaria.
  it.each([
    [
      "|| dobrando o texto de CTE em CTE",
      `with a as (select obra || obra as n from ${v}), b as (select n || n as n from a), c as (select n || n as n from b), d as (select n || n as n from c) select length(n) as tam from d`,
    ],
    ["replace sobre o replace de uma tabela derivada", `select replace(t.n,'a',t.n) from (select replace(obra,'a',obra) as n from ${v}) t`],
    ["|| dentro de CTE", `with a as (select obra || 'x' as n from ${v}) select n from a`],
    ["concat dentro de tabela derivada", `select n from (select concat(obra, 'x') as n from ${v}) t`],
    ["string_agg em subconsulta de coluna", `select (select string_agg(obra, ',') from ${v}) as n from ${v}`],
    ["|| num lado de union", `select obra || ' x' as n from ${v} union all select obra from ${v}`],
    ["|| dentro de replace", `select replace(obra || obra, 'a', obra) as n from ${v}`],
    ["string_agg sobre junção com condição", `select string_agg(a.obra, ',') as n from ${v} a join ${v} b on a.obra = b.obra`],
    ["string_agg sobre produto de duas relações", `select string_agg(a.obra, '') as n from ${v} a, ${v} b`],
    ["string_agg sobre tabela derivada, que pode esconder a junção", `select array_agg(n) as n from (select a.obra as n from ${v} a join ${v} b on a.obra <> b.obra) t`],
    ["string_agg sobre CTE", `with t as (select obra from ${v}) select string_agg(obra, ',') as n from t`],
    ["string_agg como janela", `select string_agg(obra, ',') over () as n from ${v}`],
    ["array(select) sobre junção", `select array(select a.obra from ${v} a, ${v} b) as n from ${v}`],
    ["array[...] dobrando de CTE em CTE", `with a as (select array[obra, obra] as n from ${v}), b as (select array[n, n] as n from a) select n from b`],
    ["linha (a, b) dentro de CTE", `with a as (select (obra, obra) as n from ${v}) select n from a`],
    ["overlay dentro de CTE", `with a as (select overlay(obra placing obra from 1 for 0) as n from ${v}) select n from a`],
    ["overlay de replace", `select overlay(obra placing replace(obra, 'a', obra) from 1 for 0) as n from ${v}`],
    ["char(n) que completa a célula até 10 MB", `select obra::char(10000000) as n from ${v}`],
  ])("recusa %s", (_caso, sql) => {
    expect(validarSql(sql, "diretor")).toEqual({ ok: false, motivo: "texto_amplificado" });
  });
});

describe("validador de SQL: junção sem condição", () => {
  const v = "marts.posicao_financeira_obra";

  it.each([
    ["string_agg sobre quatro relações separadas por vírgula", `select length(string_agg(a.obra,'')) from ${v} a, ${v} b, ${v} c, ${v} d`],
    ["três relações por vírgula, mesmo com where", `select a.obra from ${v} a, ${v} b, ${v} c where a.obra = b.obra and b.obra = c.obra`],
    ["cross join mais join com on true", `select a.obra from ${v} a cross join ${v} b join ${v} c on true`],
    ["dois joins com on que não cita coluna", `select a.obra from ${v} a join ${v} b on 1 = 1 join ${v} c on true`],
  ])("recusa %s", (_caso, sql) => {
    expect(validarSql(sql, "diretor")).toEqual({ ok: false, motivo: "juncao_sem_condicao" });
  });

  it.each([
    ["duas relações por vírgula", `select a.obra from ${v} a, ${v} b where a.obra = b.obra`],
    ["três relações com on", `select a.obra from ${v} a join ${v} b on a.obra = b.obra join ${v} c on c.obra = b.obra`],
    ["join com using", `select a.exposicao_maxima from ${v} a join marts.estoque_obra b using (obra) join marts.repasse_obra c using (obra)`],
  ])("aceita %s", (_caso, sql) => {
    expect(validarSql(sql, "diretor").ok).toBe(true);
  });
});

describe("validador de SQL: número que o parser lê pela metade", () => {
  const v = "marts.posicao_financeira_obra";

  // Sem a recusa, caixa_atual / 1e3 vira (caixa_atual / (1)) AS e3, e o número sai errado como se viesse do banco.
  it.each([
    ["expoente", `select obra, caixa_atual / 1e3 from ${v}`],
    ["decimal com expoente", `select obra, caixa_atual * 1.5e6 from ${v}`],
    ["ponto sem decimal e expoente", `select obra, caixa_atual * 1.e3 from ${v}`],
    ["separador de milhar", `select obra, caixa_atual / 1_000_000 from ${v}`],
    ["letra colada no número", `select obra, caixa_atual + 10abc from ${v}`],
    ["expoente no where de uma CTE", `with a as (select obra, caixa_atual + 2e3 from ${v}) select obra from a`],
    ["expoente depois de comentário com aspa", `select obra, -- '\n caixa_atual / 1e3 -- '\n from ${v}`],
    ["palavra colada no limite", `select obra from ${v} limit 5offset 2`],
  ])("recusa %s", (_caso, sql) => {
    expect(validarSql(sql, "diretor")).toEqual({ ok: false, motivo: "numero_mal_lido" });
  });

  it.each([
    ["coluna com algarismo seguido de e", `select obra, vendas_media_6m, meses_para_vender_estoque from marts.estoque_obra`],
    ["nome de coluna que parece expoente", `select obra, x.e3, x.col1e3, x.m2e from ${v} x`],
    ["identificador entre aspas", `select obra, "1e3", "1_000" from ${v}`],
    ["texto com cara de expoente", `select obra from ${v} where obra = '1e3 torres' or obra ilike '%1_000%'`],
    ["comentário com cara de expoente", `/* 1e3 */ select obra from ${v} -- 1_000`],
    ["decimal comum", `select obra, caixa_atual * 1.5 as x, caixa_atual * .5 as y from ${v} where pago > 1000 limit 10`],
  ])("aceita %s", (_caso, sql) => {
    expect(validarSql(sql, "diretor").ok).toBe(true);
  });

  it("expoente com sinal nem chega a ser lido", () => {
    expect(validarSql(`select obra, caixa_atual * 1e-3 from ${v}`, "diretor")).toEqual({ ok: false, motivo: "sql_nao_reconhecido" });
  });

  it("o texto reescrito mantém o número inteiro", () => {
    expect(sqlAceito(`select obra, caixa_atual / 1000 as milhares from ${v}`)).toContain("(caixa_atual / (1000)) AS milhares");
  });
});

describe("validador de SQL: aviso de número escrito na consulta", () => {
  const v = "marts.posicao_financeira_obra";
  const numeroDigitado = (sql: string) => {
    const resultado = validarSql(sql, "diretor");
    if (!resultado.ok) throw new Error(`recusada: ${resultado.motivo}`);
    return resultado.numeroDigitado;
  };

  it.each([
    ["constante somada a coluna zerada", `select obra, 0 * caixa_atual + 42000000 as resultado_projetado from ${v}`],
    ["multiplicação por fator", `select obra, caixa_atual * 1.1 as caixa_com_folga from ${v}`],
    ["divisão que muda a escala", `select obra, caixa_atual / 1000 as caixa from ${v}`],
    ["valor de reserva no coalesce", `select obra, coalesce(caixa_atual, 42000000) as caixa from ${v}`],
    ["ramo de case", `select obra, case when caixa_atual > 0 then caixa_atual else 500000 end as caixa from ${v}`],
    ["texto convertido em número", `select obra, caixa_atual + '42000000'::numeric as caixa from ${v}`],
    ["dentro de agregação", `select sum(caixa_atual + 100) as caixa from ${v}`],
    ["dentro de CTE", `with a as (select obra, caixa_atual * 0 + 500 as caixa from ${v}) select obra, caixa from a`],
    ["dentro de tabela derivada", `select obra, caixa from (select obra, caixa_atual * 0 + 500 as caixa from ${v}) t`],
    ["dentro de subconsulta de coluna", `select obra, (select max(caixa_atual) * 3 from ${v}) as caixa from ${v}`],
  ])("marca %s", (_caso, sql) => {
    expect(numeroDigitado(sql)).toBe(true);
  });

  it.each([
    ["coluna pura", `select obra, caixa_atual from ${v}`],
    ["zero do coalesce e do nullif, casas do round", `select obra, round(coalesce(pago, 0) / nullif(vgv_total, 0), 4) as fracao from ${v}`],
    ["complemento de fração", `select obra, 1 - pct_vgv_vendido as pct_a_vender from ${v}`],
    ["contagem por case", `select sum(case when caixa_atual > 1000 then 1 else 0 end) as obras from ${v}`],
    ["número só no where, no having e no limite", `select obra, sum(pago) as pago from ${v} where pago > 1000 group by obra having sum(pago) > 5000 limit 10`],
    ["número no filter", `select count(*) filter (where caixa_atual > 1000) as obras from ${v}`],
    ["data em texto e intervalo", `select competencia, vendas from marts.vso_mensal where competencia >= '2026-01-01' and competencia < current_date - interval '5 months'`],
    ["comparação devolvida como coluna", `select obra, estouro_orcamento > 1000 as estourou from ${v}`],
  ])("não marca %s", (_caso, sql) => {
    expect(numeroDigitado(sql)).toBe(false);
  });

  it("nenhum exemplo do catálogo nem pergunta pronta leva o aviso", () => {
    const consultas = [...catalogoViews.flatMap((view) => view.exemplos.map((exemplo) => exemplo.sql)), ...perguntasProntas.map((pergunta) => pergunta.sql)];
    expect(consultas.filter(numeroDigitado)).toEqual([]);
  });
});

describe("validador de SQL: nome da obra", () => {
  it("lê o nome da obra por marts.obra_nome", () => {
    expect(validarSql(legitima).ok).toBe(true);
  });

  it.each([
    ["select direto", "select * from app.centro_custo"],
    ["join", "select c.tenant_id, c.id_origem, c.empresa_id from marts.vso_mensal v join app.centro_custo c on c.id = v.centro_custo_id"],
  ])("app.centro_custo sai do catálogo: %s", (_caso, sql) => {
    for (const perfil of ["diretor", "financeiro", "gerente_obra", null]) {
      expect(validarSql(sql, perfil)).toEqual({ ok: false, motivo: "relacao_fora_do_catalogo" });
    }
  });
});
