import "server-only";
import { cache } from "react";
import { configuracaoPadraoAssistente, lerNomeGravado, type ConfiguracaoAssistente } from "@/lib/assistente-configuracao";
import { registrar } from "@/lib/log";
import { criarClienteServidor } from "@/lib/supabase/servidor";

export const bucketAssistente = "assistente";
const validadeUrlSegundos = 600;

// Lê com o JWT de quem pede: o RLS entrega só a linha do tenant ativo e a política do bucket só assina imagem da
// pasta dele. Falha cai no padrão, porque o assistente continua útil sem nome nem foto; o log leva só o código.
// Uma busca pela chave primária e, com imagem, uma assinatura.
export const lerConfiguracaoAssistente = cache(async (): Promise<ConfiguracaoAssistente> => {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase
    .schema("app")
    .from("assistente_configuracao")
    .select("nome, avatar_caminho")
    .maybeSingle<{ nome: string; avatar_caminho: string | null }>();
  if (error) {
    registrar("warn", "configuração do assistente não lida", {
      id_requisicao: null,
      rota: "assistente/configuracao/leitura",
      resultado: "erro",
      codigo_erro: error.code ?? undefined,
    });
    return configuracaoPadraoAssistente;
  }
  if (!data) return configuracaoPadraoAssistente;

  const nome = lerNomeGravado(data.nome);
  if (!data.avatar_caminho) return { nome, avatarUrl: null };

  const { data: assinada, error: erroAssinatura } = await supabase.storage
    .from(bucketAssistente)
    .createSignedUrl(data.avatar_caminho, validadeUrlSegundos);
  if (erroAssinatura || !assinada?.signedUrl) {
    registrar("warn", "imagem do assistente sem URL assinada", {
      id_requisicao: null,
      rota: "assistente/configuracao/leitura",
      resultado: "erro",
      tipo_erro: erroAssinatura?.name,
    });
    return { nome, avatarUrl: null };
  }
  return { nome, avatarUrl: assinada.signedUrl };
});
