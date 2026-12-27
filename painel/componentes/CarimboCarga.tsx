import { buscarUltimaCarga, type UltimaCarga } from "@/lib/consultas/carga";
import { lerFinalidadeTenant } from "@/lib/consultas/perfil";
import { avaliarEstadoCarga, formatarDataHoraCarga, textoTitulosLidos } from "@/lib/idade-carga";
import { mensagens } from "@/lib/mensagens";

// A variável liga o aviso no projeto inteiro da demo. Num projeto com vários clientes ela fica desligada, e o
// aviso aparece só para o cliente marcado como demonstração no banco.
const projetoDemo = process.env.NEXT_PUBLIC_MOSTRAR_AVISO_DEMO === "1";

function AvisoDemo({ mostrar }: { mostrar: boolean }) {
  if (!mostrar) return null;
  return (
    <p className="text-sm text-alerta" role="note">
      {mensagens.carga.avisoDemo}
    </p>
  );
}

// Toda tela do painel passa por aqui: número nenhum aparece sem a data da carga que o produziu.
export async function CarimboCarga() {
  const demo = projetoDemo || (await lerFinalidadeTenant()) === "demo";
  let ultimaCarga: UltimaCarga | null;
  try {
    ultimaCarga = await buscarUltimaCarga();
  } catch {
    return (
      <div className="flex flex-col gap-1">
        <p className="text-sm text-alerta" role="status">
          {mensagens.carga.semConferencia}
        </p>
        <AvisoDemo mostrar={demo} />
      </div>
    );
  }

  if (!ultimaCarga) {
    return (
      <div className="flex flex-col gap-1">
        <p className="text-sm text-alerta" role="status">
          {mensagens.carga.semCarga}
        </p>
        <AvisoDemo mostrar={demo} />
      </div>
    );
  }

  const dataHora = formatarDataHoraCarga(ultimaCarga.concluidaEm);
  const estado = avaliarEstadoCarga(ultimaCarga.concluidaEm, ultimaCarga.incompleta, new Date());
  const titulosLidos = textoTitulosLidos(ultimaCarga.titulosLidos, ultimaCarga.titulosTotal);
  return (
    <div className="flex flex-col gap-1">
      {estado === "parcial" && (
        <p className="text-sm text-alerta" role="status">
          {mensagens.carga.parcial} {titulosLidos ? `${titulosLidos} ` : ""}
          {mensagens.carga.parcialDesde} {dataHora}.
        </p>
      )}
      {estado === "atrasada" && (
        <p className="text-sm text-alerta" role="status">
          {mensagens.carga.atrasada} {mensagens.carga.numerosDe} {dataHora}.
        </p>
      )}
      {estado === "em_dia" && (
        <p className="text-sm text-suave">
          {mensagens.carga.carregadaEm} {dataHora}
        </p>
      )}
      <AvisoDemo mostrar={demo} />
    </div>
  );
}
