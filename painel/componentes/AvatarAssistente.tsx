"use client";

import { useState } from "react";
import { IconeAssistente } from "@/componentes/IconeAssistente";

// A imagem é decorativa: o nome do assistente sempre aparece em texto ao lado. A URL assinada vence em 10 minutos,
// e imagem que não carrega volta ao ícone padrão em vez de mostrar o quadro quebrado do navegador.
export function AvatarAssistente({ url, className = "" }: { url: string | null; className?: string }) {
  const [urlComFalha, setUrlComFalha] = useState<string | null>(null);

  if (!url || urlComFalha === url) return <IconeAssistente className={className} />;

  return (
    // A URL assinada muda a cada leitura e é de outra origem; o otimizador do Next guardaria cópias sem ganho.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt=""
      onError={() => setUrlComFalha(url)}
      className={`shrink-0 rounded-full object-cover ${className}`}
    />
  );
}
