"use client";

import { useEffect, useSyncExternalStore } from "react";

function assinarConexao(avisar: () => void) {
  window.addEventListener("online", avisar);
  window.addEventListener("offline", avisar);
  return () => {
    window.removeEventListener("online", avisar);
    window.removeEventListener("offline", avisar);
  };
}

// Link que troca de tela. Âncora da própria página e link que abre outra aba ou baixa arquivo ficam de fora.
function trocaDeTela(alvo: EventTarget | null): boolean {
  const link = alvo instanceof Element ? alvo.closest("a[href]") : null;
  if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.hasAttribute("download")) return false;
  const destino = new URL(link.href, window.location.href);
  const mesmaTela = destino.origin === window.location.origin && destino.pathname === window.location.pathname && destino.search === window.location.search;
  return !mesmaTela;
}

// Sem rede o painel continua mostrando a última tela carregada, e o aviso evita que o número pareça de agora.
// Trocar de tela ou enviar formulário nesse estado levaria à página de erro do navegador e apagaria os números
// que o aviso promete manter; por isso o toque fica sem efeito até a conexão voltar.
export function AvisoSemConexao() {
  const conectado = useSyncExternalStore(
    assinarConexao,
    () => navigator.onLine,
    () => true,
  );

  useEffect(() => {
    if (conectado) return;
    function segurarClique(evento: MouseEvent) {
      if (trocaDeTela(evento.target)) evento.preventDefault();
    }
    function segurarEnvio(evento: SubmitEvent) {
      evento.preventDefault();
    }
    document.addEventListener("click", segurarClique, true);
    document.addEventListener("submit", segurarEnvio, true);
    return () => {
      document.removeEventListener("click", segurarClique, true);
      document.removeEventListener("submit", segurarEnvio, true);
    };
  }, [conectado]);

  if (conectado) return null;
  return (
    <p
      role="status"
      className="sticky top-[3.75rem] z-20 border-b border-atencao/30 bg-atencao-claro px-4 py-2 text-sm text-atencao md:top-0 md:px-12 print:hidden"
    >
      Sem conexão com a internet. A tela mostra os números da última vez que carregou, e os links e botões ficam
      parados até a conexão voltar.
    </p>
  );
}
