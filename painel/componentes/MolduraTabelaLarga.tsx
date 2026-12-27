import type { ReactNode } from "react";

// Coluna presa à esquerda da tabela que rola para o lado. O fio e o esmaecido da borda estão no globals.css
// (.coluna-presa), porque só aparecem enquanto a moldura tem coluna escondida.
export const colunaPresa = "coluna-presa sticky left-0 z-10 print:static";

// Moldura da tabela mais larga que a tela, com a dica de arrastar. O relative segura dentro da rolagem os textos
// sr-only, que são absolutos e alargariam a página no celular. colunasIguais serve à tabela que sempre rola:
// as colunas de valor ficam da mesma largura e a rolagem encaixa coluna a coluna (.moldura-colunas-iguais, no
// globals.css), para nenhum número parar pela metade atrás da coluna presa.
export function MolduraTabelaLarga({
  children,
  dica = "Arraste a tabela para o lado para ver todas as colunas.",
  colunasIguais = false,
}: {
  children: ReactNode;
  dica?: string;
  colunasIguais?: boolean;
}) {
  return (
    <div className={`com-dica-rolagem flex flex-col ${colunasIguais ? "moldura-colunas-iguais" : ""}`}>
      <p className="dica-rolagem text-sm text-suave">{dica}</p>
      <div className="relative overflow-x-auto quadro print:overflow-visible print:rounded-none print:border-0">{children}</div>
    </div>
  );
}
