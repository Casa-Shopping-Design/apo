"use client";

import { useEffect, useRef, useState } from "react";
import { IconeAssistente } from "@/componentes/IconeAssistente";
import imagemPadrao from "@/imagens/assistente-padrao.webp";

// A imagem é decorativa: o nome do assistente sempre aparece em texto ao lado. Sem imagem do cliente, ou se a URL
// assinada vencer, entra a imagem padrão; se nem ela carregar, o ícone em SVG, nunca o quadro quebrado do navegador.
export function AvatarAssistente({ url, className = "" }: { url: string | null; className?: string }) {
  const [urlComFalha, setUrlComFalha] = useState<string | null>(null);
  const src = url && urlComFalha !== url ? url : imagemPadrao.src;
  const imagem = useRef<HTMLImageElement>(null);

  // Imagem que falha antes de a página ganhar vida não dispara onError; a conferência depois de montar pega esse caso.
  useEffect(() => {
    const elemento = imagem.current;
    if (elemento?.complete && elemento.naturalWidth === 0) setUrlComFalha(src);
  }, [src]);

  if (urlComFalha === imagemPadrao.src) return <IconeAssistente className={className} />;

  return (
    // A URL assinada muda a cada leitura e é de outra origem; o otimizador do Next guardaria cópias sem ganho.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={imagem}
      src={src}
      alt=""
      onError={() => setUrlComFalha(src)}
      className={`shrink-0 rounded-full object-cover ${className}`}
    />
  );
}
