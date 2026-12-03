// Marca em uma cor só: um quadrado turquesa com o A e o nome ao lado. O tamanho vem da classe de quem usa.
export function MarcaApo({ comAssinatura = false, className = "" }: { comAssinatura?: boolean; className?: string }) {
  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <p className="flex items-center gap-2 text-lg leading-none font-semibold tracking-tight">
        <span
          aria-hidden="true"
          className="flex size-7 items-center justify-center rounded-md bg-destaque-forte text-[15px] text-white"
        >
          A
        </span>
        APO
      </p>
      {comAssinatura && <p className="text-sm text-suave">Agente da Governança Financeira</p>}
    </div>
  );
}
