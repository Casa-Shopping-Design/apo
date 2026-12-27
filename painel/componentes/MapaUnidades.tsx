"use client";

import Link from "next/link";
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { IndicadorVgv } from "@/componentes/IndicadorVgv";
import type { ValoresVgv } from "@/lib/consultas/posicao";
import { formatarData, formatarReal } from "@/lib/formatar";
import { calcularPosicaoBalao, type PosicaoBalao } from "@/lib/posicao-balao";
import type { UnidadesSemValor } from "@/lib/unidades-sem-preco";
import {
  enderecoFiltroSituacao,
  filtrarGrade,
  montarGrade,
  rotuloAndar,
  rotulosOrigemValor,
  rotulosSituacao,
  situacoesUnidade,
  type SituacaoUnidade,
  type UnidadeMapa,
} from "@/lib/grade-unidades";

// O componente roda também no navegador por dois motivos: o detalhe da unidade abre no toque, e pedaço de SVG
// mandado pelo servidor em fluxo chega com style inline, que a CSP de produção recusa.

// Fundo claro com texto escuro em todas as situações; cada uma tem também ícone de forma própria
// e rótulo escrito, porque cor sozinha não identifica a situação (WCAG 1.4.1).
const estiloSituacao: Record<SituacaoUnidade, { fundo: string; icone: string }> = {
  disponivel: { fundo: "bg-[#e2f1d6] border-entrada", icone: "text-entrada" },
  reservada: { fundo: "bg-[#fde4bf] border-atencao", icone: "text-atencao" },
  proposta: { fundo: "bg-[#ddf0f3] border-destaque-forte", icone: "text-destaque-forte" },
  vendida: { fundo: "bg-[#e4e8ec] border-saida", icone: "text-saida" },
  indisponivel: {
    fundo: "bg-[image:repeating-linear-gradient(135deg,#eef1f4_0_6px,#d3dae1_6px_8px)] border-suave",
    icone: "text-suave",
  },
};

// Área e índice saem com até três casas, como o ERP manda; as funções de lib/formatar arredondariam para uma.
const formatoMedida = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });

function IconeSituacao({ situacao }: { situacao: SituacaoUnidade }) {
  const classe = `size-3.5 shrink-0 ${estiloSituacao[situacao].icone}`;
  const formas: Record<SituacaoUnidade, ReactNode> = {
    disponivel: <circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="2" />,
    reservada: (
      <>
        <circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M7 2a5 5 0 0 1 0 10z" fill="currentColor" />
      </>
    ),
    proposta: <path d="M7 1.5 12.5 7 7 12.5 1.5 7z" fill="none" stroke="currentColor" strokeWidth="2" />,
    vendida: <circle cx="7" cy="7" r="6" fill="currentColor" />,
    indisponivel: <path d="M2 12 12 2" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />,
  };
  return (
    <svg viewBox="0 0 14 14" className={classe} aria-hidden="true" focusable="false">
      {formas[situacao]}
    </svg>
  );
}

function valorOuAviso(valor: number | null): string {
  return valor === null ? "sem valor" : formatarReal(Number(valor));
}

type TextoDetalhe = { titulo: string; valores: { rotulo: string; valor: string }[]; notas: string[] };

// O mesmo texto serve ao balão na tela e ao aviso do leitor de tela.
function descreverUnidade(unidade: UnidadeMapa): TextoDetalhe {
  const valores = [
    { rotulo: "Valor hoje", valor: valorOuAviso(unidade.valor) },
    { rotulo: "Por m²", valor: valorOuAviso(unidade.valor_m2) },
  ];
  if (unidade.area_privativa !== null) {
    valores.push({ rotulo: "Área", valor: `${formatoMedida.format(Number(unidade.area_privativa))} m²` });
  }
  const notas = [unidade.origem_valor ? rotulosOrigemValor[unidade.origem_valor] : "Sem preço cadastrado."];
  if (unidade.origem_valor === "tabela" && unidade.indice) {
    const valorIndice = unidade.indice_valor === null ? "" : ` ${formatoMedida.format(Number(unidade.indice_valor))}`;
    const referencia = unidade.indice_referencia ? `, referência ${formatarData(unidade.indice_referencia)}` : "";
    const tabela = unidade.tabela ? `. Tabela de preço: ${unidade.tabela}` : "";
    notas.push(`${unidade.indice}${valorIndice}${referencia}${tabela}.`);
  }
  return { titulo: `${unidade.unidade}, ${rotulosSituacao[unidade.situacao].nome.toLowerCase()}`, valores, notas };
}

function fraseDetalhe(unidade: UnidadeMapa): string {
  const texto = descreverUnidade(unidade);
  const valores = texto.valores.map((item) => `${item.rotulo}: ${item.valor}`).join("; ");
  return `${texto.titulo}. ${valores}. ${texto.notas.join(" ")}`;
}

// Um balão só para a grade inteira, no fim do body e com posição fixa: dentro da moldura que rola para o lado
// ele seria cortado. A posição entra pelo CSSOM depois de abrir, que a CSP aceita; a largura é a mesma que
// calcularPosicaoBalao usa (256 px, ou a tela menos 8 px de cada lado). Aberto pelo mouse, deixa o ponteiro
// passar para as unidades de baixo; aberto por toque ou teclado, fica até fechar.
function BalaoUnidade({
  unidade,
  id,
  idBotao,
  fixado,
}: {
  unidade: UnidadeMapa;
  id: string;
  idBotao: string;
  fixado: boolean;
}) {
  const balao = useRef<HTMLDivElement>(null);
  const [posicao, setPosicao] = useState<PosicaoBalao | null>(null);
  const texto = descreverUnidade(unidade);

  useLayoutEffect(() => {
    function posicionar() {
      const botao = document.getElementById(idBotao);
      if (!botao || !balao.current) return;
      const retangulo = botao.getBoundingClientRect();
      const metadeDireita = retangulo.left + retangulo.width / 2 > window.innerWidth / 2;
      setPosicao(
        calcularPosicaoBalao(
          retangulo,
          balao.current.offsetHeight,
          { largura: window.innerWidth, altura: window.innerHeight },
          metadeDireita ? "direita" : "esquerda",
        ),
      );
    }
    posicionar();
    // Captura para ouvir também a rolagem lateral da grade, não só a da página.
    window.addEventListener("scroll", posicionar, true);
    window.addEventListener("resize", posicionar);
    return () => {
      window.removeEventListener("scroll", posicionar, true);
      window.removeEventListener("resize", posicionar);
    };
  }, [idBotao]);

  return createPortal(
    <div
      ref={balao}
      id={id}
      data-balao-unidade=""
      style={posicao ? { top: posicao.top, left: posicao.left } : { top: 0, left: 0, visibility: "hidden" }}
      className={`fixed z-50 w-64 max-w-[calc(100vw-1rem)] rounded-lg border border-borda bg-superficie p-3 text-left text-[13px] leading-snug font-normal text-texto shadow-lg print:hidden ${
        fixado ? "" : "pointer-events-none"
      }`}
    >
      <p className="font-semibold">{texto.titulo}</p>
      <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
        {texto.valores.map((item) => (
          <div key={item.rotulo} className="contents">
            <dt className="text-suave">{item.rotulo}</dt>
            <dd className="text-right tabular-nums">{item.valor}</dd>
          </div>
        ))}
      </dl>
      {texto.notas.map((nota, indice) => (
        <p key={nota} className={`text-suave ${indice === 0 ? "mt-1.5" : ""}`}>
          {nota}
        </p>
      ))}
    </div>,
    document.body,
  );
}

type AcoesCelula = {
  aoAlternar: (unidadeId: number) => void;
  aoEntrar: (unidadeId: number) => void;
  aoSair: (unidadeId: number) => void;
  aoPerderFoco: (unidadeId: number) => void;
};

// Na grade a tipologia já está no título da seção, então a célula mostra só andar e posição;
// o leitor de tela recebe o nome inteiro. Com memo, abrir ou fechar um detalhe redesenha só as células
// que mudaram, não as centenas da obra.
const CelulaUnidade = memo(function CelulaUnidade({
  unidade,
  rotuloVisivel,
  idBotao,
  idBalao,
  aberta,
  nomeQuebra = false,
  acoes,
}: {
  unidade: UnidadeMapa;
  rotuloVisivel: string;
  idBotao: string;
  idBalao: string;
  aberta: boolean;
  nomeQuebra?: boolean;
  acoes: AcoesCelula;
}) {
  const rotulo = rotulosSituacao[unidade.situacao];
  const id = unidade.unidade_id;
  return (
    <button
      type="button"
      id={idBotao}
      data-celula-unidade=""
      aria-expanded={aberta}
      aria-controls={aberta ? idBalao : undefined}
      onClick={() => acoes.aoAlternar(id)}
      onBlur={(evento) => {
        // Foco que foi para outro controle fecha; clique em área sem foco fica por conta do toque fora.
        if (evento.relatedTarget) acoes.aoPerderFoco(id);
      }}
      onPointerEnter={(evento) => {
        if (evento.pointerType === "mouse") acoes.aoEntrar(id);
      }}
      onPointerLeave={(evento) => {
        if (evento.pointerType === "mouse") acoes.aoSair(id);
      }}
      className={`flex min-h-12 w-full min-w-16 cursor-pointer flex-col justify-center gap-0.5 rounded-md border-l-4 px-1 py-1 text-left hover:brightness-95 aria-expanded:ring-2 aria-expanded:ring-texto ${estiloSituacao[unidade.situacao].fundo}`}
    >
      <span className={`text-[13px] font-semibold tabular-nums ${nomeQuebra ? "break-words" : "whitespace-nowrap"}`}>
        <span aria-hidden="true">{rotuloVisivel}</span>
        <span className="sr-only">{unidade.unidade}</span>
      </span>
      <span className="flex items-center gap-0.5 text-[12px] whitespace-nowrap">
        <IconeSituacao situacao={unidade.situacao} />
        <span aria-hidden="true">{rotulo.abreviado}</span>
        <span className="sr-only">{rotulo.nome}</span>
      </span>
    </button>
  );
});

// A legenda é o filtro: cada situação liga ou desliga no clique, e nenhuma ligada mostra todas.
// São links com o filtro na URL, então funciona sem JavaScript e o endereço pode ser guardado.
function FiltroSituacao({
  base,
  filtro,
  totais,
}: {
  base: string;
  filtro: SituacaoUnidade[];
  totais: Record<SituacaoUnidade, number>;
}) {
  const classeOpcao =
    "flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-sm focus-visible:outline-3 focus-visible:outline-destaque";
  return (
    <nav aria-label="Filtrar unidades por situação" className="flex flex-col gap-2">
      <p className="text-sm font-medium">Mostrar</p>
      <ul className="flex flex-wrap gap-2">
        <li>
          <Link
            href={base}
            aria-current={filtro.length === 0 ? "true" : undefined}
            className={`${classeOpcao} ${filtro.length === 0 ? "border-menu bg-menu text-menu-texto" : "border-borda bg-superficie hover:border-texto"}`}
          >
            Todas
          </Link>
        </li>
        {situacoesUnidade.map((situacao) => {
          const ligada = filtro.includes(situacao);
          return (
            <li key={situacao}>
              <Link
                href={enderecoFiltroSituacao(base, filtro, situacao)}
                aria-current={ligada ? "true" : undefined}
                className={`${classeOpcao} ${ligada ? "border-menu bg-menu text-menu-texto" : "border-borda bg-superficie hover:border-texto"}`}
              >
                <span className={ligada ? "rounded-full bg-superficie p-0.5" : undefined}>
                  <IconeSituacao situacao={situacao} />
                </span>
                {rotulosSituacao[situacao].nome}
                <span className="tabular-nums">{totais[situacao]}</span>
                {ligada && <span className="sr-only">, filtro ligado</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function TotaisObra({
  totais,
  vgv,
  semValor,
}: {
  totais: Record<SituacaoUnidade, number>;
  vgv: ValoresVgv | null;
  semValor: UnidadesSemValor;
}) {
  return (
    <section
      aria-labelledby="titulo-totais"
      className="flex flex-col gap-4 secao xl:sticky xl:top-6"
    >
      <h2 id="titulo-totais" className="font-serif text-xl font-semibold">
        Totais da obra
      </h2>
      {vgv ? <IndicadorVgv valores={vgv} semValor={semValor} /> : <p className="text-sm text-suave">VGV sem valor para esta obra.</p>}
      <dl className="grid grid-cols-1 gap-x-8 gap-y-1.5 border-t border-borda pt-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-1">
        {situacoesUnidade.map((situacao) => (
          <div key={situacao} className="flex items-center justify-between gap-3">
            <dt className="flex items-center gap-1.5 text-sm text-suave">
              <IconeSituacao situacao={situacao} />
              {rotulosSituacao[situacao].nome}
            </dt>
            <dd className="text-lg font-semibold tabular-nums">{totais[situacao]}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-suave">
        O VGV soma as vendidas pelo valor do contrato e o estoque (disponíveis, reservadas e em proposta) pelo valor
        de hoje. Fora de venda não entra.
      </p>
    </section>
  );
}

// A coluna do andar fica presa à esquerda quando a grade rola. A sombra da cor do fundo cobre os 4 px de folga
// da moldura, por onde as células apareceriam ao passar por baixo.
const classeAndar =
  "sticky left-0 z-10 bg-fundo text-xs font-medium text-suave shadow-[-0.25rem_0_0_0_var(--color-fundo)]";

// No celular o rótulo do andar encolhe para o número, para quatro posições caberem em 360 px sem rolar.
function RotuloAndar({ andar }: { andar: number }) {
  if (andar === 0) return <>{rotuloAndar(andar)}</>;
  return (
    <>
      <span aria-hidden="true" className="sm:hidden">
        {andar}º
      </span>
      <span className="max-sm:sr-only">{rotuloAndar(andar)}</span>
    </>
  );
}

export function MapaUnidades({
  unidades,
  vgv,
  base,
  filtro,
  semValor,
}: {
  unidades: UnidadeMapa[];
  vgv: ValoresVgv | null;
  base: string;
  filtro: SituacaoUnidade[];
  semValor: UnidadesSemValor;
}) {
  const prefixo = useId();
  const idBalao = `${prefixo}-detalhe`;
  // fixada abriu por toque, clique ou teclado e fica até fechar; sobre é a unidade debaixo do mouse.
  const [fixada, setFixada] = useState<number | null>(null);
  const [sobre, setSobre] = useState<number | null>(null);

  // O(u log u) para montar a grade e O(u) para o dicionário, uma vez por carga; u fica na casa de centenas.
  const grade = useMemo(() => montarGrade(unidades), [unidades]);
  const visiveis = useMemo(() => filtrarGrade(grade, filtro), [grade, filtro]);
  const porId = useMemo(() => new Map(unidades.map((unidade) => [unidade.unidade_id, unidade])), [unidades]);

  const fechar = useCallback(() => {
    setFixada(null);
    setSobre(null);
  }, []);

  const acoes = useMemo<AcoesCelula>(
    () => ({
      aoAlternar: (unidadeId) => {
        setFixada((atual) => (atual === unidadeId ? null : unidadeId));
        setSobre(null);
      },
      aoEntrar: (unidadeId) => setSobre(unidadeId),
      aoSair: (unidadeId) => setSobre((atual) => (atual === unidadeId ? null : atual)),
      aoPerderFoco: (unidadeId) => setFixada((atual) => (atual === unidadeId ? null : atual)),
    }),
    [],
  );

  const temDetalheAberto = fixada !== null || sobre !== null;
  useEffect(() => {
    if (!temDetalheAberto) return;
    function aoPressionar(evento: PointerEvent) {
      const alvo = evento.target;
      if (alvo instanceof Element && alvo.closest("[data-celula-unidade], [data-balao-unidade]")) return;
      fechar();
    }
    function aoTeclar(evento: KeyboardEvent) {
      if (evento.key === "Escape") fechar();
    }
    document.addEventListener("pointerdown", aoPressionar);
    document.addEventListener("keydown", aoTeclar);
    return () => {
      document.removeEventListener("pointerdown", aoPressionar);
      document.removeEventListener("keydown", aoTeclar);
    };
  }, [temDetalheAberto, fechar]);

  const idAberta = sobre ?? fixada;
  const unidadeAberta = idAberta === null ? undefined : porId.get(idAberta);
  const unidadeFixada = fixada === null ? undefined : porId.get(fixada);
  const idBotao = (unidadeId: number) => `${prefixo}-unidade-${unidadeId}`;

  // Em tela larga os totais ficam ao lado da grade e acompanham a rolagem, no lugar da faixa vazia à direita.
  return (
    <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,56rem)_minmax(20rem,26rem)] xl:items-start">
      <div className="flex min-w-0 flex-col gap-6">
        <FiltroSituacao base={base} filtro={filtro} totais={grade.totais} />
        <p className="text-sm text-suave" aria-live="polite">
          {filtro.length > 0 && `${visiveis.exibidas} de ${unidades.length} unidades no filtro. `}
          Toque ou passe o mouse sobre uma unidade para ver o valor de hoje e de onde ele vem. No teclado, Enter abre
          e Esc fecha.
        </p>
        <p role="status" className="sr-only">
          {unidadeFixada ? fraseDetalhe(unidadeFixada) : ""}
        </p>

        {visiveis.exibidas === 0 && <p>Nenhuma unidade nesta situação.</p>}

        {visiveis.blocos.map((bloco) => (
          <section key={bloco.tipologia} className="flex flex-col gap-2">
            <h2 className="font-serif text-xl font-semibold">Tipologia {bloco.tipologia}</h2>
            {/* Com muitas posições por andar a grade rola para o lado dentro da moldura, com o andar preso à
                esquerda. A folga de 4 px deixa o anel de foco das células da borda inteiro, e a posição relativa
                prende na moldura os textos de leitor de tela, que senão alargariam a página. */}
            <div className="relative -m-1 max-w-3xl overflow-x-auto p-1 xl:max-w-none">
              <table className="w-full border-separate border-spacing-0 text-left">
                <caption className="sr-only">
                  Unidades da tipologia {bloco.tipologia} por andar e posição, com a situação de cada uma
                </caption>
                <thead>
                  <tr>
                    <th scope="col" className={`${classeAndar} sm:w-[4.5rem]`}>
                      <span className="sr-only">Andar</span>
                    </th>
                    {bloco.posicoes.map((posicao) => (
                      <th key={posicao} scope="col" className="px-0.5 pb-1 text-xs font-medium text-suave">
                        <span className="sr-only">Posição </span>
                        {String(posicao).padStart(2, "0")}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {bloco.andares.map((linha) => (
                    <tr key={linha.andar}>
                      <th scope="row" className={`${classeAndar} pr-1 whitespace-nowrap`}>
                        <RotuloAndar andar={linha.andar} />
                      </th>
                      {linha.celulas.map((unidade, indice) =>
                        typeof unidade === "object" ? (
                          <td key={unidade.unidade_id} className="p-0.5">
                            <CelulaUnidade
                              unidade={unidade}
                              rotuloVisivel={`${String(linha.andar).padStart(2, "0")}${String(bloco.posicoes[indice]).padStart(2, "0")}`}
                              idBotao={idBotao(unidade.unidade_id)}
                              idBalao={idBalao}
                              aberta={fixada === unidade.unidade_id}
                              acoes={acoes}
                            />
                          </td>
                        ) : (
                          <td key={`${unidade}-${bloco.posicoes[indice]}`} className="p-0.5">
                            {unidade === "fora_do_filtro" ? (
                              <div className="min-h-12 min-w-16 rounded-md border border-dashed border-borda">
                                <span className="sr-only">Fora do filtro</span>
                              </div>
                            ) : (
                              <span className="sr-only">Sem unidade</span>
                            )}
                          </td>
                        ),
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}

        {visiveis.foraDoPadrao.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="font-serif text-xl font-semibold">Outras unidades</h2>
            <p className="text-sm text-suave">Unidades cujo nome não segue o padrão tipologia, andar e posição.</p>
            <ul className="grid max-w-3xl grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-1 xl:max-w-none">
              {visiveis.foraDoPadrao.map((unidade) => (
                <li key={unidade.unidade_id}>
                  <CelulaUnidade
                    unidade={unidade}
                    rotuloVisivel={unidade.unidade}
                    idBotao={idBotao(unidade.unidade_id)}
                    idBalao={idBalao}
                    aberta={fixada === unidade.unidade_id}
                    nomeQuebra
                    acoes={acoes}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <TotaisObra totais={grade.totais} vgv={vgv} semValor={semValor} />

      {unidadeAberta && (
        <BalaoUnidade
          key={unidadeAberta.unidade_id}
          unidade={unidadeAberta}
          id={idBalao}
          idBotao={idBotao(unidadeAberta.unidade_id)}
          fixado={fixada === unidadeAberta.unidade_id}
        />
      )}
    </div>
  );
}
