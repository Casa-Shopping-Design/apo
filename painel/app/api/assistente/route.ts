import { formatoUuid } from "@/lib/uuid";
import {
  concluirPergunta,
  executarConsultaValidada,
  type LinhaConsulta,
  type UsoModelo,
} from "@/lib/assistente/executar";
import {
  classificarErro,
  criarClienteModelo,
  falhaSemCusto,
  gerarSql,
  prazoChamadaModeloMs,
  statusDoErro,
  type ClienteModelo,
  type SqlGerado,
} from "@/lib/assistente/gerar-sql";
import { reservarPergunta } from "@/lib/assistente/limite";
import { assinarTexto, lerChaveAssinatura } from "@/lib/chave-assinatura";
import { montarTabela, redigirResposta } from "@/lib/assistente/responder";
import { registrar, type CamposLog, type ResultadoLog } from "@/lib/log";
import { mensagens } from "@/lib/mensagens";
import { requisicaoDeOutraOrigem } from "@/lib/origem-requisicao";
import { registrarRequisicaoPainel } from "@/lib/registro-requisicao";
import { decidirDestino } from "@/lib/supabase/nivel-acesso";
import { criarClienteServidor } from "@/lib/supabase/servidor";
import { lerNivelSessao } from "@/lib/supabase/sessao";
import { validarSql } from "@/lib/validador-sql";

const tamanhoMinimo = 3;
const tamanhoMaximo = 500;

// Pior caso, com o cliente do modelo a 20 s e sem retentativa: entrada (sessão, perfil, sonda da chave e reserva)
// + primeira geração (20 s) + segunda geração (20 s, só se começar até 24 s) + consulta (8 s, statement_timeout do
// PostgREST) + redação com o prazo que sobra até 55 s + conclusão. Termina perto de 56 s se a entrada levar até
// uns 30 s; acima disso a redação é pulada e a resposta sai só com a tabela.
export const maxDuration = 60;
const prazoRespostaMs = 55_000;
const inicioMaximoSegundaGeracaoMs = 24_000;
const prazoMinimoRedacaoMs = 2_000;

// Texto fixo assinado pelo servidor e conferido pelo banco antes da reserva: a chave da Vercel diferente da
// gravada no banco aparecia só depois de pagar a geração, como "tente reformular". Não é SQL, então a assinatura
// dele não serve para executar_consulta.
const textoSondaChave = "sonda:chave_assinatura";

const usoZerado: UsoModelo = { tokensEntrada: 0, tokensSaida: 0, custoEstimado: 0 };

type CamposBase = Pick<CamposLog, "id_requisicao" | "rota" | "user_id" | "tenant_id">;

// Classe fixa e status da API, nunca a mensagem: a mensagem do SDK pode repetir trecho da requisição.
function camposErroModelo(erro: unknown): Partial<CamposLog> {
  const status = statusDoErro(erro);
  return { tipo_erro: classificarErro(erro), ...(status === null ? {} : { codigo_erro: String(status) }) };
}

function somar(a: UsoModelo, b: UsoModelo): UsoModelo {
  return {
    tokensEntrada: a.tokensEntrada + b.tokensEntrada,
    tokensSaida: a.tokensSaida + b.tokensSaida,
    custoEstimado: a.custoEstimado + b.custoEstimado,
  };
}

function hojeEmBrasilia(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

// O proxy sobrescreve x-id-requisicao em toda requisição que passa por ele, então o valor lido aqui é o dele
// e correlaciona este log com o cabeçalho devolvido ao navegador. Sem proxy (teste), gera-se um novo.
function lerIdRequisicao(request: Request): string {
  const doProxy = request.headers.get("x-id-requisicao");
  return doProxy && formatoUuid.test(doProxy) ? doProxy : crypto.randomUUID();
}

// Só JSON: formulário de outro site não consegue mandar esse tipo sem passar pelo CORS.
async function lerPergunta(request: Request): Promise<string | null> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) return null;
  try {
    const corpo: unknown = await request.json();
    const pergunta = typeof corpo === "object" && corpo !== null ? (corpo as { pergunta?: unknown }).pergunta : null;
    if (typeof pergunta !== "string") return null;
    const limpa = pergunta.trim();
    return limpa.length >= tamanhoMinimo && limpa.length <= tamanhoMaximo ? limpa : null;
  } catch {
    return null;
  }
}

// Até duas gerações: a segunda recebe o código da recusa e só começa se ainda couber no prazo. O validador é o
// mesmo que o executor usa, com o mesmo perfil. O uso de cada chamada entra em medido assim que ela volta, para
// a falha da chamada seguinte ainda fechar a reserva com o que foi gasto.
async function gerarSqlValido(
  cliente: ClienteModelo,
  pergunta: string,
  perfil: string | null,
  medido: { uso: UsoModelo },
  segundaCabe: () => boolean,
): Promise<{ geracao: SqlGerado; valido: boolean }> {
  const primeira = await gerarSql(cliente, pergunta, perfil);
  medido.uso = somar(medido.uso, primeira.uso);
  if (!primeira.ok) return { geracao: primeira, valido: false };
  const validacao = validarSql(primeira.sql, perfil);
  if (validacao.ok) return { geracao: primeira, valido: true };
  if (!segundaCabe()) return { geracao: primeira, valido: false };

  const segunda = await gerarSql(cliente, pergunta, perfil, validacao.motivo);
  medido.uso = somar(medido.uso, segunda.uso);
  if (!segunda.ok) return { geracao: segunda.parada ? segunda : primeira, valido: false };
  return { geracao: segunda, valido: validarSql(segunda.sql, perfil).ok };
}

function responderErro(status: number, erro: string, idRequisicao: string): Response {
  return Response.json({ ok: false, erro, idRequisicao }, { status, headers: { "cache-control": "no-store" } });
}

const rotaPainel = "/api/assistente";

// Toda resposta, boa ou ruim, deixa a linha painel_api/entrada no monitor, com o resultado do log como classe
// do erro. O registro roda depois da resposta e nunca a derruba; sem usuário na sessão ele não grava.
export async function POST(request: Request): Promise<Response> {
  const inicio = performance.now();
  const idRequisicao = lerIdRequisicao(request);
  const andamento = { resultado: null as ResultadoLog | null };
  let resposta: Response;
  try {
    resposta = await responderPergunta(request, inicio, idRequisicao, andamento);
  } catch (erro) {
    registrarRequisicaoPainel({
      sistema: "painel_api",
      direcao: "entrada",
      metodo: "POST",
      rota: rotaPainel,
      statusHttp: 500,
      duracaoMs: Math.round(performance.now() - inicio),
      classeErro: erro instanceof Error ? erro.name : "desconhecido",
      idRequisicao,
    });
    throw erro;
  }
  registrarRequisicaoPainel({
    sistema: "painel_api",
    direcao: "entrada",
    metodo: "POST",
    rota: rotaPainel,
    statusHttp: resposta.status,
    duracaoMs: Math.round(performance.now() - inicio),
    classeErro: resposta.status >= 400 ? (andamento.resultado ?? "erro") : null,
    idRequisicao,
  });
  return resposta;
}

async function responderPergunta(
  request: Request,
  inicio: number,
  idRequisicao: string,
  andamento: { resultado: ResultadoLog | null },
): Promise<Response> {
  const campos: CamposBase = { id_requisicao: idRequisicao, rota: "api/assistente", user_id: null, tenant_id: null };
  const anotar = (resultado: ResultadoLog, extra: Partial<CamposLog> = {}, nivel: "info" | "warn" | "error" = "info") => {
    andamento.resultado = resultado;
    registrar(nivel, "pergunta livre ao assistente", {
      ...campos,
      ...extra,
      resultado,
      duracao_ms: Math.round(performance.now() - inicio),
    });
  };

  // Página de outro endereço, inclusive o de outro cliente no mesmo domínio, não pergunta com o cookie daqui.
  if (requisicaoDeOutraOrigem(request)) {
    anotar("negado", { motivo: "outra_origem" });
    return responderErro(403, mensagens.paginas.origemRecusada, idRequisicao);
  }

  // getUser valida o token no Auth; getClaims dá o perfil e o tenant que o hook gravou no JWT validado.
  const supabase = await criarClienteServidor();
  const { data: dadosUsuario } = await supabase.auth.getUser();
  const usuario = dadosUsuario.user;
  if (!usuario) {
    anotar("negado", { motivo: "sem_usuario" });
    return responderErro(401, mensagens.assistente.semUsuario, idRequisicao);
  }
  campos.user_id = usuario.id;

  // O proxy não barra /api; sem esta conferência o diretor em aal1 perguntaria ao assistente só com a senha.
  const nivel = await lerNivelSessao(supabase);
  if (decidirDestino({ ...nivel, caminho: "/assistente" }) !== "liberado") {
    anotar("negado", { motivo: "sem_segundo_fator" });
    return responderErro(403, mensagens.assistente.semSegundoFator, idRequisicao);
  }

  const { data: dadosToken } = await supabase.auth.getClaims();
  const appMetadata = dadosToken?.claims?.app_metadata as { tenant_id?: string } | undefined;
  campos.tenant_id = appMetadata?.tenant_id ?? null;
  // Perfil cru de app.perfil_atual, nunca o claim nem o nome de exibição: é ele que escolhe o catálogo do
  // prompt e do validador, e o claim de quem foi rebaixado vale até o token vencer. Sem perfil lido, o
  // catálogo fica sem as views restritas.
  const { data: perfilBanco } = await supabase.schema("app").rpc("perfil_atual");
  const perfil = typeof perfilBanco === "string" ? perfilBanco : null;
  const diretor = perfil === "diretor";

  // Sem tenant a reserva da pergunta não grava, e pergunta sem registro não conta no limite:
  // cada tentativa gastaria chamadas ao modelo sem teto. O banco é consultado só quando o claim falta.
  if (!campos.tenant_id) {
    const { data: tenantBanco } = await supabase.schema("app").rpc("tenant_atual");
    campos.tenant_id = typeof tenantBanco === "string" ? tenantBanco : null;
  }
  if (!campos.tenant_id) {
    anotar("negado", { motivo: "sem_tenant" });
    return responderErro(403, mensagens.assistente.semAcesso, idRequisicao);
  }

  const pergunta = await lerPergunta(request);
  if (!pergunta) {
    anotar("pergunta_invalida");
    return responderErro(400, mensagens.assistente.perguntaInvalida, idRequisicao);
  }

  // Sem a chave de assinatura nada executa nem grava, e sem chave do modelo nada é gerado: conferir
  // antes da reserva evita abrir registro que ninguém vai fechar.
  const chave = lerChaveAssinatura();
  if (!chave) {
    anotar("indisponivel", { motivo: "sem_chave_assinatura" }, "error");
    return responderErro(503, mensagens.assistente.indisponivel, idRequisicao);
  }
  const cliente = criarClienteModelo();
  if (!cliente) {
    anotar("indisponivel", { motivo: "sem_chave_modelo" }, "error");
    return responderErro(503, mensagens.assistente.indisponivel, idRequisicao);
  }

  const sonda = await supabase.schema("app").rpc("assinatura_consulta_valida", {
    p_sql: textoSondaChave,
    p_assinatura: assinarTexto(chave, textoSondaChave),
  });
  if (sonda.error) {
    anotar("indisponivel", { motivo: "sonda_chave", codigo_erro: sonda.error.code }, "error");
    return responderErro(503, mensagens.assistente.indisponivel, idRequisicao);
  }
  if (sonda.data !== true) {
    anotar("indisponivel", { motivo: "chave_assinatura_diferente" }, "error");
    return responderErro(503, mensagens.assistente.indisponivel, idRequisicao);
  }

  // A reserva conta a pergunta antes de o modelo ser chamado; o banco fecha a corrida entre perguntas simultâneas.
  let idPergunta: number;
  try {
    const reserva = await reservarPergunta(idRequisicao, pergunta);
    if (!reserva.ok) {
      anotar(reserva.motivo);
      return responderErro(429, mensagens.assistente[reserva.motivo], idRequisicao);
    }
    idPergunta = reserva.idPergunta;
  } catch {
    anotar("indisponivel", { motivo: "reserva" }, "error");
    return responderErro(503, mensagens.assistente.indisponivel, idRequisicao);
  }

  const medido = { uso: usoZerado };
  const decorrido = () => performance.now() - inicio;
  try {
    const { geracao, valido } = await gerarSqlValido(
      cliente,
      pergunta,
      perfil,
      medido,
      () => decorrido() <= inicioMaximoSegundaGeracaoMs,
    );
    if (!geracao.ok && geracao.parada) {
      // refusal ou max_tokens: o modelo não terminou, e dizer "fora do catálogo" esconderia a causa.
      anotar("indisponivel", { motivo: `parada_${geracao.parada}` }, "error");
      await concluirPergunta(
        supabase,
        { idPergunta, sqlGerado: "", resultado: "erro", linhas: null, duracaoMs: null, uso: medido.uso },
        campos,
      );
      return responderErro(503, mensagens.assistente.indisponivel, idRequisicao);
    }
    if (!geracao.ok) {
      await executarConsultaValidada("", idRequisicao, idPergunta, perfil, medido.uso);
      anotar("fora_do_catalogo");
      return responderErro(422, mensagens.assistente.foraDoCatalogo, idRequisicao);
    }

    let texto: string = mensagens.assistente.respostaSoTabela;
    // A redação roda antes da conclusão do registro para ele levar o custo das duas chamadas. Sem prazo para
    // ela, a resposta sai só com a tabela; falha que pode ter gasto devolve nulo e a conclusão vai no teto.
    const complementar = async (linhas: LinhaConsulta[]): Promise<UsoModelo | null> => {
      const restante = prazoRespostaMs - decorrido();
      if (restante < prazoMinimoRedacaoMs) return usoZerado;
      try {
        const redigida = await redigirResposta(cliente, pergunta, linhas, geracao.formatos, {
          timeout: Math.min(prazoChamadaModeloMs, Math.floor(restante)),
        });
        texto = redigida.texto;
        return redigida.uso;
      } catch (erro) {
        anotar("erro_redacao", camposErroModelo(erro), "warn");
        return falhaSemCusto(erro) ? usoZerado : null;
      }
    };

    const execucao = await executarConsultaValidada(
      geracao.sql,
      idRequisicao,
      idPergunta,
      perfil,
      medido.uso,
      valido ? complementar : undefined,
    );
    if (!execucao.ok) {
      if (execucao.falha === "recusada") {
        anotar("recusada");
        return responderErro(422, mensagens.assistente.consultaInsegura, idRequisicao);
      }
      if (execucao.falha === "resultado_grande") {
        anotar("erro", { motivo: "resultado_grande" }, "warn");
        return responderErro(422, mensagens.assistente.resultadoGrande, idRequisicao);
      }
      if (execucao.falha === "sem_usuario") {
        anotar("negado", { motivo: "sem_usuario" });
        return responderErro(401, mensagens.assistente.semUsuario, idRequisicao);
      }
      if (execucao.falha === "configuracao") {
        anotar("indisponivel", { motivo: "configuracao" }, "error");
        return responderErro(503, mensagens.assistente.indisponivel, idRequisicao);
      }
      anotar("erro", { motivo: "execucao" }, "error");
      return responderErro(502, mensagens.assistente.execucao, idRequisicao);
    }

    const validacao = validarSql(geracao.sql, perfil);
    const semLinhas = execucao.linhas.length === 0;
    // Sem prazo para a redação o texto fixo apontaria para uma tabela vazia.
    if (semLinhas) texto = mensagens.assistente.semDados;
    // Texto fixo, fora do alcance do modelo: a conta da consulta usa número que não saiu de nenhuma view.
    const avisoNumero = !semLinhas && validacao.ok && validacao.numeroDigitado;
    anotar("ok", { linhas: execucao.totalLinhas, ...(avisoNumero ? { motivo: "numero_digitado" } : {}) });
    return Response.json(
      {
        ok: true,
        idRequisicao,
        pergunta,
        texto: avisoNumero ? `${texto} ${mensagens.assistente.numeroDigitado}` : texto,
        // O chat flutuante não tem a tabela da tela completa: com este sinal ele mostra as primeiras linhas.
        soTabela: texto === mensagens.assistente.respostaSoTabela,
        tabela: montarTabela(execucao.linhas, geracao.formatos),
        consultadoEm: hojeEmBrasilia(),
        // SQL só para o diretor; os demais perfis nunca recebem o texto da consulta.
        sql: diretor && validacao.ok ? validacao.sql : undefined,
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (erro) {
    anotar("erro", { motivo: "excecao", ...camposErroModelo(erro) }, "error");
    // A reserva não fica aberta: fecha como erro, sem SQL, com o uso medido até aqui. Recusa 4xx da API não
    // gastou nada e fecha só com o medido, que pode ser zero; tempo esgotado, rede e 5xx ficam no teto.
    await concluirPergunta(
      supabase,
      {
        idPergunta,
        sqlGerado: "",
        resultado: "erro",
        linhas: null,
        duracaoMs: null,
        uso: medido.uso,
        custoNoTeto: !falhaSemCusto(erro),
      },
      campos,
    );
    return responderErro(503, mensagens.assistente.indisponivel, idRequisicao);
  }
}
