import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { connection } from "next/server";
import "./globals.css";

// As fontes são baixadas no build e servidas pelo próprio painel, então a CSP fica em font-src 'self'.
// Uma família só, a Inter, em título, texto e número: tem algarismos tabulares e o eixo opsz ajusta o desenho
// ao tamanho. Duas famílias de exibição davam ao painel cara de página de evento.
const fonteTexto = Inter({ subsets: ["latin"], axes: ["opsz"], variable: "--fonte-texto" });

export const metadata: Metadata = {
  title: { default: "APO", template: "%s | APO" },
  description: "Viabilidade, vendas, custos e resultado do empreendimento num só lugar.",
  robots: { index: false, follow: false },
};

export default async function LayoutRaiz({ children }: LayoutProps<"/">) {
  // Toda página renderiza por requisição, para receber o nonce da CSP gerado no proxy.
  await connection();
  return (
    <html lang="pt-BR" className={`${fonteTexto.variable} h-full`}>
      <body className="min-h-full font-sans text-base antialiased">{children}</body>
    </html>
  );
}
