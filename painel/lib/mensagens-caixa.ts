// Textos da tela de caixa diário. Nunca repassar a mensagem crua do banco.
export const mensagensCaixa = {
  restrita: "O seu perfil não abre o caixa diário. Peça ao diretor da construtora para liberar.",
  indisponivel: "Não foi possível carregar o caixa agora. Recarregue a página em alguns minutos.",
  semExtrato: "O extrato do ERP ainda não foi carregado por empresa. O caixa aparece aqui depois da próxima carga.",
  periodoVazio: "O extrato carregado não cobre este período. Escolha outras datas.",
  periodoAjustado: "O período máximo é de 12 meses. A tela mostra os últimos 12 meses até a data final.",
  semSaldo: "Sem balancete para saber de que saldo partir, a tela mostra só a variação.",
  saldoParcial: "O saldo soma só as empresas que têm balancete; a variação soma todas.",
  semConferencia: "Ainda não há mês inteiro de extrato para comparar com a contabilidade.",
  conferenciaIndisponivel: "Não foi possível carregar a conferência agora. Recarregue a página em alguns minutos.",
  conciliacaoIndisponivel: "Não foi possível carregar a conciliação agora. Recarregue a página em alguns minutos.",
  pendenciasIndisponiveis: "Não foi possível carregar a lista agora. Recarregue a página em alguns minutos.",
  conciliacaoSemExtrato: "O extrato ainda não foi lido movimento a movimento. O quadro aparece depois da próxima carga.",
  semPendencias: "Nenhum movimento sem conciliação neste filtro.",
  paginaVazia: "Esta página não tem movimentos. Volte para a primeira.",
  avisoContas:
    "O extrato do ERP não diz a conta do movimento. A lista pode trazer conta que o financeiro não concilia, como o caixa físico.",
} as const;
