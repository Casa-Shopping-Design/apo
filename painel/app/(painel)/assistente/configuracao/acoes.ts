"use server";

import { refresh } from "next/cache";
import {
  lerNomeAssistente,
  mensagemRecusaAssistente,
  resultadoRecusaAssistente,
  sessaoConfiguraAssistente,
  type EstadoConfiguracaoAssistente,
} from "@/lib/assistente-configuracao";
import { lerAcessoCarga } from "@/lib/consultas/carga-pedido";
import { bucketAssistente } from "@/lib/consultas/assistente-configuracao";
import { caminhoAvatar, imagemInteira, validarImagemAvatar, type FormatoAvatar } from "@/lib/imagem-avatar";
import { registrar, type CamposLog } from "@/lib/log";
import { mensagens } from "@/lib/mensagens";
import { comRegistroAcao, lerContextoRequisicao, rotaAcao } from "@/lib/registro-requisicao";
import { criarClienteServidor } from "@/lib/supabase/servidor";

type CamposBase = Pick<CamposLog, "id_requisicao" | "rota" | "user_id" | "tenant_id">;
type ImagemRecebida = { arquivo: File; formato: FormatoAvatar };

const pagina = "/assistente/configuracao";
// Bastam os 12 primeiros bytes: a assinatura mais longa, a do WebP, termina no 12º.
const bytesAssinatura = 12;

function recusa(erro: string): EstadoConfiguracaoAssistente {
  return { erro, aviso: null };
}

export async function salvarAssistente(
  _estado: EstadoConfiguracaoAssistente,
  formulario: FormData,
): Promise<EstadoConfiguracaoAssistente> {
  return comRegistroAcao(rotaAcao(pagina, "salvarAssistente"), () => executarGravacao(formulario));
}

// Arquivo ausente ou vazio quer dizer "manter a imagem". O formato sai dos bytes, nunca do tipo nem da extensão
// que o navegador manda.
async function lerImagem(valor: FormDataEntryValue | null): Promise<ImagemRecebida | "sem_imagem" | "invalida"> {
  if (!(valor instanceof File) || valor.size === 0) return "sem_imagem";
  const inicio = new Uint8Array(await valor.slice(0, bytesAssinatura).arrayBuffer());
  const resultado = validarImagemAvatar(valor.size, inicio);
  if (!resultado.valida) return "invalida";
  // Só depois do tamanho conferido: o arquivo inteiro cabe em 256 KB.
  const inteira = imagemInteira(new Uint8Array(await valor.arrayBuffer()), resultado.formato);
  return inteira ? { arquivo: valor, formato: resultado.formato } : "invalida";
}

// A Server Action é rota própria: confere usuário, perfil e segundo fator aqui, e a função da 0081 e as
// políticas do bucket conferem de novo no banco. Ordem: envia o arquivo, grava o caminho e só então apaga o
// antigo; se a gravação falha, o arquivo recém-enviado sai, para não sobrar objeto sem linha.
async function executarGravacao(formulario: FormData): Promise<EstadoConfiguracaoAssistente> {
  const contexto = await lerContextoRequisicao();
  const campos: CamposBase = { id_requisicao: contexto.idRequisicao, rota: "assistente/configuracao", user_id: null, tenant_id: null };
  const supabase = await criarClienteServidor();
  const { data } = await supabase.auth.getUser();
  if (!data.user) {
    registrar("warn", "configuração do assistente sem usuário", { ...campos, resultado: "negado", motivo: "sem_usuario" });
    return recusa(mensagens.assistenteConfiguracao.semPermissao);
  }
  campos.user_id = data.user.id;
  const acesso = await lerAcessoCarga();
  campos.tenant_id = acesso.tenantId;
  if (!sessaoConfiguraAssistente(acesso.perfil, acesso.aal) || !acesso.tenantId) {
    registrar("warn", "configuração do assistente fora do perfil ou sem segundo fator", {
      ...campos,
      resultado: "negado",
      motivo: acesso.aal === "aal2" ? "perfil" : "segundo_fator",
    });
    return recusa(mensagens.assistenteConfiguracao.semPermissao);
  }

  const nome = lerNomeAssistente(formulario.get("nome"));
  if (!nome) {
    registrar("warn", "configuração do assistente com nome inválido", { ...campos, resultado: "recusada", motivo: "nome" });
    return recusa(mensagens.assistenteConfiguracao.nomeInvalido);
  }
  const remover = formulario.get("remover") === "1";
  const imagem = await lerImagem(formulario.get("imagem"));
  if (imagem === "invalida") {
    registrar("warn", "imagem do assistente recusada", { ...campos, resultado: "recusada", motivo: "imagem" });
    return recusa(mensagens.assistenteConfiguracao.imagemInvalida);
  }
  if (imagem !== "sem_imagem" && remover) return recusa(mensagens.assistenteConfiguracao.imagemERemocao);

  const inicio = Date.now();
  let caminhoNovo: string | null = null;
  if (imagem !== "sem_imagem") {
    caminhoNovo = caminhoAvatar(acesso.tenantId, Date.now(), imagem.formato);
    const { error } = await supabase.storage
      .from(bucketAssistente)
      .upload(caminhoNovo, await imagem.arquivo.arrayBuffer(), { contentType: imagem.formato.tipo, upsert: false, cacheControl: "600" });
    if (error) {
      registrar("warn", "imagem do assistente não enviada", {
        ...campos,
        resultado: "erro",
        tipo_erro: error.name,
        duracao_ms: Date.now() - inicio,
      });
      return recusa(mensagens.assistenteConfiguracao.envioIndisponivel);
    }
  }

  const { data: anterior, error } = await supabase.schema("app").rpc("gravar_assistente_configuracao", {
    p_nome: nome,
    p_avatar_caminho: caminhoNovo,
    p_remover_avatar: remover,
  });
  if (error) {
    if (caminhoNovo) await apagarImagem(supabase, caminhoNovo, campos);
    registrar("warn", "configuração do assistente recusada", {
      ...campos,
      resultado: resultadoRecusaAssistente(error),
      codigo_erro: error.code ?? undefined,
      duracao_ms: Date.now() - inicio,
    });
    return recusa(mensagemRecusaAssistente(error));
  }

  if (typeof anterior === "string" && anterior) await apagarImagem(supabase, anterior, campos);
  registrar("info", "configuração do assistente gravada", { ...campos, resultado: "ok", duracao_ms: Date.now() - inicio });
  refresh();
  return { erro: null, aviso: mensagens.assistenteConfiguracao.salvo };
}

// Objeto que não sai fica órfão na pasta do próprio tenant, sem linha que aponte para ele; não desfaz a gravação.
async function apagarImagem(
  supabase: Awaited<ReturnType<typeof criarClienteServidor>>,
  caminho: string,
  campos: CamposBase,
): Promise<void> {
  const { error } = await supabase.storage.from(bucketAssistente).remove([caminho]);
  if (error) {
    registrar("warn", "imagem antiga do assistente não apagada", { ...campos, resultado: "erro", tipo_erro: error.name });
  }
}
