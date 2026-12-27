"use client";

import { useState } from "react";
import { salvarAssistente } from "@/app/(painel)/assistente/configuracao/acoes";
import { AvatarAssistente } from "@/componentes/AvatarAssistente";
import { nomeMaximoAssistente, type EstadoConfiguracaoAssistente } from "@/lib/assistente-configuracao";
import { useEnvioSemPerda } from "@/lib/envio-sem-perda";
import { limiteBytesAvatar } from "@/lib/imagem-avatar";
import { mensagens } from "@/lib/mensagens";

const estadoInicial: EstadoConfiguracaoAssistente = { erro: null, aviso: null };

const classeCampo =
  "min-h-11 rounded-lg border border-borda bg-superficie px-3.5 text-[15px] text-texto focus-visible:border-destaque-forte";

// Depois de salvar, o arquivo escolhido e a caixa de remover saem, para um segundo clique não repetir o envio.
function limparImagem(formulario: HTMLFormElement) {
  const arquivo = formulario.elements.namedItem("imagem");
  if (arquivo instanceof HTMLInputElement) arquivo.value = "";
  const remover = formulario.elements.namedItem("remover");
  if (remover instanceof HTMLInputElement) remover.checked = false;
}

// O servidor confere tamanho e formato de novo; o aviso aqui só evita mandar 1 MB para ouvir não.
export function FormularioAssistente({ nome, avatarUrl }: { nome: string; avatarUrl: string | null }) {
  const { estado, acao, aoEnviar, enviando } = useEnvioSemPerda(salvarAssistente, estadoInicial, limparImagem);
  const [arquivoGrande, setArquivoGrande] = useState(false);
  const erro = arquivoGrande ? mensagens.assistenteConfiguracao.imagemInvalida : estado.erro;

  return (
    <form action={acao} onSubmit={aoEnviar} className="flex max-w-xl flex-col gap-5">
      <div className="flex items-center gap-4">
        <AvatarAssistente url={avatarUrl} className="size-16 text-suave" />
        <p className="text-sm text-suave">
          {avatarUrl ? "Imagem atual do assistente." : "Sem imagem do cliente: o assistente usa a imagem padrão."}
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="assistente-nome" className="text-sm font-medium">
          Nome
        </label>
        <input
          id="assistente-nome"
          name="nome"
          type="text"
          required
          maxLength={nomeMaximoAssistente}
          defaultValue={nome}
          autoComplete="off"
          className={classeCampo}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="assistente-imagem" className="text-sm font-medium">
          Imagem nova (opcional)
        </label>
        <input
          id="assistente-imagem"
          name="imagem"
          type="file"
          accept="image/png,image/webp,image/jpeg"
          aria-describedby="assistente-imagem-dica"
          onChange={(evento) => setArquivoGrande((evento.target.files?.[0]?.size ?? 0) > limiteBytesAvatar)}
          className="min-h-11 max-w-full text-sm file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-lg file:border file:border-solid file:border-borda file:bg-superficie file:px-4 file:text-sm file:font-semibold file:text-texto hover:file:border-texto"
        />
        <p id="assistente-imagem-dica" className="text-sm text-suave">
          PNG, WebP ou JPEG de até 256 KB, de preferência quadrado. A imagem aparece redonda.
        </p>
      </div>

      {avatarUrl && (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="remover" value="1" className="size-4" />
          Remover a imagem atual e voltar à imagem padrão
        </label>
      )}

      {erro && (
        <p role="alert" className="rounded-lg border border-alerta px-3.5 py-2.5 text-sm text-alerta">
          {erro}
        </p>
      )}
      {!erro && estado.aviso && (
        <p role="status" className="rounded-lg border border-entrada px-3.5 py-2.5 text-sm text-entrada">
          {estado.aviso}
        </p>
      )}

      <button
        type="submit"
        disabled={enviando || arquivoGrande}
        className="min-h-12 w-full cursor-pointer rounded-lg bg-menu px-6 text-base font-semibold text-menu-texto transition-colors enabled:hover:bg-menu-ativo disabled:cursor-not-allowed disabled:bg-trilho disabled:text-suave motion-reduce:transition-none sm:w-fit"
      >
        {enviando ? "Salvando..." : "Salvar"}
      </button>
    </form>
  );
}
