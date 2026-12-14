import Link from "next/link";
import { atalhosCaixa, type EmpresaCaixa, type FiltroCaixa as Filtro } from "@/lib/caixa";

const classeCampo =
  "min-h-11 rounded-lg border border-borda bg-superficie px-3 text-[15px] text-texto focus-visible:border-destaque-forte";

// Formulário GET: a escolha vai para a URL e a página refaz a consulta no servidor, com o token de quem vê.
export function FiltroCaixa({ filtro, empresas }: { filtro: Filtro; empresas: EmpresaCaixa[] }) {
  return (
    <div className="flex flex-col gap-4 secao print:hidden">
      <form method="get" className="flex flex-wrap items-end gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor="caixa-empresa" className="text-sm font-medium">
            Empresa
          </label>
          <select id="caixa-empresa" name="empresa" defaultValue={filtro.empresaId ?? ""} className={`${classeCampo} max-w-full`}>
            <option value="">Todas as empresas</option>
            {empresas.map((empresa) => (
              <option key={empresa.empresaId} value={empresa.empresaId}>
                {empresa.empresa}
              </option>
            ))}
          </select>
        </div>
        {[
          { nome: "de", rotulo: "De", valor: filtro.de },
          { nome: "ate", rotulo: "Até", valor: filtro.ate },
        ].map((campo) => (
          <div key={campo.nome} className="flex flex-col gap-1.5">
            <label htmlFor={`caixa-${campo.nome}`} className="text-sm font-medium">
              {campo.rotulo}
            </label>
            <input
              id={`caixa-${campo.nome}`}
              type="date"
              name={campo.nome}
              defaultValue={campo.valor}
              min={filtro.primeiroDia}
              max={filtro.ultimoDia}
              className={classeCampo}
            />
          </div>
        ))}
        <button type="submit" className="min-h-11 cursor-pointer rounded-lg bg-menu px-5 text-base font-semibold text-menu-texto">
          Aplicar
        </button>
      </form>
      <nav aria-label="Períodos prontos">
        <ul className="flex flex-wrap gap-2">
          {atalhosCaixa(filtro).map((atalho) => (
            <li key={atalho.rotulo}>
              <Link
                href={atalho.destino}
                aria-current={atalho.ativo ? "true" : undefined}
                className={`flex min-h-11 items-center rounded-lg border px-3 text-[15px] ${
                  atalho.ativo ? "border-menu bg-menu text-menu-texto" : "border-borda bg-superficie text-texto hover:border-suave"
                }`}
              >
                {atalho.rotulo}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
