"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { idClienteValido } from "@/lib/cliente-ativo";
import { registrar, type CamposLog } from "@/lib/log";
import { mensagens } from "@/lib/mensagens";
import { comRegistroAcao, lerContextoRequisicao, rotaAcao } from "@/lib/registro-requisicao";
import { decidirDestino } from "@/lib/supabase/nivel-acesso";
import { lerNivelSessao } from "@/lib/supabase/sessao";
import { criarClienteServidor } from "@/lib/supabase/servidor";
import { mensagemRecusaConvite, resultadoRecusa, type EstadoUsuarios } from "@/lib/usuarios-cliente";

export async function responderConvite(_estado: EstadoUsuarios, formulario: FormData): Promise<EstadoUsuarios> {
  return comRegistroAcao(rotaAcao("/", "responderConvite"), () => executarResposta(formulario));
}

// app.responder_convite confere que o convite é do e-mail confirmado de quem chama; o id do formulário só diz
// qual dos convites. Depois do aceite a pessoa vai para a construtora nova, e quem passou a dever o segundo fator
// cai na tela do aplicativo pelo layout.
async function executarResposta(formulario: FormData): Promise<EstadoUsuarios> {
  const { idRequisicao, ip } = await lerContextoRequisicao();
  const campos: CamposLog = { id_requisicao: idRequisicao, rota: "convite/responder", resultado: "ok", user_id: null };
  const supabase = await criarClienteServidor();
  const { data } = await supabase.auth.getUser();
  if (!data.user) {
    registrar("warn", "resposta a convite sem usuário", { ...campos, resultado: "negado", motivo: "sem_usuario" });
    return { erro: mensagens.convites.indisponivel, aviso: null };
  }
  campos.user_id = data.user.id;

  // A mesma barreira do layout e da troca de cliente: Server Action não passa pelo layout, e sem ela quem deve o
  // segundo fator aceitaria o convite e trocaria de construtora só com a senha.
  const nivel = await lerNivelSessao(supabase);
  if (decidirDestino({ ...nivel, caminho: "/" }) !== "liberado") {
    registrar("warn", "resposta a convite sem segundo fator", { ...campos, resultado: "negado", motivo: "segundo_fator" });
    return { erro: mensagens.convites.semSegundoFator, aviso: null };
  }

  const cliente = formulario.get("cliente");
  const resposta = formulario.get("resposta");
  if (!idClienteValido(cliente) || (resposta !== "aceitar" && resposta !== "recusar")) {
    registrar("warn", "resposta a convite com campo inválido", { ...campos, resultado: "recusada", motivo: "formulario" });
    return { erro: mensagens.convites.indisponivel, aviso: null };
  }
  campos.tenant_id = cliente;
  const aceitar = resposta === "aceitar";

  const inicio = Date.now();
  const { error } = await supabase.schema("app").rpc("responder_convite", { p_tenant: cliente, p_aceitar: aceitar, p_ip: ip });
  if (error) {
    registrar("warn", "resposta a convite recusada", {
      ...campos,
      resultado: resultadoRecusa(error),
      codigo_erro: error.code ?? undefined,
      motivo: error.hint ?? undefined,
      duracao_ms: Date.now() - inicio,
    });
    return { erro: mensagemRecusaConvite(error), aviso: null };
  }
  if (!aceitar) {
    registrar("info", "convite recusado", { ...campos, resultado: "ok", duracao_ms: Date.now() - inicio });
    refresh();
    return { erro: null, aviso: mensagens.convites.recusado };
  }

  const escolha = await supabase.schema("app").rpc("escolher_tenant", { p_tenant: cliente });
  const renovacao = await supabase.auth.refreshSession();
  if (escolha.error || renovacao.error) {
    registrar("warn", "convite aceito sem trocar o cliente ativo", {
      ...campos,
      resultado: "ok",
      codigo_erro: escolha.error?.code ?? renovacao.error?.code ?? undefined,
      duracao_ms: Date.now() - inicio,
    });
  } else {
    registrar("info", "convite aceito", { ...campos, resultado: "ok", duracao_ms: Date.now() - inicio });
  }
  redirect("/");
}
