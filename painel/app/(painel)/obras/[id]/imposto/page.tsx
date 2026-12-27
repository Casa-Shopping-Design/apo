import type { Metadata } from "next";
import Link from "next/link";
import { AvisoTelaObra, CabecalhoTelaObra } from "@/componentes/CabecalhoTelaObra";
import { CartoesImposto } from "@/componentes/CartoesImposto";
import { alvoToque } from "@/lib/alvo-toque";
import { podeVerConferencia } from "@/lib/consultas/conferencia";
import { podeVerDre } from "@/lib/consultas/dre";
import { buscarImpostoObra } from "@/lib/consultas/imposto";
import { mensagensOrigem } from "@/lib/consultas/resumo-origem";
import { buscarObra, idObraValido } from "@/lib/consultas/unidades";
import { notaImposto } from "@/lib/imposto";
import { mensagens } from "@/lib/mensagens";

export const metadata: Metadata = { title: "Gestão de imposto" };

const tela = "Gestão de imposto";

async function carregar(id: string) {
  try {
    const [obra, imposto] = await Promise.all([buscarObra(id), buscarImpostoObra(id)]);
    return { obra, imposto };
  } catch {
    return null;
  }
}

// O perfil é conferido antes de qualquer leitura; esconder o link na obra não basta. A alíquota é gravada na tela
// do estudo, que só abre para diretor e financeiro; o link para ela segue a mesma regra, e a tela confere de novo.
export default async function PaginaImpostoObra({ params }: PageProps<"/obras/[id]/imposto">) {
  const { id } = await params;
  const [permitido, podeEditar] = await Promise.all([
    podeVerDre().catch(() => false),
    podeVerConferencia().catch(() => false),
  ]);
  if (!permitido) return <AvisoTelaObra tela={tela} mensagem={mensagens.imposto.restrita} />;
  if (!idObraValido(id)) return <AvisoTelaObra tela={tela} mensagem={mensagensOrigem.obraNaoEncontrada} />;

  const dados = await carregar(id);
  if (dados === null) return <AvisoTelaObra tela={tela} mensagem={mensagens.imposto.indisponivel} erro />;
  if (!dados.obra) return <AvisoTelaObra tela={tela} mensagem={mensagensOrigem.obraNaoEncontrada} />;

  return (
    <>
      <CabecalhoTelaObra
        id={id}
        tela={tela}
        obra={dados.obra.nome}
        nota={dados.imposto ? notaImposto(dados.imposto) : undefined}
      />
      {podeEditar && (
        <p className="print:hidden">
          <Link
            href={`/obras/${id}/dre/estudo#titulo-aliquota`}
            className={`text-sm font-medium text-destaque-forte underline decoration-destaque-forte/30 underline-offset-4 hover:decoration-current ${alvoToque}`}
          >
            {dados.imposto ? "Alterar a alíquota" : "Cadastrar a alíquota"}
          </Link>
        </p>
      )}
      {dados.imposto ? <CartoesImposto imposto={dados.imposto} /> : <p>{mensagens.imposto.semAliquota}</p>}
    </>
  );
}
