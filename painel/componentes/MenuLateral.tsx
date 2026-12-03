"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { IconeMenu } from "@/componentes/IconeMenu";
import { MarcaApo } from "@/componentes/MarcaApo";
import { SeletorCliente } from "@/componentes/SeletorCliente";
import { mostrarSeletorCliente, type ClienteUsuario } from "@/lib/cliente-ativo";
import { gruposMenu, itemAtivo } from "@/lib/menu";

// O contorno de foco fica para dentro, senão a borda do menu corta o contorno do item, e claro, porque o
// contorno escuro do globals.css some no fundo do menu. O ! vence a regra global, que fica fora das camadas.
const classeFoco = "focus-visible:outline-menu-texto! focus-visible:outline-offset-[-3px]!";

const classeRodape = `flex min-h-11 w-full items-center px-4 text-menu-suave hover:text-menu-texto hover:underline hover:underline-offset-4 md:px-5 ${classeFoco}`;

// perfil é o nome mostrado; codigoPerfil é o valor cru que decide os grupos. clientes traz os vínculos vivos:
// com mais de um, o nome da construtora vira seletor.
// No celular os itens ficam atrás do botão Menu, para a tela começar pelo conteúdo; a partir de md o menu
// fica sempre aberto na lateral. O item ativo leva barra turquesa à esquerda, fundo e negrito, para não
// depender só da cor.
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

  return (
    <nav
      aria-label="Menu principal"
      className="bg-menu px-4 py-3 text-menu-texto print:hidden md:sticky md:top-0 md:flex md:h-screen md:w-[220px] md:shrink-0 md:flex-col md:overflow-y-auto md:px-0 md:py-6"
    >
      <div className="flex items-center justify-between gap-3">
        <MarcaApo className="text-[18px] md:px-5 md:pb-6" />
        <button
          type="button"
          aria-expanded={aberto}
          aria-controls="menu-itens"
          onClick={() => setAberto((estado) => !estado)}
          className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 font-semibold hover:bg-menu-ativo md:hidden ${classeFoco}`}
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M3 5h14M3 10h14M3 15h14" strokeLinecap="round" />
          </svg>
          Menu
        </button>
      </div>
      <div id="menu-itens" className={`${aberto ? "flex" : "hidden"} -mx-4 flex-col pt-3 md:mx-0 md:flex md:flex-1 md:pt-0`}>
        <div className="flex flex-col gap-5">
          {gruposMenu(codigoPerfil).map((grupo) => {
            const idTitulo = `menu-grupo-${grupo.chave}`;
            return (
              <div key={grupo.chave}>
                <p id={idTitulo} className="px-4 pb-1 text-[11px] font-semibold tracking-[0.08em] text-menu-suave uppercase md:px-5">
                  {grupo.titulo}
                </p>
                <ul aria-labelledby={idTitulo} className="flex flex-col">
                  {grupo.itens.map((item) => {
                    const ativo = itemAtivo(caminho, item.destino);
                    return (
                      <li key={item.destino}>
                        <Link
                          href={item.destino}
                          aria-current={ativo ? "page" : undefined}
                          onClick={() => setAberto(false)}
                          className={`flex min-h-11 items-center gap-3 px-4 md:px-5 ${classeFoco} ${
                            ativo
                              ? "bg-menu-ativo font-semibold text-menu-texto shadow-[inset_4px_0_0_var(--color-destaque)]"
                              : "text-menu-suave hover:bg-menu-ativo hover:text-menu-texto"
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
        <div className="mt-5 border-t border-menu-ativo pt-3">
          <p className="px-4 pt-1 text-[13px] leading-normal text-menu-suave md:px-5">
            {perfil}
            {construtora && !comSeletor && (
              <>
                <br />
                {construtora}
              </>
            )}
          </p>
          {comSeletor && <SeletorCliente clientes={clientes} classeFoco={classeFoco} />}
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
    </nav>
  );
}
