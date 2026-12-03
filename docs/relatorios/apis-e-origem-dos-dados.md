# APIs e origem dos dados do APO

Relatório de leitura do código em 02/12/2026, sobre a `main` no commit `e9f83a7`. Nada foi executado contra ERP ou banco hospedado: tudo o que está aqui vem de arquivos do repositório. O que não achei no código está marcado como "não encontrado no código". Nenhuma credencial, usuário de API ou e-mail aparece neste texto.

Duas coisas valem ler antes do resto, porque mudam o que se pode prometer ao cliente:

1. A DRE societária, o Balanço e a DFC da empresa leem só o balancete mensal. O balancete acumulado (tarefa `trial-balance-acumulado`) chega ao staging, mas nenhuma tela ou view de demonstrativo o consome ainda (seção 5).
2. O realizado contábil das oito linhas fora do orçamento na DRE de viabilidade só tem fonte na demo. No cliente real, essas linhas ficam `sem_fonte` (seção 4 e 5).

## 1. Visão geral do fluxo

O painel e o assistente nunca chamam o ERP de origem ao vivo (`CONTEXTO.md`). O caminho é sempre o mesmo:

1. **API.** `scripts/carregar_origem.py` (ERP de origem) e `scripts/carregar_crm.py` (CRM de vendas) leem a API do cliente com o usuário de API dele.
2. **`raw`.** Cada registro passa pela lista de campos permitidos (`scripts/campos_permitidos.py`), recebe um hash e grava em `raw.registro` com `endpoint` e `chave_origem`. Nome de comprador, nome de credor, CPF, renda e texto livre não entram (`scripts/campos_permitidos.py`, ADR 0005). Nome de conta contábil com três dígitos seguidos tem os dígitos trocados por asterisco antes do hash (ADR 0026, `scripts/mascara_nome_conta.py`, migration 0061).
3. **`staging`.** No fim da carga, `staging.recarregar` (0041), `staging.recarregar_financeiro_rest` (0040, só no caminho REST), `staging.recarregar_precos`, `staging.recarregar_complementos` (0019), `staging.recarregar_contabil` (0062) e `staging.recarregar_crm` (0018) apagam e refazem as tabelas do tenant a partir de `raw.registro`, cada uma sob trava consultiva por tenant (0041). É nessas funções que ficam os nomes de campo da API; trocar de ERP mexe só aqui e no carregador.
4. **`marts`.** Views `security_invoker` e funções que agregam o staging (por exemplo `marts.posicao_financeira_obra`, `marts.fluxo_caixa_mensal`). O RLS de quem consulta decide as linhas.
5. **Tela.** O painel Next.js lê as views com o JWT do usuário (`painel/lib/consultas/`). O assistente lê só as views do catálogo (`painel/lib/catalogo-views.ts`).

Frequência. João decidiu em 04/11 que não há carga diária (ADR 0023, atualização de 04/11; migration 0052). A agenda dispara nos dias 1 e 15 de cada mês, no `horario_carga` do cliente, e qualquer diretor ou financeiro pode pedir uma carga pelo botão em `/carga`, com teto de 6 pedidos manuais por dia (padrão de `teto_pedidos_manuais_dia`, migration 0044). O workflow `.github/workflows/carga_controlada.yml` roda um controlador a cada 15 minutos (`7,22,37,52`), só quando a variável `CARGA_CONTROLADA_ATIVA` é `true` ou por `workflow_dispatch`. O controlador (`scripts/controlar_cargas.py`) expira pedidos parados, cria os agendados, reserva até 3 cargas em paralelo e dispara uma carga por cliente, cada uma num GitHub Environment `cliente-<conta de origem>`. O botão nunca chama o GitHub; ele só grava o pedido em `app.carga_pedido` (`app.pedir_carga`, 0044). A carga da demo é outra: `.github/workflows/carga_noturna.yml` roda `carregar_demo.py` nos dias 1 e 15 às 02:17 de Brasília e não chama API nenhuma.

Carga incremental. A primeira carga de cada endpoint pega 400 dias para trás e o horizonte de vencimentos para frente. As seguintes usam a marca de `app.marca_carga` (0017): `changeStartDate` no a receber do Bulk, `modifiedAfter` nos contratos, `bills/by-change-date` nos títulos a pagar, sobreposição de alguns dias no extrato (`scripts/carregar_origem.py`, ADR 0005). O hash e a troca por chave evitam linha repetida. Webhooks do ERP e do CRM (`painel/app/api/origem/erp/route.ts`, `painel/app/api/origem/crm/[chave]/route.ts`) só gravam um aviso em `app.evento_origem`; o dado vem da API na carga seguinte.

Retomada. Quando a cota diária acaba, o que foi lido fica em raw e a carga seguinte continua do ponto: títulos a pagar por fatia de 200 com ponto em `app.carga_retomada` (0059, ADR 0025), parcelas a receber pelo que já tem grupo em raw, balancete por empresa e mês. A marca só avança no fim do ciclo.

Trava. Há quatro. Um índice único parcial impede dois pedidos abertos do mesmo tenant (0044). `concurrency` por tenant no workflow evita duas cargas juntas. A trava consultiva dentro de cada função de recarga do staging impede duas recargas do mesmo tenant ao mesmo tempo (0041). E o carregador limita as chamadas da execução ao menor valor entre a cota configurada e o que resta no dia (`app.consumo_requisicoes_dia`, 0044). Toda tentativa de chamada a API deixa uma linha em `app.requisicao_registro` sem corpo, cabeçalho nem query string (0044, 0053).

## 2. As APIs externas

### 2.1 ERP de origem, REST

Acesso. Basic com o usuário de API do cliente em `{base}/public/api/v1/`, ou OAuth em `{base}/group/v2/` (token por `POST group/v2/auth/token`). `ORIGEM_AUTENTICACAO` escolhe; o roteiro de cliente novo usa `basic` (`scripts/cliente_origem.py`, `docs/operacao/cliente-novo.md`). A credencial e a URL ficam no GitHub Environment de cada cliente, nunca no banco. Limites do cliente HTTP: 200 chamadas por minuto, cota diária de REST configurada por cliente (padrão 1000), 5 tentativas, e espera de `Retry-After` acima de 300 s conta como cota esgotada (`scripts/cliente_origem.py`, `app.origem_configuracao`, 0043 e 0044).

Por que o REST é a base: o Bulk só existe em pacote contratado à parte (ADR 0021, ADR 0005). Desde a sondagem de 11/10/2026 o caminho que vale para todo cliente é o REST, que `PLANO_SO_REST` em `scripts/carregar_origem.py` cobre inteiro.

Tarefas do plano comum (todo cliente, com ou sem Bulk, `PLANO_COMUM`):

| Rota REST | O que traz | `raw` (endpoint) | `staging` | Views de `marts` que usam | Telas e indicadores | Por que esta fonte |
|---|---|---|---|---|---|---|
| `cost-centers` | Centros de custo e a empresa (`idCompany`) | `cost-centers` | `app.centro_custo` (por `app.sincronizar_centros_custo`, 0043, 0057, 0063), `app.empresa` (0036) | quase todas, pela chave da obra; `marts.obra_empresa_contabil` (0063) | Lista de obras, agrupamento por empresa na Visão geral | É o cadastro de obra e o único lugar onde a empresa da obra aparece de forma estável (ADR 0029) |
| `enterprises` | Empreendimentos (nome, tipo, empresa, tipo de obra) | `enterprises` | `app.centro_custo` (nome e `tipo_origem`) | idem | Nome da obra em todas as telas | O tipo 1 ou 2 vira obra; 3 ou 4 só se tiver unidade ou contrato (ADR 0022, 0024, migration 0057) |
| `units` (com `additionalData=ALL`) | Unidade, situação, área, tipologia, valor sugerido, tabela de preço, entrega | `units` | `staging.unidade`, `staging.unidade_valor`, `staging.tabela_preco_unidade` | `marts.mapa_unidades`, `estoque_atual`, `estoque_obra`, `estoque_tipologia`, `vso_mensal`, `posicao_financeira_obra` (VGV e estoque) | Mapa de unidades, Estoque, VGV e estoque a vender na Visão geral e na obra, Simulação | É o único cadastro de unidade; sem `additionalData=ALL` a tabela de preço não vem (ADR 0020, `PARAMETROS_CADASTRO`) |
| `indexers` | Índice e valor por referência | `indexers` | `staging.indice_valor` | `marts.mapa_unidades` | Valor de tabela da unidade (quantidade indexada x índice do mês) | Preço em estoque depende do índice vigente (CONTEXTO.md, migration 0004) |
| `price-tables` | Tabela de preço, versão, vigência, unidades | `price-tables` | `staging.tabela_preco`, `staging.tabela_preco_unidade` | `marts.mapa_unidades` | Idem | Fonte da quantidade indexada por unidade |
| `sales-contracts` | Contratos de venda: situação, valor, data, unidade principal, `receivableBillId` | `sales-contracts` | `staging.contrato_venda` (0039, 0041); alimenta também a lista de títulos a receber | `marts.mapa_unidades` (valor do contrato), `vso_mensal`, `cobertura_orcamento_obra`, `posicao_financeira_obra`, `funil_vendas_mensal`, `repasse_obra` | VGV vendido, VSO, Vendas e repasse, Cobertura do orçamento | No caminho sem Bulk, é a única fonte de venda. Emitido conta como venda, cancelado como distrato, solicitado e autorizado ainda não (ADR 0020). Nome do comprador não é carregado |
| `companies` | Empresas (razão social, nome fantasia) | `companies` | `app.empresa` | `marts.empresa_resumo` e todos os demonstrativos | Empresas, agrupamento da Visão geral | Sem ela a recarga descarta o balancete da empresa (ADR 0027) |
| `trial-balance` (acumulado) | Balancete do início contábil ao fim da competência, sem zeramento | `trial-balance-acumulado` | `staging.saldo_contabil_empresa_acumulado`, `staging.plano_conta` (0062) | `marts.competencia_contabil`, `balancete_acumulado_por_nivel`, `contas_a_classificar` | Só a lista de contas a classificar chega à tela (`painel/lib/consultas/mapa-contas.ts`) | A DRE acumulada não sai do mês isolado, porque o cliente apura o resultado todo mês (ADR 0027). Ver lacuna 5.1 |
| `real-estate-map` | Mapa imobiliário mensal por obra: VGV, POC, receita e custo apropriados, recebido, custo incorrido | `real-estate-map` | `staging.mapa_imobiliario_mensal` (0019) | `marts.dre_viabilidade`, `dre_resumo_obra`, `dre_resumo_carteira`, `imposto_obra`, `conferencia_origem` | POC e apropriado da DRE de viabilidade, Imposto, Conferência | É o número do ERP para receita e custo apropriados ao resultado, que o painel compara com o dele (ADR 0016) |
| `building-projects/progress-logs` (e `/items`) | Medição física por obra, unidade construtiva e tarefa | `building-projects/progress-logs/items` | `staging.medicao_obra` | `marts.execucao_fisica_obra`, `alertas_obra`, `comparativo_obras` | Execução física, alerta "pago à frente do físico" | Única fonte do avanço físico |

Tarefas só do caminho REST (`PLANO_SO_REST`, migration 0040, ADR 0021):

| Rota REST | O que traz | `raw` | `staging` | Views de `marts` | Telas e indicadores | Por que esta fonte |
|---|---|---|---|---|---|---|
| `accounts-statements` | Extrato: pagamentos (Expense) e recebimentos (Income) | `accounts-statements` | `staging.pagamento`, `staging.recebimento` | `marts.fluxo_caixa_mensal`, `posicao_financeira_obra` | Pago, recebido, Geração de caixa, fluxo mensal | Sem Bulk, é o único jeito de saber o que foi pago e recebido, e quando |
| `bills` e `bills/by-change-date` | Cabeçalho do título a pagar | `bills` | `staging.titulo_pagar` | `fluxo_caixa_mensal`, `posicao_financeira_obra` | A pagar, vencido a pagar, Maior déficit de caixa | Título é a unidade do a pagar |
| `bills/{id}/installments` | Parcelas do título (vencimento, valor, situação) | `bills/installments` | `staging.titulo_pagar` (vencimento e saldo) | idem | idem | O cabeçalho não traz vencimento nem saldo (ADR 0021) |
| `bills/{id}/buildings-cost` | Rateio do título por obra, em percentual | `bills/buildings-cost` | `staging.rateio_titulo` | idem (a fração decide quanto de cada título cai em cada obra) | Pago e a pagar por obra | Sem rateio o título não tem obra; é a ligação entre título e obra (ADR 0002, 0021) |
| `accounts-receivable/receivable-bills/{id}/installments` | Parcelas a receber de um título | `receivable-bills/installments` | `staging.parcela_receber` | `fluxo_caixa_mensal`, `posicao_financeira_obra`, `estoque_*` (simulação), `repasse_obra`, `alertas_obra` | A receber, vencido do comprador, repasse atrasado | A API só devolve parcela por título, uma chamada por contrato (ADR 0021) |
| `building-cost-estimations/{obra}/sheets` e `.../items` | Planilhas e itens do orçamento (só item folha) | `building-cost-estimations/items` | `staging.item_orcamento` | `posicao_financeira_obra` (custo orçado, a incorrer, estouro), `cobertura_orcamento_obra`, `execucao_fisica_obra` | Custo orçado, Estouro, Cobertura | Única fonte de orçamento no caminho REST. Relido uma vez por semana ou depois de aviso do webhook |
| `trial-balance` (mensal) | Balancete por empresa e mês, em duas passagens (com e sem zeramento) | `trial-balance` | `staging.saldo_contabil_empresa_mensal`, `staging.plano_conta` (0036, 0062) | `saldo_linha_mensal`, `demonstrativo_mensal`, funções `balanco`, `dfc`, `dre_societaria`, `custo_incorrido`, `empresa_resumo`, `controle_dfc`, `mapa_contas`, `conta_sem_mapa` | Empresas (Balanço, DRE, DFC, Custo incorrido, Conferência), Mapa de contas, Caixa e equivalentes na Visão geral | O balancete é o número que o ERP mostra, então "bate com o ERP" vira comparação direta, e não traz nome de pessoa nem lançamento (ADR 0019). Plano de contas e lançamentos dão 403 (`docs/planejamento/caixa-e-realizado-contabil.md`), e a decisão de 01/12 foi não pedir os dois |

Tarefa do plano Bulk que também existe como REST opcional: `sales`, `income`, `outcome`, `building-cost-estimation-items` e `defaulters-receivable-bills/by-aging` ficam em `PLANO_BULK`, na seção 2.2.

Limitações conhecidas do REST, todas com origem no código ou nos ADRs:

- **403 para o usuário de teste da sondagem de 11/10/2026** (ADR 0020): `trial-balance`, `real-estate-map`, `accounts-balances`, `accounts-statements`, `building-projects/progress-logs`. Com `accounts-statements` bloqueado o a pagar pago e o a receber recebido não fecham. O roteiro de cliente novo manda liberar esses recursos junto com `bills`, `accounts-receivable`, `building-cost-estimations`, `trial-balance` e `accountancy` (`docs/operacao/cliente-novo.md`). O resultado da sondagem por cliente real não está no repositório (não encontrado no código).
- **Lançamentos e plano de contas** (`accountancy/entries`, `accountancy/accounts`) dão 403 para o piloto, e a decisão é não pedi-los (`docs/planejamento/caixa-e-realizado-contabil.md`, decisão 9).
- **Cota diária.** A noite comum do caminho REST pede cerca de 190 chamadas para um piloto de 5 obras, e a primeira carga de títulos pede 1 mais 2 chamadas por título. O pacote de 100 por dia não comporta a noite comum (ADR 0021). Na primeira carga real de locação a cota de 100 cortou na 101ª chamada (`docs/operacao/cliente-novo.md`), o que levou à retomada por fatia (ADR 0025). Com cota curta, o a pagar do primeiro ciclo só aparece no painel depois do último título lido, e o painel não mostra total parcial (ADR 0025).
- **Paginação.** Página de 200 (`TAMANHO_PAGINA`). O `trial-balance` ignora o `limit` e devolve o plano inteiro numa página (656 contas numa empresa do piloto), então a leitura termina quando a página vem maior que o limite pedido (ADR 0027). A ordem da lista de `bills` não é documentada, por isso a retomada usa o código do título e não offset (ADR 0025).
- **Rateio ausente.** Em base de locação, `bills/{id}/buildings-cost` responde 404 em todos os títulos. Depois de 30 títulos seguidos sem rateio a carga para de pedi-lo e reverifica 5 títulos a cada 30 dias (`app.sub_recurso_origem`, ADR 0025). Nesse caso o custo por centro de custo estaria em `bills/{id}/budget-categories`, que a carga não lê (ADR 0025).
- **Título com duas parcelas pelo Bulk** derruba `staging.recarregar` (a fração do rateio passa de 1). Não encontrei correção em migration posterior à 0041 (ADR 0021, `docs/relatorios/carga-so-rest-0040.md`). Vale só para quem usar Bulk. No caminho REST, `staging.titulo_pagar` tem uma linha por título e o vencimento é o da primeira parcela em aberto.
- **Formato não confirmado em amostra real**: sinal e `type` do extrato, estorno que hoje somaria como pagamento, se `balanceDue` é saldo em aberto, textos de `situation` da parcela a pagar, e se o código de obra do orçamento é o do centro de custo (ADR 0021, lista "Falta conferir").
- **Webhook.** Os avisos do ERP só antecipam releitura; o Bulk com `_async` e chunks não é usado no caminho REST (`scripts/carregar_origem.py`).

### 2.2 ERP de origem, Bulk

Ainda há uso no código, mas é opcional e não é o caminho de nenhum cliente real hoje. Acesso: `{base}/public/api/bulk-data/v1` (Basic) ou a rota de `ORIGEM_CAMINHO_BULK` no gateway v2 (padrão `group/v2/bulk-data/v1`). Limite de 20 chamadas por minuto e cota diária própria de 600 (`ConfiguracaoOrigem`, `scripts/cliente_origem.py`). Se a resposta for 403 (pacote sem Bulk ou usuário sem permissão de carga em massa), o tenant vai para `app.modo_carga` como só REST e reverifica o Bulk depois de 30 dias (ADR 0005, `_usar_bulk`).

| Rota Bulk | O que traz | `raw` | `staging` | Views e telas |
|---|---|---|---|---|
| `sales` (por obra e situação) | Venda com condições de pagamento e instituição financeira | `sales` | `staging.contrato_venda` | Mesmas do `sales-contracts` |
| `income` (assíncrono) | Parcelas a receber com recebimentos e condição `paymentTerm` | `income` | `staging.parcela_receber`, `staging.recebimento` | Fluxo de caixa, recebido, a receber, repasse |
| `outcome` (assíncrono) | Parcelas a pagar com pagamentos e rateio (`buildingsCosts`) | `outcome` | `staging.titulo_pagar`, `staging.pagamento`, `staging.rateio_titulo` | Fluxo de caixa, pago, a pagar |
| `building-cost-estimation-items` | Itens do orçamento | `building-cost-estimation-items` | `staging.item_orcamento` | Custo orçado, Cobertura |
| `defaulters-receivable-bills/by-aging` | Inadimplência por faixa de atraso, por empresa | `defaulters-receivable-bills/by-aging` | `staging.inadimplencia` (só a posição mais recente) | `marts.inadimplencia_faixa`, aba Inadimplência |

Por que Bulk existe: numa carga em lote, uma chamada traz o conjunto, o que poupa cota em cliente que tem o pacote (ADR 0005). Por que não é a base: é contratado à parte, a rota na v2 deu 404 na sondagem de 11/10 (ADR 0020, 0021) e o projeto decidiu não depender dele.

Consequência importante: a inadimplência por faixa só tem fonte no Bulk. `PLANO_SO_REST` não tem tarefa equivalente, então a aba Inadimplência fica sem dado em cliente só REST (lacuna 5.5). O indicador "Vencido" (do comprador e do banco) não depende disso: vem de `staging.parcela_receber`.

O `income` do Bulk liga `parcela_receber.contrato_id_origem` ao `billId`, que no ERP real é o título a receber e não o contrato; na demo os números coincidem (ADR 0021).

### 2.3 CRM de vendas

Opcional por tenant: sem `CRM_URL_BASE`, `scripts/carregar_crm.py` não faz nada (ADR 0006). Acesso pelo CVDW, a base analítica da API v1 do CRM, com e-mail e token do usuário de integração do cliente nos cabeçalhos, paginado por `registros_por_pagina` (máximo 500), limite padrão de 30 chamadas por minuto e cota diária `cota_diaria_crm` (padrão 2000, migration 0044) (`scripts/cliente_crm.py`). O carregador roda depois do ERP no mesmo job de carga (`carga_controlada.yml`). A carga é incremental por `a_partir_data_referencia`, com marca em `app.marca_carga`. O aviso do webhook do CRM não traz dado e dispara a mesma carga incremental.

| Rota do CRM | O que traz | `raw` | `staging` | Views de `marts` | Telas e indicadores |
|---|---|---|---|---|---|
| `repasses` e `repasses/historico/situacoes` | Etapa do repasse bancário (análise, assinatura, liberação), banco, datas, valor financiado | `crm/repasses`, `crm/repasses/historico_situacoes` | `staging.repasse` | `marts.repasse_obra`, `repasse_banco`, `alertas_obra` | Vendas e repasse, alerta de repasse atrasado |
| `reservas` e `reservas/historico/situacoes` | Reservas e situação | `crm/reservas`, `crm/reservas/historico_situacoes` | `staging.reserva` | `marts.funil_vendas_mensal` | Funil de vendas |
| rota de vínculo reserva e contrato do ERP | Liga a reserva ao contrato do ERP | `crm/reservas/vinculo_erp` | `staging.reserva` (vínculo) | `marts.repasse_obra` | Cruzamento repasse x ERP |
| `leads` | Contagem de leads por dia, origem e mídia, descarte | `crm/leads` | `staging.lead_diario`, depois `marts.leads_origem` (0026) | `marts.funil_vendas_mensal`, `leads_origem` | Funil, origem de leads |

Por que o CRM: o ERP só enxerga a venda depois do contrato e só mostra a parcela de repasse em aberto. O CRM tem a etapa real do repasse e o funil. A regra de negócio fica assim: em valor de contrato, venda e distrato vale o ERP; o CRM entra com etapa, datas e valor financiado (ADR 0006). Dados pessoais (cliente, documento, contato, renda, corretor, agência) ficam fora por lista de campos permitidos (`scripts/carregar_crm.py`).

Limitações: o CVDW não filtra por ID, o limite real não foi sondado (a cota de 2000 e os 30 por minuto são padrões, ADR 0023), e ainda falta confirmar na amostra real que o código interno da reserva guarda o id do contrato do ERP (ADR 0006). Uso do CRM em cliente real: não encontrado no código. Só a demo carrega esses dados, a partir de `dados/crm` (`scripts/carregar_demo.py`).

### 2.4 Supabase (Postgres, Auth, RLS)

Não é uma fonte de dado de negócio, mas é por onde tudo passa. O painel autentica com `supabase.auth.signInWithPassword` e valida a sessão no servidor com `getUser()`. O perfil e o tenant vêm de claims do JWT, injetados pelo hook `app.claims_jwt` (0006, 0047, 0049, 0056). Diretor e financeiro só leem dado de negócio com segundo fator cumprido (aal2), por política restritiva (ADR 0011, 0022). `raw` e `staging` ficam fora dos schemas expostos pela API (README.md).

### 2.5 Anthropic (assistente)

Modelo `claude-sonnet-5` (`painel/lib/assistente/prompt.ts`). Duas chamadas por pergunta: uma gera SQL a partir do catálogo de views e da pergunta (saída estruturada, esforço baixo, catálogo em cache), outra redige o texto a partir de até 50 linhas devolvidas, citando valores por referência `{{linha.coluna}}` que o servidor troca pelo número formatado (ADR 0007). O SQL passa pelo validador com parser (`painel/lib/validador-sql.ts`, ADR 0004) e roda com o JWT do usuário em transação somente leitura (`marts.executar_consulta`, 0020, 0025, 0046). Cada pergunta grava uso e custo em `app.pergunta_assistente` (0020, 0023, 0025) e o custo é limitado a US$ 0,25 por pergunta (ADR 0012). Sem `ANTHROPIC_API_KEY` a rota responde 503 e as perguntas prontas seguem funcionando (ADR 0007).

### 2.6 Outros serviços

| Serviço | Para quê | Onde |
|---|---|---|
| Resend | Resumo semanal por e-mail para diretor e financeiro, segunda às 10:00 UTC | `scripts/enviar_resumo_semanal.py`, `.github/workflows/resumo_semanal.yml`. Lê `marts.posicao_financeira_obra`, `estoque_obra`, `alertas_obra`, `vso_mensal`, `ultima_carga`. Falta, segundo o `CONTEXTO.md`, conta no Resend, domínio com SPF, DKIM e DMARC e os segredos |
| Sentry | Erros do painel, com filtro de dado pessoal | `painel/sentry.server.config.ts`, `painel/lib/filtro-sentry.ts`. Sem `SENTRY_DSN` não envia nada |
| Cloudflare Turnstile | Desafio contra robôs na tela de entrar; quem confere é o Supabase Auth | `painel/lib/desafio-entrada.ts`. Só vale quando a chave pública está configurada |
| Vercel | Hospedagem do painel; rota `/api/saude` para monitor externo | `painel/app/api/saude/route.ts` |
| GitHub Actions | Cargas, CI, CodeQL e gitleaks | `.github/workflows/` (`ci.yml`, `seguranca.yml`, `aviso_falha.yml`) |

## 3. Tela por tela

Convenção: "fonte" é a view ou função consultada pela tela; "API" é de onde o dado nasceu. Quando uma view depende de outra, indico a cadeia. A consulta de cada tela está em `painel/lib/consultas/` e o roteamento em `painel/app/(painel)/`.

### 3.1 Visão geral (`/`)

Consulta, em paralelo: `posicao_financeira_obra`, `posicao_carteira`, `alertas_obra`, `dre_resumo_carteira`, `centro_custo` e `empresa`, e `empresa_resumo` (`painel/app/(painel)/page.tsx`). As obras saem agrupadas pela empresa do cadastro do ERP (`painel/lib/visao-geral.ts`). Obra com todas as colunas em reais zeradas vai para uma lista recolhida.

| Indicador | View de origem | API de origem |
|---|---|---|
| VGV total e VGV vendido | `marts.posicao_financeira_obra`, que lê `marts.mapa_unidades` (0011) | ERP: `units`, `price-tables`, `indexers`, `sales-contracts` (ou Bulk `sales`) |
| Estoque a vender | idem, soma das unidades disponíveis, reservadas e em proposta pelo preço de hoje | ERP: `units`, `price-tables`, `indexers` |
| Geração de caixa (`caixa_atual`) | `posicao_financeira_obra`: recebido direto mais recebido de repasse menos pago (0005, 0011) | ERP: `accounts-statements`, `receivable-bills/installments`, `bills` (REST); `income` e `outcome` (Bulk). É caixa da obra por título, não saldo em banco (`painel/lib/explicacoes.ts`) |
| Maior déficit de caixa (`exposicao_maxima`) | `posicao_financeira_obra`: menos o menor saldo acumulado de `marts.fluxo_caixa_mensal`, somando realizado e previsto. Entrada vencida não conta, saída vencida conta | Os mesmos títulos. Só enxerga título já lançado: custo futuro sem título não entra (`CONTEXTO.md`) |
| Maior déficit da carteira | `marts.posicao_carteira`: mês a mês das obras somadas (0024) | idem |
| Vencido do comprador e repasse atrasado | `posicao_financeira_obra` (`vencido_direto`, `repasse_atrasado`) a partir de `fluxo_caixa_mensal` | ERP: parcelas a receber. Repasse é a parcela com condição `FI`, regra fixa em `staging.parcela_receber.origem` (0002) |
| Caixa e equivalentes da empresa | `marts.empresa_resumo.caixa_equivalentes`: soma da DFC `dfc_caixa` na última competência do balancete mensal (0065) | ERP: `trial-balance`, passagem com zeramento, via mapa de contas e catálogo de linhas. Não vem de título |
| Faixa de resultado (margem, POC, VGV da tendência) | `marts.dre_resumo_carteira` (0031) | `real-estate-map`, `posicao_financeira_obra`, estudo digitado e alíquota digitada |
| Alertas "Pede atenção" | `marts.alertas_obra` (0024, 0029) | Estouro, repasse e vencido vêm de títulos; "pago à frente do físico" vem de `progress-logs`; estoque que não acaba antes da entrega vem de `units` e `sales-contracts` |
| Estoque e entrega | `marts.estoque_obra` (0024, 0029) | `units`, `sales-contracts` |

Por que a separação entre caixa da obra e caixa da empresa: o Braga pediu em 25/11 caixa, financeiro e econômico separados (`painel/componentes/CartaoIndicador.tsx`, `docs/planejamento/caixa-e-realizado-contabil.md`). Decisão de 01/12: o caixa da empresa vem da linha "Caixa e Equivalentes de Caixa" do catálogo (decisão 1). Geração de caixa é recebido menos pago com sinal (decisão 2); sobre o "aparece com o mês" do maior déficit, a tela da obra usa a exposição sem o mês e só a carteira devolve `mes_exposicao_maxima` (`marts.posicao_carteira`).

### 3.2 DRE de viabilidade (`/dre` e `/obras/[id]/dre`)

Fonte: `marts.dre_viabilidade` (0035), `dre_resumo_obra`, `dre_resumo_carteira`, `tendencia_resultado_mensal` (0033), `estudo_viabilidade` e `aliquota_imposto_obra` (`painel/lib/consultas/dre.ts`). Lê o estudo vigente de cada obra e junta quatro origens:

| Linha | Viabilidade | Apropriado | A apropriar | A contratar |
|---|---|---|---|---|
| VGV bruto | Estudo digitado | `real-estate-map` (receita acumulada, limitada ao vendido de hoje); sem mapa, POC próprio (pago sobre orçado) | Vendido menos apropriado | Estoque a preço de tabela |
| Impostos | Estudo digitado | Alíquota digitada x VGV apropriado | Alíquota x a apropriar | Alíquota x a contratar |
| Custo de construção | Estudo digitado | `real-estate-map` (custo acumulado); sem mapa, pago | Títulos lançados que faltam incorrer | Orçamento que ainda não virou título |
| Terreno, projetos, licenciamento, assistência técnica, juros, estoque, despesas | Estudo digitado | Saldo do último mês de `staging.saldo_contabil_mensal`, pelo mapa `app.conta_linha_resultado` | Zero | Estudo menos apropriado, nunca negativo |

Quando a linha não tem conta mapeada com saldo, `fonte_realizado` fica `sem_fonte` e a tendência repete o estudo. A demo tem `saldo_contabil_mensal`; no cliente real, o único código que grava esse endpoint (`accountancy/accountCostCenterBalance`) é a carga da demo, não o carregador de ERP (lacuna 5.2). O Braga pediu em 25/11 que todo o realizado venha da contabilidade da empresa; a migration que faria isso (P6, 0066) não está neste repositório.

Obra sem estudo vigente não aparece, porque a view usa junção interna (ADR 0016). A gravação do estudo é pela tela `/obras/[id]/dre/estudo`, que chama `app.gravar_viabilidade` e `app.gravar_aliquota_imposto` (seção 4). Em 02/12 o commit `cbee516` tirou da tela as linhas zeradas e acrescentou o aviso de contas a classificar.

### 3.3 Obras (`/obras` e `/obras/[id]`)

`/obras`: `marts.comparativo_obras` (0027), que junta `posicao_financeira_obra`, `vso_mensal`, `execucao_fisica_obra` e `alertas_obra`. `/obras/[id]` (Resumo): `posicao_financeira_obra`, `fluxo_caixa_mensal`, `fluxo_caixa_cenario` (função, 0005) e `alertas_obra`. O cenário desloca só o repasse pendente (`CONTEXTO.md`).

Abas da obra (`painel/lib/abas-obra.ts`):

| Aba | Fonte | API de origem | Observação |
|---|---|---|---|
| DRE de viabilidade | `dre_viabilidade` | Ver 3.2 | Só diretor, financeiro e leitura |
| Imposto | `marts.imposto_obra` (0034) | `real-estate-map`, fluxo de caixa, alíquota digitada | Alíquota única, sem separar tributos |
| Unidades | `mapa_unidades` e `posicao_financeira_obra` | `units`, `price-tables`, `indexers`, `sales-contracts` | Vendida vale o contrato; em estoque vale quantidade da tabela vigente x índice do mês (0004) |
| Estoque | `estoque_obra`, `estoque_tipologia`, `vso_mensal`, `cobertura_orcamento_obra` | idem, mais orçamento | VSO é venda líquida do mês sobre o estoque inicial (ADR 0003) |
| Simulação | `simular_venda_estoque` e `resumo_venda_estoque` (0024) | Fluxo de hoje mais a fração de repasse dos contratos ativos | O custo do orçamento que ainda não virou título não entra |
| Vendas e repasse | `funil_vendas_mensal`, `leads_origem`, `repasse_obra`, `repasse_banco` | CRM de vendas (leads, reservas, repasses) cruzado com contratos do ERP | Sem CRM, só aparecem vendas e distratos |
| Execução física | `execucao_fisica_obra` | `progress-logs` x orçamento x pago | Alerta quando o pago passa do físico em mais de 10 pontos (0024) |
| Inadimplência | `inadimplencia_faixa` | Bulk `defaulters-receivable-bills/by-aging` | Sem Bulk, a aba fica vazia |
| Conferência | `conferencia_origem` (0019, 0034, 0046) | Painel contra `real-estate-map`: VGV, custo orçado, custo incorrido, recebido | Só diretor e financeiro |
| Relatório | `posicao_financeira_obra`, `fluxo_caixa_mensal`, `estoque_obra`, alertas | idem | Versão para imprimir |

VGV: calculado em `posicao_financeira_obra` como vendido (contratos ativos) mais estoque. POC: `staging.mapa_imobiliario_mensal.poc`, vindo de `real-estate-map`; no painel a explicação "receita apropriada sobre o VGV vendido" usa `dre_resumo_carteira`. Estoque: `mapa_unidades` com situações `disponivel`, `reservada` e `proposta` (D, C e P do ERP; V, O e G contam como vendida). Vencido e repasse: ver 3.1.

### 3.4 Mapa de unidades (`/unidades` e `/obras/[id]/unidades`)

Fonte: `marts.mapa_unidades` (0004) e `posicao_financeira_obra`. Uma linha por unidade com situação, área, tipologia, valor e `origem_valor` (`contrato`, `tabela` ou `cadastro`). API: `units`, `price-tables`, `indexers`, `sales-contracts`. O painel reconhece os formatos comuns de nome (`3Q-0202`, `Apto 101`, `Torre A - 1203`); o que não segue padrão cai numa lista à parte (ADR 0020). Em base de locação a loja aparece como unidade e o estoque deixa de ser estoque à venda (ADR 0024).

### 3.5 Empresas (`/empresas`, `/empresas/[id]`, `/empresas/mapa-contas`)

Acesso: diretor, financeiro e leitura (a leitura só vê empresa cujas obras todas ela vê). `app.empresas_permitidas` decide (0036). Sem obra, só diretor e financeiro.

| Aba | Fonte | Origem | Detalhe |
|---|---|---|---|
| Balanço | `marts.balanco` e `balanco_mensal` (0065) | `trial-balance` mensal, passagem com zeramento, mapa de contas e catálogo | Ativo de um lado, passivo mais PL do outro |
| DRE | `marts.dre_societaria` e `dre_societaria_mensal` | `trial-balance` mensal, passagem sem zeramento | Subtotais do CPC 51 |
| DFC | `marts.dfc` e `dfc_mensal` | idem balanço | Cinco blocos que fecham no caixa. Substituiu o Fontes e Usos em 01/12 (ADR 0031) |
| Custo incorrido | `marts.custo_incorrido` e `custo_incorrido_mensal` | `trial-balance` | Transferência (custo das unidades vendidas mais estoques) e custo por natureza |
| Conferência | `marts.controle_dfc` e `marts.conta_sem_mapa` | Caixa apurado contra caixa do balanço, ativo contra passivo mais PL, bloco 1 da DFC contra o lucro da DRE | Só diretor e financeiro |
| Mapa de contas | `marts.mapa_contas`, `linha_relatorio`, `contas_a_classificar` | Plano de contas de `trial-balance` e mapa gravado por `app.gravar_mapa_conta_linha` | Ver seção 4 |

Por que o balancete: o saldo consolidado é o número que o ERP mostra, não traz nome de pessoa e evita o razão de lançamentos, que dá 403 (ADR 0019, 0027). Por que o catálogo Moradas: o Braga mandou a planilha em 30/11 e o João decidiu em 01/12 por um catálogo único e global, com 74 linhas de conta (ADR 0031, 0065).

Ponto de atenção: todas as abas leem `staging.saldo_contabil_empresa_mensal`. No modo acumulado, a DRE usa o saldo sem zeramento do último mês carregado (`marts.saldo_linha_mensal`, `demonstrativo_contabil`). Pela análise do ADR 0027, o mês isolado sem zeramento só devolve o movimento do mês para as contas de resultado, e o acumulado verdadeiro vem do endpoint `trial-balance-acumulado`, que as telas ainda não leem (lacuna 5.1).

### 3.6 Mapa de contas (`/empresas/mapa-contas`)

Lista de contas do plano com a linha própria e a efetiva (herança pelo prefixo), a lista "Contas a classificar" e o filtro por empresa. Só diretor e financeiro editam, pelo Server Action que chama `app.gravar_mapa_conta_linha` (0037, 0046). Detalhes na seção 4.

### 3.7 Assistente (`/assistente`, `POST /api/assistente`)

Perguntas prontas: `painel/lib/consultas/perguntas-prontas.ts` consulta diretamente `posicao_financeira_obra`, `fluxo_caixa_mensal`, `vso_mensal`, `estoque_atual`, `mapa_unidades`, `cobertura_orcamento_obra`, `estoque_obra`, `posicao_carteira`, `alertas_obra`, `estoque_tipologia`, `dre_viabilidade`, `dre_resumo_obra`, `imposto_obra`. Pergunta livre: texto para SQL sobre as 29 views do catálogo (`painel/lib/catalogo-views.ts`). As de DRE, imposto, balanço, DFC e custo incorrido só entram para diretor, financeiro e leitura; `controle_dfc` e `empresa_resumo` só para diretor e financeiro. O assistente herda a origem de cada view. Resposta cita só número devolvido pela consulta, com referência trocada no servidor (ADR 0007). Limite de 30 perguntas por hora por usuário (ADR 0012) e teto de custo por pergunta e por dia (`app.parametro_assistente`). A auditoria registra pergunta, SQL gerado e executado (ADR 0014).

### 3.8 Carga (`/carga`)

Fonte: `app.carga_pedido` e `app.carga_execucao` por `painel/lib/consultas/carga-pedido.ts`, com barra de progresso consultada a cada 5 s em `GET /api/carga`. Mostra o último pedido, a etapa, o progresso e o histórico. Diretor, financeiro e operador. Cada tarefa do carregador deixa uma linha em `app.carga_execucao`. Origem: o próprio carregador. A data da última carga no topo das telas vem de `marts.ultima_carga` (0021).

### 3.9 Monitor (`/monitor`, `/monitor/[id]`)

Fonte: `app.resumo_requisicoes`, `app.listar_requisicoes` e `app.detalhar_requisicao` (0044, 0054) sobre `app.requisicao_registro`. Mostra toda requisição de ERP, Bulk, CRM, Anthropic, webhook e API do painel, com status, duração, tentativa e classe de erro, nunca corpo nem token. Só diretor e operador. Retenção de 90 dias (`app.retencao_registro`, 0053). A origem são os clientes HTTP, que anotam cada tentativa (`scripts/registro_requisicoes.py`, `painel/lib/registro-requisicao.ts`).

### 3.10 Auditoria (`/auditoria`)

Fonte: `app.listar_auditoria`, `app.listar_pessoas_auditoria`, `app.listar_sessoes_ativas` e `app.prazo_retencao` (0054) sobre `app.evento_auditoria` (0048, 0053), perguntas do assistente (`app.pergunta_assistente`) e janelas de suporte (`app.acesso_suporte`). Registra entradas, entradas recusadas, troca de senha, mudanças de vínculo e exportação. Exportação em `painel/app/(painel)/auditoria/exportar/route.ts`. Não há API externa: o dado nasce no próprio painel e nos gatilhos do banco.

## 4. Dados que não vêm de API

| Dado | Quem grava | Tabela | Por que não vem de API |
|---|---|---|---|
| Estudo de viabilidade (11 linhas digitáveis) | Diretor e financeiro, na tela `/obras/[id]/dre/estudo`, via `app.gravar_viabilidade` (0030, 0046) | `app.estudo_viabilidade` e `estudo_viabilidade_linha`, versionadas | O ERP não guarda o estudo do lançamento; é uma planilha do diretor (ADR 0016). Cada gravação cria uma versão nova e marca a anterior como substituída |
| Alíquota de imposto | Diretor e financeiro, via `app.gravar_aliquota_imposto` | `app.aliquota_imposto_obra`, só cresce, vale a de maior início de vigência | A API não traz a alíquota efetiva da obra. Alíquota única por obra, sem separar tributos nem regime (`painel/lib/explicacoes.ts`) |
| Mapa de contas (conta contábil para linha) | Diretor e financeiro, por `app.gravar_mapa_conta_linha`, ou importação da planilha do cliente (`scripts/importar_mapa_contas.py`, aba TOTALIZADOR); a demo grava o dela em `carregar_demo.py` | `app.mapa_conta_linha`, versões que só crescem | O plano de contas é de cada cliente e precisa de um contador. Herança pelo prefixo sintético mais longo (ADR 0019, 0031) |
| Catálogo de linhas (74 linhas de conta mais grupos e totais) | Migration, não usuário | `marts.linha_relatorio`, view com `values` | Decisão de 01/12: catálogo único e global no modelo da Moradas (ADR 0031) |
| Mapa conta para linha da DRE de viabilidade | Dono do banco, sem política nem função de escrita | `app.conta_linha_resultado` (0035) | Decisão do ADR 0017; sem tela. Depende de o realizado vir da contabilidade por centro de custo |
| Vínculo contábil da obra | Diretor e financeiro, por `app.gravar_vinculo_contabil_obra` (0063) | `app.vinculo_contabil_obra` | O ERP não diz de qual empresa sai o balancete de uma obra quando a empresa tem mais de uma (ADR 0029) |
| Competência contábil fechada | Dono do banco, por `update` | `app.empresa.competencia_fechada` (0062) | Sem tela ainda (ADR 0028) |
| Posição mensal da DRE (histórico da tendência) | A carga, por `app.registrar_posicao_dre` | `app.posicao_dre_mensal` (0033) | A tendência é conta do painel, não do ERP (ADR 0018). Começa no mês da primeira carga |
| Configuração da origem por cliente | `scripts/cadastrar_cliente.py` | `app.origem_configuracao` (0043, 0044) | Modo de carga, horário, cotas e início contábil são do contrato com o cliente |
| Estoque inicial de demo e histórico fictício | `carregar_demo.py` a partir de `dados/` | `staging.*` direto, sem passar pela API | A demo é sintética, no formato do ERP (`CONTEXTO.md`) |

## 5. Lacunas e riscos

5.1. **Acumulado contábil sem consumidor.** A tarefa `trial-balance-acumulado` grava em `staging.saldo_contabil_empresa_acumulado` e deriva `marts.competencia_contabil` e `balancete_acumulado_por_nivel` (0062), mas as funções `marts.balanco`, `dfc`, `dre_societaria`, `custo_incorrido` e `empresa_resumo` leem só `saldo_contabil_empresa_mensal` (0065). O ADR 0028 diz que a competência contábil é "a única definição" e que DRE e caixa leem dela, e o código não faz isso. O painel não consulta `competencia_contabil`. Risco: a DRE acumulada da empresa pode mostrar só o movimento do último mês carregado, e a "última competência" da Visão geral é a do mensal, que pode estar mais atrás que a do acumulado. A migration que corrigiria (P6 e P7, 0066) não existe no repositório.

5.2. **Realizado contábil da DRE de viabilidade só na demo.** O endpoint `accountancy/accountCostCenterBalance` está em `CAMPOS_PERMITIDOS`, em `CHAVES` e em `carregar_demo.py`, mas em nenhum `PLANO_*` do carregador. Em cliente real, as oito linhas fora do orçamento ficam `sem_fonte` e a tendência repete o estudo (migration 0035). A decisão de 25/11 de tirar todo o realizado da contabilidade da empresa ainda não chegou ao código.

5.3. **Permissão do cliente.** Sem `accounts-statements` não há pago nem recebido por evento; sem `trial-balance` não há Empresas nem caixa da empresa; sem `real-estate-map` não há POC, apropriado nem a conferência com o ERP, e a DRE cai no POC próprio por títulos; sem `progress-logs` não há execução física (ADR 0020). O que cada cliente real devolveu: não encontrado no código.

5.4. **Cota diária.** O pacote de 100 por dia não cobre uma noite comum e a primeira carga de títulos pode levar muitos dias (ADR 0021, 0025). Enquanto o ciclo de `bills` não termina, o painel não mostra a pagar. Título alterado depois de lido espera o ciclo seguinte, então o a pagar pode ficar dias atrás do ERP (ADR 0025). O orçamento por planilha e as medições seguem numa transação só e podem precisar do mesmo tratamento em base com muitas obras e cota curta (ADR 0025).

5.5. **Inadimplência por faixa** só tem fonte no Bulk. Em cliente só REST a aba fica sem dado, e `PLANO_SO_REST` não tem tarefa equivalente.

5.6. **Rateio de obra.** Base sem apropriação por obra (locação) deixa o custo fora das views por obra; o custo por centro de custo estaria em `budget-categories`, que a carga não lê (ADR 0025). Título sem obra (despesa da empresa, devolução de distrato) fica fora das views por obra (`CONTEXTO.md`).

5.7. **Base de locação.** Loja entra como unidade, a situação L cai em indisponível, D entra como estoque, e não há tela de locação (ADR 0024). Obra de centro de custo associado (tipo 4) aparece separada da obra mãe, e VSO e DRE saem divididos até haver vínculo (ADR 0024).

5.8. **Vínculo contábil da obra.** Sem vínculo gravado, a obra de uma empresa com mais de uma obra fica sem realizado contábil. Na Verg a escolha é do João com o Braga (ADR 0029).

5.9. **Formato real não confirmado** para extrato, parcela a receber, rateio, orçamento e situação do título a pagar (ADR 0021). A conferência com o controller, obra por obra, é o roteiro do passo 7 de `docs/operacao/cliente-novo.md`.

5.10. **Título com duas parcelas pelo Bulk** derruba a recarga do staging, e o Bulk liga a parcela ao título a receber, não ao contrato. Sem correção encontrada.

5.11. **CRM.** O uso real em cliente não está documentado no código. Falta confirmar o vínculo entre reserva e contrato do ERP, o formato de `a_partir_data_referencia` e o limite real do CVDW (ADR 0006).

5.12. **Nome de conta com menos de três dígitos** e nome de pessoa em nome de conta passam pela máscara de 0026. Cópias de segurança anteriores à 0061 guardam o nome original até expirar (ADR 0026).

5.13. **Pendências de decisão** do `docs/planejamento/caixa-e-realizado-contabil.md`: o "produzi 10, recebi 5" do Braga (custo incorrido ou pago), o tratamento do distrato na DRE de viabilidade, e a classificação da Verg. O resumo semanal por e-mail depende de conta e domínio no Resend (`CONTEXTO.md`). O Auth de cadastro livre e as demais configurações de produção seguem em `docs/operacao/`.

5.14. **Migrations fora da `main`.** Os buracos antigos da numeração (0007 a 0010, 0013, 0014, 0028 e 0058) são histórico e não fazem falta; o `CONTEXTO.md` já avisa da 0028. As que pesam são outras: a 0060 só existe no banco local de outra sessão, a 0064 (P5) está no commit `aa14e9f`, que nunca foi para o GitHub, e a 0066 e a 0067 (P6 e P7) ainda não foram escritas. O painel desta `main` depende só da 0065 e da 0068 para Empresas. A correção das lacunas 5.1 e 5.2 depende da P6.
