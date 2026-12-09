import { ExplicacaoIndicador } from "@/componentes/ExplicacaoIndicador";
import type { ValoresVgv } from "@/lib/consultas/posicao";
import { formatarPercentual, formatarReal } from "@/lib/formatar";
import { avisoSemPreco, avisoVendidaSemValor, semPendenciaDeValor, type UnidadesSemValor } from "@/lib/unidades-sem-preco";

// A barra é SVG com largura em atributo: a CSP de produção barra style inline vindo do servidor.
function BarraVendido({ fracao }: { fracao: number }) {
  const largura = Math.min(Math.max(fracao, 0), 1) * 1000;
  return (
    <svg viewBox="0 0 1000 10" preserveAspectRatio="none" className="h-2 w-full" aria-hidden="true" focusable="false">
      <rect width="1000" height="10" className="fill-[#e2f1d6]" />
      <rect width={largura} height="10" className="fill-saida" />
    </svg>
  );
}

// Coluna ausente na resposta (cache de esquema da API desatualizado) chega como undefined; mostra aviso, não NaN.
function valorOuAviso(valor: number | null | undefined): string {
  const numero = Number(valor);
  return valor === null || valor === undefined || !Number.isFinite(numero) ? "sem valor" : formatarReal(numero);
}

function Amostra({ classe }: { classe: string }) {
  return <span aria-hidden="true" className={`inline-block size-2.5 shrink-0 rounded-sm ${classe}`} />;
}

// VGV total em destaque, a parte já vendida na barra e as duas parcelas que somam o total.
// Nada é somado aqui: os três valores vêm prontos de marts.posicao_financeira_obra.
export function IndicadorVgv({
  valores,
  emCartao = false,
  semValor = semPendenciaDeValor,
}: {
  valores: ValoresVgv;
  emCartao?: boolean;
  semValor?: UnidadesSemValor;
}) {
  const moldura = emCartao ? "figura" : "";
  const avisos = [avisoSemPreco(semValor.semPreco), avisoVendidaSemValor(semValor.vendidasSemValor)].filter(
    (aviso) => aviso !== null,
  );
  const fracaoLida = Number(valores.pct_vgv_vendido);
  const fracao = valores.pct_vgv_vendido === null || !Number.isFinite(fracaoLida) ? null : fracaoLida;

  return (
    <div className={`flex min-w-0 flex-col gap-2.5 ${moldura}`}>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <div className="flex flex-col gap-1.5">
          <p className="flex items-center gap-1.5 text-sm text-suave">
            VGV
            <ExplicacaoIndicador chave="vgv_total" rotulo="VGV" />
          </p>
          <p className="font-serif text-2xl font-semibold tracking-tight break-words">{valorOuAviso(valores.vgv_total)}</p>
        </div>
        <p className="text-sm text-suave">
          {fracao === null ? "Sem unidade com preço" : `${formatarPercentual(fracao)} vendido`}
        </p>
      </div>
      {fracao !== null && <BarraVendido fracao={fracao} />}
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        <div className="flex items-center gap-1.5">
          <Amostra classe="bg-saida" />
          <dt className="text-suave">Vendido</dt>
          <dd className="font-medium tabular-nums">{valorOuAviso(valores.vgv_vendido)}</dd>
        </div>
        <div className="flex items-center gap-1.5">
          <Amostra classe="border border-entrada bg-[#e2f1d6]" />
          <dt className="text-suave">Em estoque</dt>
          <dd className="font-medium tabular-nums">{valorOuAviso(valores.estoque_a_vender)}</dd>
        </div>
      </dl>
      {avisos.map((aviso) => (
        <p key={aviso} className="text-sm text-atencao">
          {aviso}
        </p>
      ))}
    </div>
  );
}
