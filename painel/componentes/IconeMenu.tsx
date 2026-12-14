import type { NomeIconeMenu } from "@/lib/menu";

// Traços desenhados para o APO numa grade de 20 por 20, sem preenchimento, na cor do texto do item.
const tracos: Record<NomeIconeMenu, string> = {
  "visao-geral": "M3 3h6v8H3z M11 3h6v4h-6z M11 9h6v8h-6z M3 13h6v4H3z",
  dre: "M5 2.5h10v15H5z M8 6.5h4 M8 10h4 M8 13.5h2",
  obras: "M4 17.5V7l6-3.5L16 7v10.5 M2 17.5h16 M8 10h1 M11 10h1 M8 13.5h1 M11 13.5h1",
  unidades: "M3 3h4v4H3z M8 3h4v4H8z M13 3h4v4h-4z M3 8h4v4H3z M8 8h4v4H8z M13 8h4v4h-4z M3 13h4v4H3z M8 13h4v4H8z",
  empresas: "M2.5 8 10 3.5 17.5 8 M4.5 8.5v7 M8 8.5v7 M12 8.5v7 M15.5 8.5v7 M2.5 17h15",
  caixa: "M2.5 5.5h15v11h-15z M2.5 9h15 M5.5 13h3",
  assistente: "M3.5 4h13v9H9l-4 3v-3H3.5z M7 8.5h.5 M10 8.5h.5 M13 8.5h.5",
  conferencia: "M3.5 5.5l1.5 1.5 3-3 M3.5 12l1.5 1.5 3-3 M11 5.5h5.5 M11 12h5.5 M3.5 17h13",
  carga: "M10 2.5v10 M6 8.5l4 4 4-4 M3 13.5v3.5h14v-3.5",
  monitor: "M2 10.5h4l2-5 4 9 2-4h4",
  auditoria: "M13.5 8.5a5 5 0 1 1-10 0 5 5 0 0 1 10 0z M12 12l5 5",
  usuarios: "M10 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M4 17c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5",
};

export function IconeMenu({ nome }: { nome: NomeIconeMenu }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className="size-[18px] shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={tracos[nome]} />
    </svg>
  );
}
