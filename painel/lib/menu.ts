import { perfilConfiguraAssistente } from "./assistente-configuracao";
import { perfilVeCarga, perfilVeMonitor } from "./carga-pedido";
import { perfilVeConferencia } from "./consultas/resumo-origem";
import { perfilVeDre } from "./dre";
import { perfilVeEmpresas } from "./empresa";
import { perfilOperador } from "./supabase/nivel-acesso";
import { perfilVeAuditoria } from "./trilha-auditoria";
import { perfilVeUsuarios } from "./usuarios-cliente";

export type NomeIconeMenu =
  | "visao-geral"
  | "dre"
  | "obras"
  | "unidades"
  | "empresas"
  | "caixa"
  | "assistente"
  | "conferencia"
  | "carga"
  | "monitor"
  | "auditoria"
  | "usuarios";

export type ItemMenu = { rotulo: string; destino: string; icone: NomeIconeMenu };

export type GrupoMenu = { chave: string; titulo: string; itens: ItemMenu[] };

const itemVisaoGeral: ItemMenu = { rotulo: "Visão geral", destino: "/", icone: "visao-geral" };
const itemDre: ItemMenu = { rotulo: "DRE de viabilidade", destino: "/dre", icone: "dre" };
const itemObras: ItemMenu = { rotulo: "Obras", destino: "/obras", icone: "obras" };
const itemUnidades: ItemMenu = { rotulo: "Mapa de unidades", destino: "/unidades", icone: "unidades" };

const itemEmpresas: ItemMenu = { rotulo: "Empresas", destino: "/empresas", icone: "empresas" };
const itemCaixa: ItemMenu = { rotulo: "Caixa diário", destino: "/caixa", icone: "caixa" };
const itemAssistente: ItemMenu = { rotulo: "Assistente", destino: "/assistente", icone: "assistente" };
const itemConferencia: ItemMenu = { rotulo: "Conferência com o ERP", destino: "/conferencia", icone: "conferencia" };
const itemCarga: ItemMenu = { rotulo: "Carga", destino: "/carga", icone: "carga" };
const itemMonitor: ItemMenu = { rotulo: "Monitor", destino: "/monitor", icone: "monitor" };
const itemAuditoria: ItemMenu = { rotulo: "Auditoria", destino: "/auditoria", icone: "auditoria" };
const itemUsuarios: ItemMenu = { rotulo: "Usuários", destino: "/usuarios", icone: "usuarios" };
const itemConfiguracaoAssistente: ItemMenu = { rotulo: "Configurar assistente", destino: "/assistente/configuracao", icone: "assistente" };

function montarGrupos(perfil: string | null): GrupoMenu[] {
  if (perfil === perfilOperador) {
    return [{ chave: "administracao", titulo: "Administração", itens: [itemCarga, itemMonitor, itemAuditoria] }];
  }
  return [
    {
      chave: "obras",
      titulo: "Obras",
      itens: [itemVisaoGeral, ...(perfilVeDre(perfil) ? [itemDre] : []), itemObras, itemUnidades],
    },
    { chave: "contabilidade", titulo: "Contabilidade", itens: perfilVeEmpresas(perfil) ? [itemEmpresas, itemCaixa] : [] },
    {
      chave: "analise",
      titulo: "Análise",
      itens: [itemAssistente, ...(perfilVeConferencia(perfil) ? [itemConferencia] : [])],
    },
    {
      chave: "administracao",
      titulo: "Administração",
      itens: [
        ...(perfilVeCarga(perfil) ? [itemCarga] : []),
        ...(perfilVeMonitor(perfil) ? [itemMonitor] : []),
        ...(perfilVeAuditoria(perfil) ? [itemAuditoria] : []),
        ...(perfilVeUsuarios(perfil) ? [itemUsuarios] : []),
        ...(perfilConfiguraAssistente(perfil) ? [itemConfiguracaoAssistente] : []),
      ],
    },
  ];
}

// perfil é o código cru (diretor, financeiro, leitura, gerente_obra, comercial, operador). Esconder o item não
// protege a rota: cada tela confere o perfil de novo e o RLS filtra as linhas. O item some para quem a tela
// recusaria, pela mesma função que a tela usa. O operador da plataforma não lê dado de negócio, então para ele o
// menu tem só a carga, o monitor e a auditoria. Grupo sem item some.
export function gruposMenu(perfil: string | null): GrupoMenu[] {
  return montarGrupos(perfil).filter((grupo) => grupo.itens.length > 0);
}

// O mapa de uma obra mora em /obras/<id>/unidades, mas a tela é a do Mapa de unidades, que lista as obras.
const mapaDeUmaObra = /^\/obras\/[^/]+\/unidades(\/|$)/;

// A configuração mora dentro de /assistente, mas é item de Administração; a tela do assistente não acende junto.
const configuracaoAssistente = "/assistente/configuracao";

export function itemAtivo(caminho: string, destino: string): boolean {
  if (mapaDeUmaObra.test(caminho)) return destino === "/unidades";
  if (caminho === configuracaoAssistente || caminho.startsWith(`${configuracaoAssistente}/`)) return destino === configuracaoAssistente;
  return destino === "/" ? caminho === "/" : caminho === destino || caminho.startsWith(`${destino}/`);
}
