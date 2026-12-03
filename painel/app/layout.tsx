import type { Metadata } from "next";
import { Inter, JetBrains_Mono, Manrope } from "next/font/google";
import { connection } from "next/server";
import "./globals.css";

// As fontes são baixadas no build e servidas pelo próprio painel, então a CSP fica em font-src 'self'.
// Inter no texto e nas tabelas, porque tem algarismos tabulares e o eixo opsz ajusta o desenho ao tamanho;
// Manrope nos títulos e nos valores grandes; JetBrains Mono só em código e identificador.
const fonteTexto = Inter({ subsets: ["latin"], axes: ["opsz"], variable: "--fonte-texto" });
const fonteTitulo = Manrope({ subsets: ["latin"], variable: "--fonte-titulo" });
const fonteNumero = JetBrains_Mono({ subsets: ["latin"], weight: "500", variable: "--fonte-numero", preload: false });

export const metadata: Metadata = {
  title: { default: "APO", template: "%s | APO" },
  description: "Viabilidade, vendas, custos e resultado do empreendimento num só lugar.",
  robots: { index: false, follow: false },
};

export default async function LayoutRaiz({ children }: LayoutProps<"/">) {
  // Toda página renderiza por requisição, para receber o nonce da CSP gerado no proxy.
  await connection();
  return (
    <html lang="pt-BR" className={`${fonteTexto.variable} ${fonteTitulo.variable} ${fonteNumero.variable} h-full`}>
      <body className="min-h-full font-sans text-base antialiased">{children}</body>
    </html>
  );
}
