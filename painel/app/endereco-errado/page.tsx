import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { MolduraAcesso } from "@/componentes/MolduraAcesso";
import { cabecalhoOrigemPedida, lerDominioBase, lerOrigemPedida, urlDoCliente } from "@/lib/endereco-cliente";
import { registrar } from "@/lib/log";
import { mensagens } from "@/lib/mensagens";
import { caminhosAcesso } from "@/lib/supabase/nivel-acesso";
import { criarClienteServidor } from "@/lib/supabase/servidor";
import { lerNivelSessao } from "@/lib/supabase/sessao";

export const metadata: Metadata = { title: mensagens.endereco.titulo };

// O proxy manda para cá quem tem sessão de um cliente e abriu o endereço de outro sem vínculo com ele. O texto é
// o mesmo para endereço de cliente que existe e que não existe. O link sai do subdomínio do claim assinado, e
// quem chega sem divergência (endereço digitado à mão) volta para o painel.
export default async function PaginaEnderecoErrado() {
  const supabase = await criarClienteServidor();
  const nivel = await lerNivelSessao(supabase);
  if (nivel.usuarioId === null) redirect(caminhosAcesso.entrar);

  const cabecalhos = await headers();
  const dominioBase = lerDominioBase();
  const origem = lerOrigemPedida(cabecalhos.get(cabecalhoOrigemPedida), dominioBase);
  if (origem.rotulo === null || origem.rotulo === nivel.subdominio) redirect("/");

  registrar("warn", "sessão aberta no endereço de outro cliente", {
    id_requisicao: cabecalhos.get("x-id-requisicao"),
    rota: "endereco-errado",
    resultado: "negado",
    user_id: nivel.usuarioId,
  });

  const enderecoCerto = urlDoCliente(nivel.subdominio, dominioBase, origem.protocolo, origem.porta);
  // Sem perfil no JWT a pessoa não tem vínculo vivo com cliente nenhum (cliente suspenso, vínculo removido):
  // mandar pedir o endereço certo a quem a convidou seria falso.
  const semVinculo = nivel.perfil === null;

  return (
    <MolduraAcesso>
      <div className="flex flex-col gap-5">
        <h1 className="font-serif text-[28px] leading-tight font-semibold">
          {semVinculo ? mensagens.acesso.semAcessoAtivoTitulo : mensagens.endereco.titulo}
        </h1>
        <p className="leading-relaxed">{semVinculo ? mensagens.acesso.semAcessoAtivo : mensagens.endereco.texto}</p>
        {semVinculo ? null : enderecoCerto ? (
          <p className="flex flex-col gap-1 leading-relaxed">
            <span className="text-sm text-suave">{mensagens.endereco.seuEndereco}</span>
            <a
              href={enderecoCerto}
              className="w-fit font-semibold break-all text-destaque-forte underline decoration-destaque-forte/30 underline-offset-4 hover:decoration-current"
            >
              {new URL(enderecoCerto).host}
            </a>
          </p>
        ) : (
          <p className="leading-relaxed">{mensagens.endereco.semEndereco}</p>
        )}
        <p className="text-sm leading-relaxed text-suave">
          {mensagens.endereco.tentarDeNovo}{" "}
          <Link href="/" prefetch={false} className="text-destaque-forte underline decoration-destaque-forte/30 underline-offset-4 hover:decoration-current">
            Abrir de novo
          </Link>
        </p>
      </div>
      <form action="/sair" method="post">
        <button
          type="submit"
          className="min-h-12 w-full cursor-pointer rounded-lg border border-borda bg-superficie text-base font-semibold text-texto hover:bg-trilho"
        >
          Sair
        </button>
      </form>
    </MolduraAcesso>
  );
}
