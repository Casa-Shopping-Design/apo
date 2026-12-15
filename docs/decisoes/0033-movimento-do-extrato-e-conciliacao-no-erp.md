# 0033 Movimento do extrato e conciliação no ERP

**Contexto.** O plano de conciliação bancária (docs/planejamento/conciliacao-bancaria.md) começa por uma fase 0 que usa só o ERP e não depende do banco. O extrato que o caixa diário já lê traz, em cada movimento, a data em que o financeiro conciliou no ERP, o título e a parcela. A 0082 somava tudo por dia e jogava esse detalhe fora. Antes de ler o banco, o cliente já ganha ao saber quanto do extrato está sem conciliação no próprio ERP e há quanto tempo.

**Decisão.** O extrato passa a ser gravado movimento a movimento em `staging.movimento_extrato`, e o caixa diário é somado a partir dele.

Tabela. Uma linha por movimento com empresa, dia, valor, sentido, categoria (movimento, transferência ou ajuste), nome da operação, origem, título, parcela e data de conciliação. Não entram o histórico, o número do documento nem a conta. A pessoa acha o lançamento no ERP pelo número do movimento ou pelo título. A leitura do payload é a mesma da 0082, com uma diferença: movimento sem id numérico fica de fora, porque não tem chave. Na demo as duas versões dão o mesmo caixa diário, dia a dia.

Telas. No `/caixa`, o quadro "Conciliado no ERP?" mostra por empresa a parte conciliada dos últimos 90 dias e os movimentos sem data de conciliação, separados por idade (até 7, 8 a 30, 31 a 90 e mais de 90 dias). Cada número leva a `/caixa/sem-conciliacao`, uma lista paginada de 100 em 100, do mais antigo para o mais novo, com filtro por empresa e por idade. O acesso é o mesmo do caixa diário.

Nome. A lista se chama "sem conciliação", não "pendência". O extrato não diz a conta do movimento, então ela pode trazer conta que o cliente nunca concilia, como o caixa físico. A tela avisa isso.

Sondagem. `python scripts/sondar_origem.py --plano contas` conta as contas-correntes por banco, tipo, empresa e situação, e confere se o extrato filtra por conta. Número de conta e agência ficam só na memória do script: não vão para a tela nem para dados/brutos.

**Consequências.**

- A recarga apaga e regrava as duas tabelas do tenant na mesma transação. O volume da carga real (cerca de 2.750 movimentos em 90 dias no cliente piloto) cabe com folga.
- A idade conta do dia de hoje em São Paulo. Com o extrato parado, as pendências envelhecem sem movimento novo; a tela mostra até que dia o extrato foi lido.
- A 0083 recarrega o extrato de todos os tenants ao ser aplicada, para o quadro não ficar vazio até a próxima carga. Antes dela, nada quebra: o caixa diário segue pela função da 0082.
- A sondagem de contas gasta uma chamada por conta, até 20 por padrão (`--max-contas`). Acima disso só a contagem por conta vale, e a soma não prova o filtro.
- Nenhum dado do banco entra nesta fase. A exceção à regra de dado bancário continua para decidir antes da fase 1.

**Pendente.**

- Rodar a sondagem de contas na API do cliente. Se o extrato filtrar por conta, a carga pode gravar a conta como chave opaca e a lista sai do aviso sobre caixa físico.
