"use client";

import { useEffect } from "react";

// A página chega em partes: quando o navegador procura a âncora da URL, o bloco de destino pode ainda não
// existir, e a pessoa fica no topo sem ver a resposta. Montado junto com o bloco, este componente rola até ele.
// chave muda a cada resposta, para a rolagem se repetir na pergunta seguinte.
export function TrazerParaVista({ idAlvo, chave }: { idAlvo: string; chave: string }) {
  useEffect(() => {
    document.getElementById(idAlvo)?.scrollIntoView({ block: "start" });
  }, [idAlvo, chave]);
  return null;
}
