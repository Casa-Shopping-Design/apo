import { FaixaConvites } from "@/componentes/FaixaConvites";
import { listarMeusConvites } from "@/lib/consultas/convites";

// Fica no layout, dentro de Suspense, para a leitura não atrasar a tela. Sem convite não desenha nada.
export async function ConvitesRecebidos() {
  const convites = await listarMeusConvites();
  if (convites.length === 0) return null;
  return <FaixaConvites convites={convites} />;
}
