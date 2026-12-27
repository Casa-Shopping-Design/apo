"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { IconeMenu } from "@/componentes/IconeMenu";
import { MarcaApo } from "@/componentes/MarcaApo";
import { SeletorCliente } from "@/componentes/SeletorCliente";
import { mostrarSeletorCliente, type ClienteUsuario } from "@/lib/cliente-ativo";
import { gruposMenu, itemAtivo } from "@/lib/menu";

// O contorno de foco fica para dentro, senão a borda do menu corta o contorno do item. O ! vence a regra global.
const classeFoco = "focus-visible:outline-offset-[-3px]!";

const classeRodape = `flex min-h-11 items-center rounded-md px-3 text-sm text-suave hover:bg-trilho hover:text-texto md:min-h-9 md:pointer-coarse:min-h-11 ${classeFoco}`;

// perfil é o nome mostrado; codigoPerfil é o valor cru que decide os grupos. clientes traz os vínculos vivos:
// com mais de um, o nome da construtora vira seletor.
// No celular os itens ficam atrás do botão Menu, para a tela começar pelo conteúdo, e a barra acompanha a
// rolagem: numa tela longa a pessoa troca de tela sem voltar ao topo. A partir de md o menu fica sempre
// aberto na lateral. O item ativo leva fundo, negrito e ícone turquesa, para não depender só da cor.
export function MenuLateral({
  perfil,
  codigoPerfil,
  construtora,
  clientes = [],
}: {
  perfil: string;
  codigoPerfil: string | null;
  construtora: string;
  clientes?: ClienteUsuario[];
}) {
  const caminho = usePathname();
  const [aberto, setAberto] = useState(false);
  const comSeletor = mostrarSeletorCliente(clientes);

  useEffect(() => {
    if (!aberto) return;
    function fecharComEsc(evento: KeyboardEvent) {
      if (evento.key === "Escape") setAberto(false);
    }
    document.addEventListener("keydown", fecharComEsc);
    return () => document.removeEventListener("keydown", fecharComEsc);
  }, [aberto]);

  return (
    <nav
      aria-label="Menu principal"
      className={`sticky top-0 z-30 border-b border-borda bg-superficie px-4 py-2 text-texto print:hidden md:flex md:h-dvh md:w-[240px] md:shrink-0 md:flex-col md:overflow-y-auto md:border-r md:border-b-0 md:px-3 md:py-4 ${
        aberto ? "max-md:max-h-dvh max-md:overflow-y-auto max-md:overscroll-contain" : ""
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <MarcaApo className="text-[17px] md:px-3 md:pb-5" />
        <button
          type="button"
          aria-expanded={aberto}
          aria-controls="menu-itens"
          onClick={() => setAberto((estado) => !estado)}
          className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 font-semibold hover:bg-trilho md:hidden ${classeFoco}`}
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M3 5h14M3 10h14M3 15h14" strokeLinecap="round" />
          </svg>
          Menu
        </button>
      </div>
      <div id="menu-itens" className={`${aberto ? "flex" : "hidden"} flex-col pt-3 md:flex md:flex-1 md:pt-0`}>
        <div className="flex flex-col gap-4">
          {gruposMenu(codigoPerfil).map((grupo) => {
            const idTitulo = `menu-grupo-${grupo.chave}`;
            return (
              <div key={grupo.chave}>
                <p id={idTitulo} className="px-3 pb-1 text-xs font-medium text-suave">
                  {grupo.titulo}
                </p>
                <ul aria-labelledby={idTitulo} className="flex flex-col gap-0.5">
                  {grupo.itens.map((item) => {
                    const ativo = itemAtivo(caminho, item.destino);
                    return (
                      <li key={item.destino}>
                        <Link
                          href={item.destino}
                          aria-current={ativo ? "page" : undefined}
                          onClick={() => setAberto(false)}
                          className={`group flex min-h-11 items-center gap-3 rounded-md px-3 text-[15px] md:min-h-9 md:pointer-coarse:min-h-11 ${classeFoco} ${
                            ativo
                              ? "bg-trilho font-semibold text-texto [&_svg]:text-destaque-forte"
                              : "text-suave hover:bg-trilho hover:text-texto"
                          }`}
                        >
                          <IconeMenu nome={item.icone} />
                          {item.rotulo}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
        <div className="hidden flex-1 md:block" />
        {/* Com o seletor, o perfil vai na linha do rótulo Cliente, e Trocar senha e Sair dividem uma linha:
            assim o menu do diretor com dois clientes cabe numa tela de notebook sem rolagem. */}
        <div className="mt-4 border-t border-borda pt-3">
          {comSeletor ? (
            <SeletorCliente clientes={clientes} classeFoco={classeFoco} perfil={perfil} />
          ) : (
            <p className="px-3 pt-1 pb-2 text-[13px] leading-normal text-suave">
              {perfil}
              {construtora && (
                <>
                  <br />
                  {construtora}
                </>
              )}
            </p>
          )}
          <div className="flex flex-wrap">
            <Link href="/seguranca/senha" className={classeRodape}>
              Trocar senha
            </Link>
            <form action="/sair" method="post">
              <button type="submit" className={`cursor-pointer ${classeRodape}`}>
                Sair
              </button>
            </form>
          </div>
        </div>
      </div>
    </nav>
  );
}
