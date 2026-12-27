import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { FormularioEntrar } from "@/componentes/FormularioEntrar";
import { MolduraAcesso } from "@/componentes/MolduraAcesso";
import { lerNomeClienteDoEndereco } from "@/lib/consultas/endereco";
import { lerChaveDesafio } from "@/lib/desafio-entrada";
import { cabecalhoOrigemPedida, lerDominioBase, lerOrigemPedida } from "@/lib/endereco-cliente";
import { mensagens } from "@/lib/mensagens";
import { caminhosSenha } from "@/lib/senha";
import { avisoSessaoExpirada, caminhoDeVolta } from "@/lib/volta-entrada";

export const metadata: Metadata = { title: "Entrar" };

// Só avisos conhecidos aparecem; qualquer outro valor de ?aviso= é ignorado, para a URL não virar texto na tela.
const avisos: Record<string, string> = {
  "link-invalido": mensagens.entrar.linkInvalido,
  [avisoSessaoExpirada]: mensagens.entrar.sessaoExpirada,
};

export default async function PaginaEntrar({
  searchParams,
}: {
  searchParams: Promise<{ [chave: string]: string | string[] | undefined }>;
}) {
  const { aviso, voltar } = await searchParams;
  const textoAviso = typeof aviso === "string" ? avisos[aviso] : undefined;

  // No endereço de um cliente a tela diz de quem é o acesso. Endereço desconhecido abre igual ao neutro, para
  // não confirmar quais clientes existem.
  const { rotulo } = lerOrigemPedida((await headers()).get(cabecalhoOrigemPedida), lerDominioBase());
  const nomeCliente = rotulo ? await lerNomeClienteDoEndereco(rotulo) : null;

  return (
    <MolduraAcesso nota="Não tem acesso? Peça um convite ao administrador da sua construtora. Não existe cadastro aberto.">
      <div className="flex flex-col gap-2">
        {nomeCliente && <p className="text-sm font-medium text-suave">Acesso de {nomeCliente}</p>}
        <h1 className="font-serif text-[28px] font-semibold">Entrar</h1>
        <p className="text-[15px] text-suave">Use o e-mail do convite que você recebeu.</p>
      </div>
      {textoAviso && (
        <p role="status" className="rounded-lg border border-borda px-3.5 py-2.5 text-sm">
          {textoAviso}
        </p>
      )}
      <FormularioEntrar chaveDesafio={lerChaveDesafio()} voltar={caminhoDeVolta(voltar)} />
      <Link href={caminhosSenha.esqueci} className="text-sm text-suave underline decoration-borda underline-offset-4 hover:text-texto hover:decoration-current pointer-coarse:flex pointer-coarse:min-h-11 pointer-coarse:w-fit pointer-coarse:items-center">
        Esqueci a senha
      </Link>
    </MolduraAcesso>
  );
}
