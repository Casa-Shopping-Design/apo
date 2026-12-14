"use client";

import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { DiaCaixa } from "@/lib/caixa";
import { cores } from "@/lib/cores-grafico";
import { formatarData, formatarReal, formatarRealCompacto } from "@/lib/formatar";
import { useNoNavegador } from "@/lib/no-navegador";

const eixo = {
  tick: { fill: cores.suave, fontSize: 12 },
  tickLine: false,
  axisLine: { stroke: cores.borda },
};
const margem = { top: 8, right: 8, bottom: 0, left: 8 };

// "2026-09-05" vira "05/09"; o ano está no período escrito acima do gráfico e na dica.
function formatarDiaCurto(dia: string): string {
  return formatarData(dia).slice(0, 5);
}

function formatarDica(valor: unknown, nome: unknown): [string, string] {
  return [typeof valor === "number" ? formatarReal(valor) : "sem dado", String(nome)];
}

// sr-only vai num div porque a tabela ignora a largura de 1px e vazaria para o lado em tela estreita.
function TabelaEquivalente({ dias, comSaldo }: { dias: DiaCaixa[]; comSaldo: boolean }) {
  return (
    <div className="sr-only">
      <table>
        <caption>Caixa por dia, só os dias com movimento</caption>
        <thead>
          <tr>
            <th scope="col">Dia</th>
            <th scope="col">Entradas</th>
            <th scope="col">Saídas</th>
            <th scope="col">Variação do dia</th>
            <th scope="col">{comSaldo ? "Saldo" : "Variação acumulada"}</th>
          </tr>
        </thead>
        <tbody>
          {dias
            .filter((dia) => dia.movimentos > 0)
            .map((dia) => (
              <tr key={dia.dia}>
                <th scope="row">{formatarData(dia.dia)}</th>
                <td>{formatarReal(dia.entradas)}</td>
                <td>{formatarReal(dia.saidas)}</td>
                <td>{formatarReal(dia.variacao)}</td>
                <td>{formatarReal(dia.saldo ?? dia.acumulado)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}

// Saldo em cima e variação do dia embaixo, com o mesmo eixo de dias: são grandezas diferentes e cada uma tem a
// sua escala. Sem saldo conhecido, a linha de cima mostra a variação acumulada no período.
export function GraficoCaixa({ dias, comSaldo }: { dias: DiaCaixa[]; comSaldo: boolean }) {
  const noNavegador = useNoNavegador();
  const rotuloLinha = comSaldo ? "Saldo no fim do dia" : "Variação acumulada no período";

  return (
    <div className="flex flex-col gap-4">
      <div aria-hidden="true" className="flex flex-col gap-2">
        <p className="text-sm font-medium text-texto">{rotuloLinha}</p>
        <div className="h-[260px] w-full">
          {noNavegador && (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={dias} syncId="caixa" accessibilityLayer={false} margin={margem}>
                <CartesianGrid vertical={false} stroke={cores.borda} strokeWidth={1} />
                {/* Escala em faixas, a mesma das barras, para o dia da linha cair em cima da barra do mesmo dia. */}
                <XAxis dataKey="dia" scale="band" tickFormatter={formatarDiaCurto} minTickGap={32} {...eixo} />
                <YAxis domain={["auto", "auto"]} tickFormatter={formatarRealCompacto} width={80} {...eixo} />
                <Tooltip
                  formatter={formatarDica}
                  labelFormatter={(rotulo) => formatarData(String(rotulo))}
                  cursor={{ stroke: cores.suave, strokeWidth: 1 }}
                />
                <ReferenceLine y={0} stroke={cores.suave} strokeWidth={1} />
                <Line
                  dataKey={comSaldo ? "saldo" : "acumulado"}
                  name={rotuloLinha}
                  type="stepAfter"
                  stroke={cores.menu}
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4, fill: cores.menu, stroke: cores.superficie, strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 text-sm text-texto">
          <p className="font-medium">Variação do dia</p>
          <ul className="flex flex-wrap gap-x-5 gap-y-2">
            {[
              { rotulo: "Caixa subiu", cor: cores.entrada },
              { rotulo: "Caixa caiu", cor: cores.saida },
            ].map((item) => (
              <li key={item.rotulo} className="flex items-center gap-2">
                <svg width="14" height="14" focusable="false">
                  <rect width="14" height="14" rx="3" fill={item.cor} />
                </svg>
                {item.rotulo}
              </li>
            ))}
          </ul>
        </div>
        <div className="h-[200px] w-full">
          {noNavegador && (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dias} syncId="caixa" accessibilityLayer={false} margin={margem}>
                <CartesianGrid vertical={false} stroke={cores.borda} strokeWidth={1} />
                <XAxis dataKey="dia" tickFormatter={formatarDiaCurto} minTickGap={32} {...eixo} />
                <YAxis tickFormatter={formatarRealCompacto} width={80} {...eixo} />
                <Tooltip
                  formatter={formatarDica}
                  labelFormatter={(rotulo) => formatarData(String(rotulo))}
                  cursor={{ fill: cores.borda, fillOpacity: 0.6 }}
                />
                <ReferenceLine y={0} stroke={cores.suave} strokeWidth={1} />
                <Bar dataKey="variacao" name="Variação do dia" maxBarSize={24} isAnimationActive={false}>
                  {dias.map((dia) => (
                    <Cell key={dia.dia} fill={dia.variacao < 0 ? cores.saida : cores.entrada} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
      <TabelaEquivalente dias={dias} comSaldo={comSaldo} />
    </div>
  );
}
