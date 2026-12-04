"use client";

import { useActionState } from "react";
import { escolherCliente, type EstadoEscolhaCliente } from "@/app/(painel)/acoes";
import type { ClienteUsuario } from "@/lib/cliente-ativo";

const estadoInicial: EstadoEscolhaCliente = { erro: null };

// Só aparece para quem tem vínculo em mais de um cliente. O cliente ativo vem marcado; trocar manda a
// Server Action escolher, renovar o JWT e voltar à visão geral. O perfil fica na mesma linha do rótulo para o
// rodapé do menu caber em tela baixa.
export function SeletorCliente({
  clientes,
  classeFoco,
  perfil,
}: {
  clientes: ClienteUsuario[];
  classeFoco: string;
  perfil: string;
}) {
  const [estado, acao, enviando] = useActionState(escolherCliente, estadoInicial);
  const atual = clientes.find((cliente) => cliente.atual);

  return (
    <form action={acao} className="flex flex-col gap-1.5 px-3 pt-1 pb-2" aria-describedby={estado.erro ? "erro-cliente" : undefined}>
      <p className="flex items-baseline justify-between gap-2 text-[13px] leading-normal text-suave">
        <label htmlFor="cliente">Cliente</label>
        <span>{perfil}</span>
      </p>
      <select
        id="cliente"
        name="cliente"
        defaultValue={atual?.id}
        className="min-h-11 rounded-lg border border-borda bg-superficie px-3 text-[14px] text-texto focus-visible:outline-offset-2! md:min-h-10"
      >
        {clientes.map((cliente) => (
          <option key={cliente.id} value={cliente.id}>
            {cliente.razaoSocial}
          </option>
        ))}
      </select>
      <button
        type="submit"
        disabled={enviando}
        className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-borda bg-superficie px-3 text-[14px] font-semibold text-texto hover:bg-trilho disabled:cursor-wait md:min-h-9 ${classeFoco}`}
      >
        {enviando ? "Trocando..." : "Trocar de cliente"}
      </button>
      {estado.erro && (
        <p id="erro-cliente" role="alert" className="rounded-lg bg-alerta-claro px-2 py-1 text-[13px] leading-normal text-alerta">
          {estado.erro}
        </p>
      )}
    </form>
  );
}
