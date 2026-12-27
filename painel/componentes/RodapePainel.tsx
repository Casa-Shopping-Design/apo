import { RodapePagina } from "@/componentes/RodapePagina";
import { buscarUltimaCarga } from "@/lib/consultas/carga";
import { formatarDataHoraCarga } from "@/lib/idade-carga";

// A consulta é a mesma do carimbo do topo e sai do cache da requisição. Sem carga ou com falha, o rodapé
// fica sem a data: o aviso de problema já está no topo da tela.
export async function RodapePainel({ folgaAssistente }: { folgaAssistente: boolean }) {
  let dataCarga: string | null = null;
  try {
    const ultimaCarga = await buscarUltimaCarga();
    if (ultimaCarga) dataCarga = formatarDataHoraCarga(ultimaCarga.concluidaEm);
  } catch {
    dataCarga = null;
  }
  return <RodapePagina dataCarga={dataCarga} folgaAssistente={folgaAssistente} />;
}
