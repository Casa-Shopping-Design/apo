# Caixa e realizado contábil

Plano das mudanças pedidas pelo Braga na reunião de 25/11/2026: separar caixa, financeiro e econômico, tirar todo o realizado da DRE da contabilidade e avisar quando surgir conta nova sem classificação. O plano completo, com o mapa do código e a revisão, fica fora do git em `negocio/reunioes/25-11/`, porque cita saldos reais do cliente.

## O que a API mostrou

- Lançamentos (`accountancy/entries`) e plano de contas (`accountancy/accounts`) dão 403 para o usuário de API do cliente piloto.
- O balancete (`trial-balance`) devolve o plano inteiro numa chamada: código reduzido, código contábil, nome, tipo, grupo, débito, crédito e saldo.
- No balancete de um mês, as contas de balanço trazem o acumulado. As de resultado zeram todo mês, porque o cliente apura o resultado mensalmente. A DRE acumulada sai de outra chamada, do início contábil até a competência, sem zeramento.
- O nível da conta é o tamanho do código contábil: 1, 3, 5 e 8 caracteres nas sintéticas e 13 nas analíticas.
- A data de cadastro de conta no ERP não serve para achar conta nova: por costume, a equipe preenche sempre 01/01 do ano.
- O nome das contas do disponível traz banco, agência e número de conta.

## Ondas

| Onda | Pacotes | Situação |
|---|---|---|
| 0 | P0 conferências | API feita; leituras nos bancos hospedados esperam o João |
| 1 | P1 máscara (0061), P2 carga do acumulado, P3 plano de contas e conta nova (0062), P4 vínculo contábil da obra (0063), P5 porte da DRE (0064) | P1 a P4 neste branch, sem commit; P5 em worktree à parte |
| 2 | P6 DRE pela contabilidade da empresa, P7 caixa da empresa (0066) | Espera só o Braga, nos itens 2 e 5 |
| 3 | P8 nomes de caixa no banco (0067), P10b Empresas e Carga, P11 fim da carga real | Espera decisões e o subdomínio (0060) |
| 4 | P9 painel, assistente e e-mail com os nomes novos | Espera a onda 3 |
| 5 | P10a visão geral por empresa | Espera a onda 4 |

## Onda 1

- P1, decisão 0026. Nome de conta com três ou mais dígitos seguidos tem todos os dígitos trocados por asterisco no carregador, antes do hash (`scripts/mascara_nome_conta.py`, chamado por `campos_permitidos.filtrar`). A 0061 limpa raw e `staging.plano_conta` e põe um gatilho como segunda barreira.
- P2, decisão 0027. Tarefa `trial-balance-acumulado` na frente fixa do plano, depois de `companies`: uma chamada por empresa, do início contábil (`ORIGEM_INICIO_CONTABIL`, padrão 2020-01-01) até a competência (`app.empresa.competencia_fechada` ou o fim do mês anterior). Conta nova no acumulado faz o histórico mensal reler desde janeiro. A soma das analíticas é conferida contra o nível 1, com aviso sem valor.
- P3, decisão 0028. `staging.saldo_contabil_empresa_acumulado`, nível e grupo no plano de contas, `vista_em` para conta nova, `marts.competencia_contabil`, `marts.contas_a_classificar`, balancete por nível (mensal e acumulado) e cobertura do balancete.
- P4, decisão 0029. A empresa da obra vem de `cost-centers.idCompany`. A tabela `app.vinculo_contabil_obra` liga obra à empresa cujo balancete vale para ela. A derivação só acontece quando a empresa tem uma obra só; no cliente piloto a SCP tem duas (obra e incorporação), então o vínculo é escolha explícita.
- P5, decisão 0030. Commit a3f0712 portado como 0064, com a linha `custo_unidade_vendida` renomeada para `custo_por_venda` e a regra de cálculo intacta. Fica num worktree à parte e só entra junto com o P6.

Conferido em 27/11:

- Suíte Python inteira: 373 testes, todos passando.
- pgTAP num banco descartável com as migrations de 0001 a 0063: 49 de 50 arquivos passam, entre eles os três novos. O que falta é `auditoria_tela_sessoes.sql`, que precisa da coluna `email_confirmed_at` do Auth completo, e a imagem crua do Postgres não tem. Rodar `supabase test db` no CI.
- vitest do painel: 872 testes passando.
- Nas três migrations novas: RLS ligado e forçado nas duas tabelas, views com `security_invoker`, funções com `search_path` vazio e `revoke`, nenhum `using (true)`, nenhum `user_metadata`. Nenhum valor do cliente em arquivo versionado.

Ordem para banco hospedado: 0060 (subdomínio) antes da 0061. A 0064 não vai para banco antes do P6.

## Decisões assumidas na onda 1

São os itens 1, 3, 4, 14, 15, 18 e 19 do plano. Dá para desfazer todos.

- Testes com a estrutura do plano do cliente e valores inventados.
- Competência é a última lida, limitada pelo mês fechado quando preenchido, e aparece com a data da leitura.
- Máscara no carregador, limpeza do que já foi gravado e gatilho.
- Vínculo da obra com a empresa por escolha explícita, derivado só quando a empresa tem uma obra.
- Empresa da obra pelo centro de custo.
- Conta nova pelo código reduzido, com aviso que não trava a carga.
- Catálogo de linhas no modelo da Moradas (0065, decisão 0031), único e global, no lugar do catálogo do Spot. O Fontes e Usos sai e a DFC assume a tela, o assistente e a conferência. O balancete por nível continua como tela.

## Decisões do João

Respostas aceitas pelo João em 01/12/2026.

1. O caixa sai do disponível da empresa, na linha "Caixa e Equivalentes de Caixa" do catálogo novo, na competência contábil. É a fonte única para a visão geral, Empresas, o assistente e o e-mail.
2. Geração de caixa é recebido menos pago, com sinal, e o maior déficit aparece com o mês. Falta perguntar ao Braga se o "produzi 10, recebi 5" compara custo incorrido ou pago.
3. As colunas são renomeadas numa migration só, agora a 0067, aplicada junto com o deploy nos dois bancos.
4. Sai o cartão Resultado projetado da visão geral; entram a margem do estudo e a margem na tendência.
5. O distrato fica na receita líquida da DRE societária, como no modelo da Moradas, e fora das linhas da DRE de viabilidade, numa conferência com o valor. Falta o Braga confirmar o custo apropriado repartido por natureza na proporção do incorrido e dizer se as devoluções do balancete eram distratos.
6. Obra e incorporação do mesmo empreendimento não se fundem. O vínculo contábil da 0063 resolve.
7. A visão geral fica agrupada por empresa nesta rodada.
8. As leituras nos bancos hospedados estão autorizadas, só leitura, e quem faz é a sessão principal.
9. Não se pede ao cliente lançamento nem plano de contas: o balancete basta.
10. A 0060 (endereço por cliente) entra antes da 0061 a 0063 em banco hospedado.
11. Ler uma amostra de `accountNumber` em `accounts-balances`. Se for conta bancária, a tarefa sai e os registros são apagados.
12. Na classificação da Verg, a sintética é o padrão. A analítica só ganha mapa próprio onde o modelo da Moradas separa as filhas em linhas diferentes.

## Para a revisão do Fable

- 0061: o `update` em raw mantém o hash antigo, então a carga seguinte troca cada versão uma vez. Conferir no banco real que não sobram duas linhas por chave. Conferir também que nenhum caminho grava balancete em raw sem passar por `filtrar`.
- 0062: a regra de `situacao` em `marts.contas_a_classificar`, o limite de `marts.competencia_contabil` e o bloco do acumulado em `staging.recarregar_contabil`.
- 0063: a política de leitura com obra permitida OU empresa permitida. Quem lê a empresa vê o identificador da obra ligada, mesmo sem ver a obra. Conferir também a ordem das checagens em `app.gravar_vinculo_contabil_obra` e se `app.sincronizar_centros_custo` repete a regra da 0036.
- P2: o limite da competência pelo fim do mês anterior, a releitura desde janeiro quando aparece conta nova e a leitura de `competencia_fechada` pelo `information_schema`.
- 0064 (P5): as sete ocorrências de `custo_por_venda` e a fusão automática em `painel/lib/mensagens.ts`.
- 0065: o bloco da DFC escolhido para cada linha que a aba DFC da planilha deixa de fora, a tradução dos ids antigos e os sinais do balanço e da DFC em `marts.saldo_linha_mensal`.
