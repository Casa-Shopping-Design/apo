import { MarcaApo } from "@/componentes/MarcaApo";
import { classeFolgaBotaoAssistente } from "@/lib/assistente/folga-botao";

// Nome empresarial, CNPJ e contato de quem fornece o painel. É dado público; vazio, a linha não aparece.
const identificacaoFornecedor = process.env.NEXT_PUBLIC_IDENTIFICACAO_FORNECEDOR?.trim() ?? "";

// Fecha toda tela: quem rola até aqui sabe que não há mais nada abaixo. Serve ao painel e às telas de acesso,
// inclusive as de erro, que são componentes de cliente; por isso não consulta nada.
// folgaAssistente abre espaço para o botão flutuante do assistente não cobrir o texto do rodapé. As telas de
// acesso cabem numa tela só e dispensam o atalho para o topo.
export function RodapePagina({
  dataCarga = null,
  folgaAssistente = false,
  voltarAoTopo = true,
  className = "",
}: {
  dataCarga?: string | null;
  folgaAssistente?: boolean;
  voltarAoTopo?: boolean;
  className?: string;
}) {
  return (
    <footer
      className={`border-t border-borda px-4 pt-6 text-sm text-suave md:px-12 print:px-0 print:pt-3 ${
        folgaAssistente ? `${classeFolgaBotaoAssistente} print:pb-0` : "pb-8"
      } ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <p className="flex items-center gap-3 font-medium text-texto">
          <span aria-hidden="true" className="h-px w-6 bg-suave" />
          Fim da página
        </p>
        {voltarAoTopo && (
          <a
            href="#topo"
            className="flex min-h-11 items-center gap-1.5 rounded-md text-destaque-forte underline decoration-destaque-forte/30 underline-offset-4 hover:decoration-current md:min-h-9 print:hidden"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M10 16V4M5 9l5-5 5 5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Voltar ao topo
          </a>
        )}
      </div>
      <div className="mt-3 flex flex-col gap-1 leading-relaxed">
        {dataCarga && <p>Números da carga de {dataCarga}.</p>}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <MarcaApo className="text-[11px]" />
          <p>Agente da Governança Financeira</p>
        </div>
        {identificacaoFornecedor && <p>{identificacaoFornecedor}</p>}
      </div>
    </footer>
  );
}
