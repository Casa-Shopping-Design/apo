"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { abaAtiva, type AbaObra } from "@/lib/abas-obra";
import { ladosEscondidos, rolagemParaCentralizar } from "@/lib/rolagem-abas";

const semLadoEscondido = { esquerda: false, direita: false };

// No celular a faixa rola para o lado em vez de quebrar em várias linhas; em tela média que não comporta
// todas, quebra em vez de esconder abas atrás da rolagem. A aba ativa leva traço e negrito,
// para não depender só da cor. Como são mais abas do que cabem no celular, a ativa já chega no meio da
// faixa e a borda esmaece do lado em que ainda tem aba escondida.
export function ListaAbasObra({ abas }: { abas: AbaObra[] }) {
  const caminho = usePathname();
  const raiz = abas[0]?.destino ?? "";
  const faixa = useRef<HTMLElement>(null);
  const jaCentralizou = useRef(false);
  const [escondido, setEscondido] = useState(semLadoEscondido);

  const medir = useCallback(() => {
    const elemento = faixa.current;
    if (!elemento) return;
    const lados = ladosEscondidos({
      rolagem: elemento.scrollLeft,
      larguraVisivel: elemento.clientWidth,
      larguraTotal: elemento.scrollWidth,
    });
    setEscondido((atual) => (atual.esquerda === lados.esquerda && atual.direita === lados.direita ? atual : lados));
  }, []);

  // Mexe só na rolagem da faixa, nunca na da página. Na chegada vai direto; na troca de aba sem recarregar a
  // faixa desliza, a não ser que a pessoa tenha pedido menos movimento.
  useLayoutEffect(() => {
    const elemento = faixa.current;
    const ativa = elemento?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!elemento || !ativa) return;
    const semAnimacao = !jaCentralizou.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    jaCentralizou.current = true;
    elemento.scrollTo({
      left: rolagemParaCentralizar(
        { inicio: ativa.offsetLeft, largura: ativa.offsetWidth },
        { larguraVisivel: elemento.clientWidth, larguraTotal: elemento.scrollWidth },
      ),
      behavior: semAnimacao ? "instant" : "smooth",
    });
  }, [caminho]);

  useEffect(() => {
    const elemento = faixa.current;
    if (!elemento) return;
    const observador = new ResizeObserver(medir);
    observador.observe(elemento);
    return () => observador.disconnect();
  }, [medir]);

  // A rolagem leva o prefixo max-md de propósito: a classe overflow-x-auto pura recebe do globals.css o
  // esmaecimento das tabelas, que só cobre a direita e passaria por cima destas duas.
  const mascara = [
    escondido.esquerda ? "max-md:mask-l-from-[calc(100%-2.5rem)]" : "",
    escondido.direita ? "max-md:mask-r-from-[calc(100%-2.5rem)]" : "",
  ].join(" ");

  return (
    <div className="-mx-4 border-b border-borda md:mx-0 print:hidden">
      <nav
        ref={faixa}
        aria-label="Telas da obra"
        onScroll={medir}
        className={`relative -mb-px px-4 max-md:overflow-x-auto md:px-0 ${mascara}`}
      >
        <ul className="flex min-w-max md:min-w-0 md:flex-wrap">
          {abas.map((aba) => {
            const ativa = abaAtiva(caminho, aba.destino, raiz);
            return (
              <li key={aba.destino}>
                <Link
                  href={aba.destino}
                  aria-current={ativa ? "page" : undefined}
                  className={`flex min-h-11 items-center border-b-[3px] px-2.5 text-sm whitespace-nowrap focus-visible:-outline-offset-3 ${
                    ativa ? "border-destaque font-semibold text-texto" : "border-transparent text-suave hover:text-texto"
                  }`}
                >
                  {aba.rotulo}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
