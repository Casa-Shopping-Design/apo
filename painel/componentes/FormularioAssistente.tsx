"use client";

import { useActionState, useState } from "react";
import { salvarAssistente } from "@/app/(painel)/assistente/configuracao/acoes";
import { AvatarAssistente } from "@/componentes/AvatarAssistente";
import { nomeMaximoAssistente, type EstadoConfiguracaoAssistente } from "@/lib/assistente-configuracao";
import { limiteBytesAvatar } from "@/lib/imagem-avatar";
import { mensagens } from "@/lib/mensagens";

const estadoInicial: EstadoConfiguracaoAssistente = { erro: null, aviso: null };

const classeCampo =
  "min-h-11 rounded-lg border border-borda bg-superficie px-3.5 text-[15px] text-texto focus-visible:border-destaque-forte";

// O servidor confere tamanho e formato de novo; o aviso aqui só evita mandar 1 MB para ouvir não.
export function FormularioAssistente({ nome, avatarUrl }: { nome: string; avatarUrl: string | null }) {
  const [estado, acao, enviando] = useActionState(salvarAssistente, estadoInicial);
  const [arquivoGrande, setArquivoGrande] = useState(false);
  const erro = arquivoGrande ? mensagens.assistenteConfiguracao.imagemInvalida : estado.erro;

  return (
    <form action={acao} className="flex max-w-xl flex-col gap-5">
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
          className="text-sm"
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
        className="min-h-11 cursor-pointer self-start rounded-lg bg-menu px-5 text-sm font-semibold text-menu-texto hover:bg-menu-ativo disabled:cursor-not-allowed disabled:bg-trilho disabled:text-suave"
      >
        {enviando ? "Salvando..." : "Salvar"}
      </button>
    </form>
  );
}
