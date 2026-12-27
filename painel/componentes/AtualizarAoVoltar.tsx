"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// Depois de 5 minutos em segundo plano a carga pode ter terminado ou a sessão pode ter vencido.
const tempoForaParaAtualizarMs = 5 * 60 * 1000;

// Quem volta de outra aba ou de outro aplicativo recebe os dados de agora sem recarregar a página. O
// refresh refaz só a parte do servidor: o que a pessoa digitou num formulário continua no lugar.
export function AtualizarAoVoltar() {
  const router = useRouter();
  useEffect(() => {
    let saiuEm: number | null = null;
    function aoMudarVisibilidade() {
      if (document.visibilityState === "hidden") {
        saiuEm = Date.now();
        return;
      }
      if (saiuEm !== null && Date.now() - saiuEm >= tempoForaParaAtualizarMs) router.refresh();
      saiuEm = null;
    }
    document.addEventListener("visibilitychange", aoMudarVisibilidade);
    return () => document.removeEventListener("visibilitychange", aoMudarVisibilidade);
  }, [router]);
  return null;
}
