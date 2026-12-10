import type { Metadata } from "next";
import { TabelaFolhaConferencia, type ColunaFolha } from "@/componentes/TabelaFolhaConferencia";
import { linhasForaDasObras, obraTemMovimento, totaisDaFolha } from "@/lib/conferencia-financeiro";
import { buscarUltimaCarga } from "@/lib/consultas/carga";
import { podeVerConferencia } from "@/lib/consultas/conferencia";
import {
  buscarConciliacao,
  buscarTotalConferencia,
  listarCaixaEmpresas,
  listarConferenciaFinanceiro,
} from "@/lib/consultas/conferencia-financeiro";
import { SecaoConciliacao } from "@/componentes/SecaoConciliacao";
import { formatarData, formatarMes, formatarReal } from "@/lib/formatar";
import { textoTitulosLidos } from "@/lib/idade-carga";
import { mensagens } from "@/lib/mensagens";

export const metadata: Metadata = { title: "Conferência com o ERP" };

const titulo = "Conferência com o ERP";

const colunasPagar: readonly ColunaFolha[] = [
  { rotulo: "Títulos em aberto", campo: "titulosAbertos", formato: "inteiro" },
  { rotulo: "A pagar em aberto", campo: "aPagarAberto", formato: "real" },
  { rotulo: "Dos quais vencidos", campo: "aPagarVencido", formato: "real" },
  { rotulo: "Pago desde o início", campo: "pago", formato: "real" },
];

const colunasReceber: readonly ColunaFolha[] = [
  { rotulo: "Parcelas em aberto", campo: "parcelasAbertas", formato: "inteiro" },
  { rotulo: "A receber em aberto", campo: "aReceberAberto", formato: "real" },
  { rotulo: "Dos quais vencidos", campo: "aReceberVencido", formato: "real" },
  { rotulo: "Recebido desde o início", campo: "recebido", formato: "real" },
];

const colunasUnidades: readonly ColunaFolha[] = [
  { rotulo: "Unidades", campo: "unidades", formato: "inteiro" },
  { rotulo: "Disponíveis", campo: "unidadesDisponiveis", formato: "inteiro" },
  { rotulo: "Reservadas", campo: "unidadesReservadas", formato: "inteiro" },
  { rotulo: "Vendidas", campo: "unidadesVendidas", formato: "inteiro" },
  { rotulo: "Disponíveis sem preço", campo: "disponiveisSemValor", formato: "inteiro" },
  { rotulo: "Estoque disponível", campo: "estoqueDisponivel", formato: "real" },
];

async function carregar() {
  try {
    const [obras, empresas, ultimaCarga, totalTenant, conciliacao] = await Promise.all([
      listarConferenciaFinanceiro(),
      listarCaixaEmpresas(),
      buscarUltimaCarga(),
      buscarTotalConferencia(),
      buscarConciliacao(),
    ]);
    return { obras, empresas, ultimaCarga, totalTenant, conciliacao };
  } catch {
    return null;
  }
}

function Aviso({ texto, erro = false }: { texto: string; erro?: boolean }) {
  return (
    <>
      <h1 className="font-serif text-[28px] font-semibold">{titulo}</h1>
      <p role={erro ? "alert" : undefined} className={erro ? "text-alerta" : undefined}>
        {texto}
      </p>
    </>
  );
}

// O perfil é conferido antes de qualquer leitura; esconder o item do menu não protege a rota.
export default async function PaginaConferencia() {
  const permitido = await podeVerConferencia().catch(() => false);
  if (!permitido) return <Aviso texto={mensagens.conferencia.restrita} />;

  const dados = await carregar();
  if (dados === null) return <Aviso texto={mensagens.conferencia.indisponivel} erro />;
  if (dados.ultimaCarga === null) return <Aviso texto={mensagens.conferencia.semCarga} />;
  if (dados.obras.length === 0) return <Aviso texto={mensagens.conferencia.semObras} />;

  const comMovimento = dados.obras.filter(obraTemMovimento);
  const semMovimento = dados.obras.filter((obra) => !obraTemMovimento(obra));
  const totais = totaisDaFolha(comMovimento, dados.totalTenant);
  const { incompleta, titulosLidos, titulosTotal, concluidaEm } = dados.ultimaCarga;
  const titulosLidosTexto = textoTitulosLidos(titulosLidos, titulosTotal);

  return (
    <>
      <header className="flex flex-col gap-2">
        <h1 className="font-serif text-[28px] font-semibold">{titulo}</h1>
        <p className="max-w-3xl text-suave">
          {incompleta ? "Números da parte da carga gravada em" : "Números da carga terminada em"}{" "}
          {formatarData(concluidaEm)}. Para conferir, tire os relatórios do ERP com a
          mesma data de corte e compare primeiro as quantidades, depois os valores. Divergência volta para o suporte do
          APO com a obra e a linha.
        </p>
        {incompleta && (
          <div role="alert" className="max-w-3xl rounded-lg border border-alerta bg-alerta-claro px-4 py-3">
            <p className="font-semibold text-alerta">{mensagens.carga.parcial}</p>
            <p>
              {titulosLidosTexto ? `${titulosLidosTexto} ` : ""}
              {mensagens.conferencia.parcial}
            </p>
          </div>
        )}
      </header>

      <SecaoConciliacao conciliacao={dados.conciliacao} />

      <TabelaFolhaConferencia
        titulo="A pagar"
        ondeConferir="No ERP: contas a pagar em aberto por centro de custo. O painel conta títulos, não parcelas, e divide o título rateado entre obras pela fração de cada uma; despesa sem obra no rateio fica na linha Fora das obras, que só separa quantidade e saldo. O total de títulos conta uma vez o título rateado entre obras. Vencido é o título cuja primeira parcela em aberto já venceu."
        colunas={colunasPagar}
        obras={comMovimento}
        totais={totais}
        rotuloTotal="Total das obras"
        linhasExtras={linhasForaDasObras(totais, dados.totalTenant)}
      />

      <TabelaFolhaConferencia
        titulo="A receber"
        ondeConferir="No ERP: contas a receber em aberto por empreendimento, com o saldo corrigido. Entram as parcelas dos compradores e as do financiamento bancário; contrato distratado fica fora."
        colunas={colunasReceber}
        obras={comMovimento}
        totais={totais}
      />

      <TabelaFolhaConferencia
        titulo="Unidades"
        ondeConferir="No ERP: mapa imobiliário de cada empreendimento. Reservadas soma reserva e proposta. Disponível sem preço é a unidade sem tabela de preço vigente e sem valor no cadastro; ela não entra no estoque disponível."
        colunas={colunasUnidades}
        obras={comMovimento}
        totais={totais}
      />

      <section aria-labelledby="folha-caixa" className="flex flex-col gap-3 secao">
        <h2 id="folha-caixa" className="font-serif text-xl font-semibold">
          Caixa por empresa
        </h2>
        <p className="max-w-3xl text-sm text-suave">
          No ERP: balancete da empresa no mês indicado, grupo de disponibilidades (caixa, bancos e aplicações de liquidez
          imediata).
        </p>
        {dados.empresas.length === 0 ? (
          <p>Nenhuma empresa com contabilidade carregada.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] border-collapse text-sm">
              <caption className="sr-only">Caixa e equivalentes por empresa</caption>
              <thead>
                <tr className="border-b border-borda text-suave">
                  <th scope="col" className="px-3 py-2 text-left font-semibold">Empresa</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Mês</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Caixa e equivalentes</th>
                </tr>
              </thead>
              <tbody>
                {dados.empresas.map((empresa) => (
                  <tr key={empresa.empresaId} className="border-b border-borda">
                    <th scope="row" className="px-3 py-2 text-left font-normal">{empresa.nome}</th>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {empresa.competencia ? formatarMes(empresa.competencia) : "sem dado"}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                      {empresa.caixaEquivalentes === null ? "sem dado" : formatarReal(empresa.caixaEquivalentes)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {semMovimento.length > 0 && (
        <section aria-labelledby="folha-sem-dado" className="flex flex-col gap-3 secao">
          <h2 id="folha-sem-dado" className="font-serif text-xl font-semibold">
            Obras sem nenhum dado carregado
          </h2>
          <p className="max-w-3xl text-sm text-suave">
            Sem título, parcela nem unidade no painel. Se alguma delas tem movimento no ERP, falta liberar a obra ao
            usuário de API ou a carga ainda não chegou nela.
          </p>
          <ul className="flex list-disc flex-col gap-1 pl-5">
            {semMovimento.map((obra) => (
              <li key={obra.centroCustoId}>
                {obra.obra} <span className="text-suave">({obra.obraIdOrigem})</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
