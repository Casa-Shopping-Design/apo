# 0032 Caixa diário pelo extrato do ERP

**Contexto.** Na reunião de 10/12 o Braga definiu geração de caixa como a variação do saldo em bancos de um dia para o outro, com acumulado em período livre, maior alta, maior queda e um gráfico para a TV do dono. O painel só tinha o fluxo por competência mensal. O ERP oferece três fontes: o Bulk de movimento bancário, contratado à parte; o saldo por conta em uma data, que pede uma chamada por dia; e o extrato das contas, que vem pela REST, é paginado e a carga já lia. Faltava a empresa: a resposta do extrato não diz de qual empresa é o movimento, só aceita `companyId` como filtro.

**Decisão.** O caixa diário sai do extrato, lido uma vez por empresa, e é conferido todo mês contra a contabilidade.

Carga. O extrato é pedido com `companyId`, empresa por empresa, e o carregador grava esse código no registro. Na noite comum lê de sete dias antes da última carga até hoje; no histórico, mês a mês, com ponto de retomada. Ele passa à frente do balancete e dos títulos, para caber na cota diária. O que foi lido antes sem empresa é relido uma vez. Se o mesmo movimento voltar para duas empresas, a API não filtrou: o registro fica sem empresa, a carga avisa e o caixa diário não o usa.

Variação. Entradas menos saídas, mais transferências, mais ajustes. Transferência entre contas da mesma empresa se anula no dia; entre empresas, aparece na visão de cada uma e some na soma das duas. Inicialização de saldo de conta muda o saldo sem dinheiro entrar, então fica em `ajustes`, dentro da variação e visível na tela. Realocação de estoque (origem GE) não passa por conta e fica de fora.

Saldo. O extrato não traz saldo. O do dia parte do disponível no balancete (grupo 1.1.1) no fim do último mês em que extrato e contabilidade conferem, e anda com os movimentos. Sem mês que confira, parte do último contabilizado e a tela diz que é aproximado. Empresa sem balancete tem variação e não tem saldo.

Tela. `/caixa`, com o mesmo acesso de Empresas. Os períodos contam do último dia lido, porque até hoje a linha parada pareceria caixa sem movimento. O limite é de 366 dias, abaixo das 1000 linhas do PostgREST.

**Consequências.**

- O número vale para o que foi lançado no ERP. Banco não lançado não aparece, e a tela mostra a parte conciliada.
- A 0082 vai para o banco antes do carregador novo. Sem ela, a recarga falha ao chamar `staging.recarregar_caixa_diario`.
- O cartão "Geração de caixa" da visão da obra continua com a conta antiga. Os dois nomes juntos confundem, e a troca depende da conversa de 17/12.
- Cada empresa a mais custa pelo menos uma chamada por noite.
- `staging.caixa_diario` é apagada e regravada a cada recarga do tenant, na mesma transação.

**Pendente.**

- Provar na API do cliente que `companyId` filtra o extrato: `python scripts/sondar_origem.py --plano extrato`.
- Ver por empresa, depois da primeira carga, os meses em que o extrato e o disponível diferem.
- Confirmar com o Braga se aplicação financeira e a inicialização de saldo entram na geração de caixa.
