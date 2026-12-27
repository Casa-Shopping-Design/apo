"use client";

import { unstable_rethrow } from "next/navigation";
import { startTransition, useActionState, useRef, type FormEvent } from "react";
import { mensagens } from "@/lib/mensagens";

type EstadoComErro = { erro: string | null };
type AcaoServidor<Estado> = (anterior: Estado, formulario: FormData) => Promise<Estado>;

// O fetch do navegador rejeita com TypeError quando a requisição nem sai ou cai no caminho.
export function mensagemFalhaEnvio(falha: unknown, conectado: boolean): string {
  if (!conectado || falha instanceof TypeError) return mensagens.envio.semConexao;
  return mensagens.envio.indisponivel;
}

// Com <form action> o React 19 zera os campos sem controle quando a ação termina, mesmo com erro. aoEnviar
// manda o mesmo FormData por conta própria, e o que a pessoa digitou fica no DOM. acao continua no atributo
// action para o envio feito antes da hidratação e para os formulários que querem o campo zerado (código de
// seis dígitos, botões de tabela). Senha nunca volta do servidor: o valor só deixa de ser apagado.
// Falha de rede ou do servidor vira mensagem no próprio formulário, que continua montado.
export function useEnvioSemPerda<Estado extends EstadoComErro>(
  acaoServidor: AcaoServidor<Estado>,
  estadoInicial: Estado,
  depoisDoSucesso?: (formulario: HTMLFormElement) => void,
) {
  const formularioEnviado = useRef<HTMLFormElement | null>(null);
  // O botão só desabilita no próximo desenho; a referência barra o segundo toque dado antes disso.
  const emEnvio = useRef(false);

  async function enviar(anterior: Estado, formulario: FormData): Promise<Estado> {
    try {
      const proximo = await acaoServidor(anterior, formulario);
      if (proximo.erro === null && formularioEnviado.current) depoisDoSucesso?.(formularioEnviado.current);
      return proximo;
    } catch (falha) {
      // redirect() e notFound() da ação chegam aqui como erro e precisam seguir para o Next.
      unstable_rethrow(falha);
      return { ...anterior, erro: mensagemFalhaEnvio(falha, navigator.onLine) };
    } finally {
      emEnvio.current = false;
      formularioEnviado.current = null;
    }
  }

  // O tipo do React embrulha o estado em Awaited, que o TypeScript não resolve para um genérico; os estados
  // daqui são objetos simples, então os dois tipos são o mesmo.
  const [estado, acao, enviando] = useActionState<Estado, FormData>(
    (anterior, formulario) => enviar(anterior as Estado, formulario),
    estadoInicial as Awaited<Estado>,
  );

  function aoEnviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (emEnvio.current) return;
    emEnvio.current = true;
    const formulario = evento.currentTarget;
    formularioEnviado.current = formulario;
    const botao = (evento.nativeEvent as SubmitEvent).submitter;
    const dados = new FormData(formulario, botao);
    startTransition(() => acao(dados));
  }

  return { estado: estado as Estado, acao, aoEnviar, enviando };
}
