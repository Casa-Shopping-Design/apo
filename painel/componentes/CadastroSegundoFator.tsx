"use client";

import { cadastrarSegundoFator, type EstadoCadastro } from "@/app/seguranca/segundo-fator/acoes";
import { classeBotaoSecundario } from "@/componentes/BotaoComConfirmacao";
import { useEnvioSemPerda } from "@/lib/envio-sem-perda";

const estadoInicial: EstadoCadastro = { fatorId: null, qrCode: null, segredo: null, uriAutenticador: null, erro: null };

const classeCampo =
  "min-h-12 rounded-lg border border-borda bg-superficie px-3.5 text-center font-mono text-2xl tracking-[0.4em] text-texto focus-visible:border-destaque-forte";
const classeBotao =
  "min-h-12 cursor-pointer rounded-lg bg-menu text-base font-semibold text-menu-texto transition-colors enabled:hover:bg-menu-ativo disabled:cursor-wait disabled:bg-trilho disabled:text-suave motion-reduce:transition-none";

// Grupos de quatro para quem digita a chave. O espaço entre eles é margem, não texto: copiar e colar leva a
// chave inteira, sem espaço que algum aplicativo recuse.
function gruposDoSegredo(segredo: string): string[] {
  return segredo.match(/.{1,4}/g) ?? [];
}

// Em tela pequena a chave já vem aberta: quem está no celular quase sempre tem o autenticador no mesmo
// aparelho e não tem como apontar a câmera para a própria tela.
function abrirEmTelaPequena(detalhe: HTMLDetailsElement | null) {
  if (detalhe && window.matchMedia("(max-width: 639px)").matches) detalhe.open = true;
}

// O estado passa pelo navegador antes de voltar aqui, então o endereço só vira link se for mesmo otpauth.
function uriSegura(uri: string | null): string | null {
  return uri !== null && uri.startsWith("otpauth://totp/") ? uri : null;
}

export function CadastroSegundoFator() {
  const { estado, acao, aoEnviar, enviando } = useEnvioSemPerda(cadastrarSegundoFator, estadoInicial);

  if (!estado.qrCode || !estado.segredo) {
    return (
      <form action={acao} onSubmit={aoEnviar} className="flex flex-col gap-4.5">
        <input type="hidden" name="etapa" value="iniciar" />
        {estado.erro && (
          <p role="alert" className="rounded-lg border border-alerta px-3.5 py-2.5 text-sm text-alerta">
            {estado.erro}
          </p>
        )}
        <button type="submit" disabled={enviando} className={classeBotao}>
          {enviando ? "Gerando o código..." : "Gerar código QR"}
        </button>
      </form>
    );
  }

  const uri = uriSegura(estado.uriAutenticador);

  // Sem aoEnviar de propósito: código recusado não se corrige, digita-se o próximo, então o campo volta vazio.
  return (
    <form action={acao} className="flex flex-col gap-5" noValidate>
      <input type="hidden" name="etapa" value="confirmar" />
      <ol className="flex flex-col gap-5 text-[15px] leading-relaxed">
        <li className="flex flex-col gap-3">
          <span>
            <span className="font-semibold">1.</span> No aplicativo, escolha adicionar conta e aponte a câmera para o
            código abaixo.
          </span>
          {/* O QR chega do Auth como SVG em data URI; a CSP libera img-src data: para isso. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={estado.qrCode}
            alt="Código QR para cadastrar o APO no aplicativo autenticador"
            width={200}
            height={200}
            className="self-center rounded-lg border border-borda bg-superficie p-2 max-sm:order-2"
          />
          {/* No celular o autenticador costuma estar no mesmo aparelho, e a câmera não lê a própria tela: ali
              o botão aparece antes do QR. A ordem só muda no visual. */}
          {uri && (
            <div className="flex flex-col gap-2 max-sm:order-1">
              <p className="text-sm text-suave">O autenticador está neste mesmo aparelho? Cadastre sem a câmera:</p>
              <a href={uri} className={`${classeBotaoSecundario} inline-flex items-center justify-center text-center`}>
                Abrir no aplicativo autenticador
              </a>
            </div>
          )}
          <details ref={abrirEmTelaPequena} className="text-sm text-suave max-sm:order-3">
            <summary className="cursor-pointer py-3 underline decoration-borda underline-offset-4 hover:decoration-current">Não consegue ler o código? Digite a chave</summary>
            <p>
              Chave para digitar ou colar no aplicativo:{" "}
              <code className="block pt-1 font-mono text-base tracking-wider break-all text-texto select-all">
                {gruposDoSegredo(estado.segredo).map((grupo, posicao) => (
                  <span key={posicao} className="mr-[0.5ch] inline-block">
                    {grupo}
                  </span>
                ))}
              </code>
            </p>
          </details>
          <p className="text-sm text-suave max-sm:order-4">
            Se esta página for recarregada, o código QR muda: apague a conta criada no aplicativo e leia o código novo.
          </p>
        </li>
        <li className="flex flex-col gap-1.5">
          <label htmlFor="codigo">
            <span className="font-semibold">2.</span> Digite os seis dígitos que o aplicativo mostrar.
          </label>
          <input
            id="codigo"
            name="codigo"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={7}
            required
            aria-invalid={estado.erro ? true : undefined}
            aria-describedby={estado.erro ? "erro-cadastro" : undefined}
            className={classeCampo}
          />
        </li>
      </ol>
      {estado.erro && (
        <p id="erro-cadastro" role="alert" className="rounded-lg border border-alerta px-3.5 py-2.5 text-sm text-alerta">
          {estado.erro}
        </p>
      )}
      <button type="submit" disabled={enviando} className={classeBotao}>
        {enviando ? "Confirmando..." : "Confirmar e entrar"}
      </button>
    </form>
  );
}
