import { CartaoIndicador } from "@/componentes/CartaoIndicador";
import { ExplicacaoIndicador } from "@/componentes/ExplicacaoIndicador";
import { IndicadorVgv } from "@/componentes/IndicadorVgv";
import type { PosicaoCarteira } from "@/lib/consultas/carteira";
import { formatarMes, formatarReal } from "@/lib/formatar";
import type { UnidadesSemValor } from "@/lib/unidades-sem-preco";
import { classeValorGrande } from "@/lib/valor-grande";

// As somas vêm prontas de marts.posicao_carteira; o déficit é o das obras juntas, com o mês do pior saldo.
export function FaixaCarteira({ carteira, semValor }: { carteira: PosicaoCarteira; semValor?: UnidadesSemValor }) {
  return (
    <section aria-labelledby="titulo-carteira" className="flex flex-col gap-5 secao">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="titulo-carteira" className="font-serif text-xl font-semibold">
          Carteira
        </h2>
        <p className="text-sm text-suave">{carteira.obras} obras somadas</p>
      </div>
      <IndicadorVgv valores={carteira} semValor={semValor} />
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
        <CartaoIndicador rotulo="Geração de caixa" chave="caixa_atual" valores={[{ valor: carteira.caixa_atual }]} />
        <div className="@container flex min-w-0 flex-col gap-1.5">
          <p className="flex items-center gap-1.5 text-sm text-suave">
            Maior déficit de caixa da carteira
            <ExplicacaoIndicador chave="exposicao_carteira" rotulo="Maior déficit de caixa da carteira" />
          </p>
          <p className={classeValorGrande}>{formatarReal(carteira.exposicao_maxima)}</p>
          <p className="text-sm text-suave">
            {carteira.mes_exposicao_maxima ? `Pior mês: ${formatarMes(carteira.mes_exposicao_maxima)}. ` : ""}
            Somando as obras uma a uma daria {formatarReal(carteira.soma_exposicao_obras)}.
          </p>
        </div>
        <CartaoIndicador
          rotulo="Vencido"
          chave="vencido"
          valores={[
            { rotulo: "Do comprador", valor: carteira.vencido_direto },
            { rotulo: "Repasse atrasado", valor: carteira.repasse_atrasado },
          ]}
        />
      </div>
    </section>
  );
}
