# Conciliação bancária: cliente piloto e clientes seguintes

Proposta para decisão, de 14/12/2026. Saiu de um planejamento com oito agentes: quatro levantamentos (API do Santander, outros caminhos para receber extrato, o repositório e a API do ERP), duas propostas independentes, uma síntese e uma revisão adversarial. Nenhuma API de banco, do ERP ou do Supabase foi chamada. Fato externo leva a fonte ao lado; o que não foi confirmado em fonte oficial está marcado e listado no fim.

O texto chama o cliente de "cliente piloto" e quem o assessora de "consultor". Várias decisões e planos deste repositório ainda usam os nomes reais (item 17 da seção 6).

## 1. Resumo e recomendação

O consultor quer quatro coisas: movimento de ontem fechado até 9h, saldo real no banco, o que está no banco e não no ERP (e o contrário), e o gráfico de geração de caixa na TV. O Caixa diário da 0082 já entrega a variação pelo extrato do ERP, e o gráfico da TV não depende do banco. Falta o lado do banco e o casamento item a item.

**Cliente piloto.** Recomendo a API direta do banco (produto Saldo e Extrato) como transporte automático, sobre um núcleo que não sabe de onde o extrato veio. Motivos:
- É o único caminho automático levantado sem fornecedor no meio.
- A documentação do banco cita conciliação bancária automática como caso de uso (https://developer.santander.com.br/api/user-guide/balance-and-statement).
- O limite documentado é 40 requisições por segundo; não achamos cota diária, e isso é ausência de informação, não garantia.
- O consultor já pretende pedir a API ao cliente.

A tarifa em produção é desconhecida ("verificar com o gerente", https://developer.santander.com.br/api-library). Pode ser serviço pago à parte, então a fonte de banco é sempre opcional por tenant.

**Clientes seguintes.** O mesmo núcleo, com um adaptador por fonte, só na ingestão. A ordem abaixo é hipótese: nenhuma API de outro banco foi pesquisada.
1. API direta do banco do cliente. Cada banco pede pesquisa própria (autenticação, certificado, tarifa, campos).
2. Outros bancos pelo produto do Santander via Open Finance, se o cliente for correntista. São 240 requisições por mês por endpoint e conta, cerca de 8 por dia. Cabe em leitura diária só se a janela relida couber em poucas páginas de 50.
3. Extrato CNAB 240 por VAN. É serviço contratado à parte, com implantação de 30 a 90 dias segundo fonte de terceiro.
4. Arquivo enviado pelo financeiro, opcional e de menor prioridade.
5. Agregador de Open Finance, só com o enquadramento na Resolução Conjunta 21 resolvido por parecer.

**Condições antes de código que toque o banco** (fase 1 em diante):
1. Decisão escrita sua abrindo exceção à regra "dados bancários não entram no MVP" e à decisão 0026.
2. Resposta do banco sobre tarifa, dono do certificado e como identificar o titular da credencial.
3. Decisão sua sobre onde a chave privada fica (seção 4.4). É a decisão mais pesada do plano.

A sondagem do ERP (filtro por conta) condiciona a fase 2, não a fase 1.

**Atualização noturna.** Fica como está. O plano só registra a frequência que cada fase precisa (seção 4.5). A fase 1 já precisa de leitura diária do banco, que não consome cota do ERP.

**Sem banco ligado.** O Caixa diário segue pelo extrato do ERP. A fonte de banco nunca vira pré-requisito e não substitui a âncora do saldo da 0032.

## 2. O que existe hoje e o que falta

**Existe e serve.**
- Caixa diário por empresa e dia (0082, decisão 0032). Já extrai `reconciliationDate`.
- Molde de segunda origem, o do CRM (decisão 0006): script e cliente HTTP próprios, prefixo no endpoint de `raw.registro`, lista própria de campos, cota própria, passo próprio, opcional por variável.
- Carga com cota, retomada por fatias, gravação idempotente por hash e log público só com a classe do erro.
- Molde de tabela por empresa e dia com RLS (0082): política por empresa, restritiva do segundo fator, views com `security_invoker`.
- `app.conciliacao_carga` (0079) como molde. O nome "conciliação" já é da carga; a nova se chama sempre `conciliacao_bancaria`.
- Segredo de cliente em GitHub Environment com revisor.

**Falta no APO.**
- Movimento do extrato do ERP item a item no staging.
- Dimensão de conta bancária.
- Leitura de `checking-accounts`. É endpoint novo no carregador, não uma volta.
- Cliente HTTP com mTLS, sem seguir redirecionamento.
- CNPJ em `app.empresa`.
- Papel `carregador` no Postgres (camadas-seguranca.md).
- Decisão 4 de estrutura-saas.md (Environment, KMS ou Vault).
- Decisão nova sobre dado bancário, citando a 0026.
- Verificar se o job de carga instala dependências com hash travado. O job que segura a chave do banco não pode rodar `pip install` sem isso nem action de terceiro sem SHA fixo.

**Falta no ERP (ausente na referência local da API).**
- Conta e empresa na linha do extrato REST. Só existem como filtro.
- Saldo por conta fora de `accounts-balances`, que a 0026 tirou.
- Identificador bancário e contraparte no extrato.
- Rota para gravar conciliação. A conciliação do APO é somente leitura: aponta a diferença, e o cliente lança e concilia na tela do ERP.
- Filtro incremental por data de conciliação.
- Leitura REST por id de movimento. O webhook serve só de sinal.

**Falta saber do banco (seção 7).**
- Tarifa.
- Dono do certificado.
- Como saber de qual CNPJ é a credencial.
- Aplicação por CNPJ ou por grupo.
- Estabilidade do `transactionId`.
- Caminho dos endpoints.
- Lista de IP.
- Se o saldo e o extrato são consistentes entre si no mesmo instante.
- Prazo.

## 3. Caminhos comparados

### 3.1 Proposta A contra proposta B

| Ponto | A (API direta primeiro) | B (núcleo e arquivo primeiro) | Plano final |
|---|---|---|---|
| Primeira fonte | API do banco | Arquivo OFX ou CNAB enviado | API do banco. Arquivo só como calibração fora do git, se autorizado |
| Arquitetura | Adaptador por banco | Núcleo com formato próprio | Núcleo da B, com capacidades declaradas por adaptador |
| Unidade de troca | (conta opaca, dia) | (conta, dia) | Igual |
| Prova de integridade | Cadeia de saldo | Cadeia mais identidade | Cadeia entre leituras e identidade por fluxo (4.1 e 4.2) |
| Primeiro ganho | Saldo real diário | Listas de pendência | Lista "sem data de conciliação no ERP" (fase 0), depois saldo real |
| Segredo do cliente | Certificado e chave por CNPJ | Nenhum na fase 1 | Preferência por certificado nosso como convidado; chave do cliente só com decisão explícita |
| Um para muitos | Grupo até 4, sugestão | Grupo até 6, casa sozinho | Teto da A, sempre sugestão, só com solução única |
| Onde perde | Depende do banco responder | Atrasa o diário e depende de alguém enviar | A fase 0 não depende do banco |

### 3.2 Fontes de extrato

| Caminho | O que o cliente faz | Custo | Latência | Dependência | Veredito |
|---|---|---|---|---|---|
| API direta do banco | Master (ou Secundário com permissão) cria a aplicação e sobe a parte pública de um A1, ou convida um usuário externo | Tarifa não confirmada; A1 anual, valor não pesquisado | D0 | Um adaptador por banco | Piloto |
| Outros bancos pelo produto do Santander | Consentimento no internet banking, com todas as alçadas | Não confirmado | Até 5 min; 240 requisições por mês por endpoint e conta | A mesma credencial; o Santander vira intermediário | Seguintes, se correntistas |
| VAN com CNAB 240 | Contrata extrato eletrônico, assina carta, contrata a VAN | Sem preço público | D+1 (horário não confirmado); 30 a 90 dias (fonte de terceiro) | Serviço à parte | Segundo transporte |
| Agregador | Consentimento por CNPJ | A partir de R$ 2.500 por mês em um fornecedor (https://www.pluggy.ai/en/pricing) | D0 a D+1 | Alta | Adiado |
| Arquivo OFX manual | Baixa e envia | Zero | A do hábito | Nenhuma | Opcional, não atende as 9h |
| Open Finance como receptora | Não se aplica | Não se aplica | Não se aplica | Exige autorização do Banco Central | Inviável |
| Extrato do ERP (0082) | Nada | Cota REST | A da carga | Nenhuma | Base que funciona sozinha |

## 4. Desenho recomendado

### 4.1 Dados

Fluxo:
1. **Ingestão.** `scripts/cliente_banco.py` (HTTP, mTLS, token) e `scripts/carregar_banco.py`, separados do carregador do ERP. O adaptador converte para o formato neutro e corta os campos em memória. Sem `BANCO_URL_BASE`, o passo não faz nada.
2. **Capacidades por adaptador.** O núcleo não assume o comportamento de um banco. Cada adaptador declara:
   - se o saldo de fechamento é informado (CNAB) ou derivado (API que só dá o saldo do instante);
   - se o identificador do lançamento é estável;
   - se há categoria vinda do banco;
   - se há documento da contraparte para detectar intragrupo.
3. **Leitura por execução.**
   - Lista de contas, em memória.
   - Saldo de cada conta cadastrada.
   - Extrato de D-5 a D0, página de 50. O backfill é limitado a 1 ano, em janelas de 90 dias.
   - Dia calculado em America/Sao_Paulo, não no relógio do runner.
4. **O 404 é ambíguo.** A documentação devolve 404 tanto para "sem movimento" quanto para caminho errado, e o caminho `banks/banks` da documentação é suspeito. O 404 só vale como lista vazia se, na mesma execução, a lista de contas e o saldo daquela conta responderam 200 e o saldo não mudou desde a leitura anterior. Fora disso o dia fica "sem leitura".
5. **Raw.** `raw.registro` com endpoints `banco/saldo` e `banco/extrato`. Hash depois do corte. Troca pelo dia inteiro de cada conta.
6. **Uma leitura só do extrato do ERP.** Hoje a chave em raw é `id`. Ler o mesmo movimento por empresa e também por conta gravaria dois payloads diferentes sob a mesma chave, e o hash alternaria a cada carga. A sondagem decide:
   - Se a soma das leituras por conta reproduzir a leitura por empresa, a carga passa a ler só por conta e grava empresa e chave opaca.
   - Se não reproduzir, fica só por empresa.
   - Nunca as duas.
7. **Staging.**
   - `staging.movimento_banco` e `staging.saldo_banco_diario`.
   - `staging.movimento_extrato`: lado do ERP item a item.
   - `staging.conciliacao_bancaria`: o pareamento, recalculado só na janela aberta (mês corrente e anterior), na mesma transação e sob a trava `recarga:<tenant>`. Meses anteriores ficam como estavam. Apagar e regravar tudo a cada recarga custaria O(histórico).
8. **App.**
   - `app.conta_bancaria`: chave opaca, empresa, código do banco, dois últimos dígitos, ativa.
   - `app.conciliacao_bancaria_ajuste`: decisão humana. A chave do ajuste não depende do `transactionId`, cuja estabilidade não está garantida. Usa conta, dia, valor, sentido e ordinal. A função `security definer` tira tenant, empresa e papel de `auth.uid()` e `app_metadata`, nunca de parâmetro. Tem `search_path` vazio e `revoke` de `public` e `anon`.
   - Provedor, cota e validade do certificado em `app.origem_configuracao` ou tabela irmã.
9. **Marts.** `marts.saldo_banco_empresa`, `marts.pendencia_conciliacao` e `marts.fechamento_tesouraria`. O saldo do banco aparece ao lado do saldo da 0032 e não o substitui. Trocar a âncora só faz sentido com todas as contas da empresa ligadas, mexe na decisão 0032 e é decisão sua (item 6.5).
10. **Painel.** Lê só marts. Nunca chama o banco.

**Saldo de fechamento quando o banco só dá o saldo do instante.**
- Fechamento de D-1 = saldo lido menos os movimentos de D0 já presentes no extrato da mesma execução.
- Isso só vale se saldo e extrato forem consistentes no mesmo instante. Não está confirmado; precisa de teste no sandbox e de pergunta ao banco.
- A prova compara duas leituras independentes: o fechamento do dia da leitura anterior mais os movimentos do intervalo é igual ao fechamento atual. O intervalo pode ser de vários dias (fim de semana, feriado, dia sem carga).
- Se não fechar, o intervalo fica "extrato incompleto", com a diferença visível.
- O primeiro dia não tem prova.
- Qual saldo entra na cadeia (disponível, bloqueado, aplicado automaticamente) e se a aplicação automática aparece como linha do extrato são desconhecidos. A cadeia começa pelo total dos três e é ajustada com o que o sandbox mostrar.
- Se "caixa do dono" inclui o aplicado é pergunta ao consultor, não fato.

**Em todas as tabelas novas** (migrations a partir da 0083):
- FK em cascata para `app.tenant`.
- RLS ligado e forçado no mesmo commit.
- Uma política permissiva por ação, mais a restritiva do segundo fator.
- Índice em (tenant_id, empresa_id, conta, dia) e em (tenant_id, conta, sentido, valor, dia).
- Views com `security_invoker`.
- 'banco' no check de `app.requisicao_registro`.
- Camada nova em `app.conciliacao_carga`.

### 4.2 Casamento

**Grão.** A conta, se a sondagem provar o filtro por `accountNumber`. Senão a fase 2 sai por empresa, só com todas as contas ligadas.

**Chaves.** Conta, valor em centavos inteiros, sentido e dia. Não há identificador comum.

**Limite do casamento simples.** Numa construtora, parcelas de valor igual e crédito único de lote de cobrança devem ser a maioria dos recebimentos. Se a sondagem (item 9 do levantamento do ERP) mostrar que o banco agrupa e o ERP detalha, o um para muitos por total entra na fase 2. Sem ele o casamento simples deixaria a maior parte como pendência falsa.

Camadas, cada uma sobre o resíduo da anterior:
1. **Par exato por contagem.** Mesmo valor, sentido e dia. Linhas idênticas não têm identidade individual: k do banco contra m do ERP casam min(k, m), e a sobra é pendência do grupo.
2. **Janela de data.** Mesmo valor e sentido, mais próximo primeiro, desempate determinístico.
   - A janela é em dias corridos e parametrizada por tenant, para não depender de calendário de feriado bancário.
   - Valor que se repete mais de N vezes na janela casa com confiança baixa.
   - Motivo: com valores repetidos o erro rola para frente (o crédito de hoje cobre a baixa de anteontem) e uma falta real nunca aparece.
   - Contra isso, a tela mostra a idade do par e a contagem por valor na janela.
3. **Valor.** Tolerância zero para casar. Diferença pequena com candidato único vira sugestão.
4. **Um para muitos por total.** Uma linha do banco contra a soma do ERP no mesmo dia e sentido, e o inverso.
   - O tipo de operação do ERP não é comparável ao do banco, então não é chave.
   - Sempre sugestão.
5. **Um para muitos por subconjunto.**
   - Teto de 20 candidatos e grupo de até 4: 6.195 combinações no pior caso por linha.
   - Só sugere se a solução for única.
   - Com mais de uma solução ou acima do teto, vai para revisão manual.
6. **Estorno.** Só se anula com categoria de devolução.
   - Na API do piloto o campo de tipo é documentado apenas para outros bancos. A categoria teria de sair do texto do histórico, em memória, por tabela de palavras. É frágil e não testado.
   - Sem categoria, a devolução fica como "só no banco". É visível, mas sem o alerta de prioridade alta.
7. **Tarifa, IOF, juros e rendimento.** Balde mensal "encargos a lançar". Entra na identidade como parcela própria e também depende da categoria.
8. **Aplicação, resgate e transferência entre contas da mesma empresa.** Contam para a conta, não para a geração de caixa. Se o ERP trata a aplicação como conta separada e o banco como saldo dentro da mesma conta, o grão não bate. A sondagem diz.
9. **Transferência entre empresas do grupo.** O documento da contraparte é comparado em memória só com os CNPJs do mesmo tenant, nunca entre tenants. Grava-se o booleano e a empresa de contrapartida.
   - Perna em conta não ligada, ou em outro banco, gera "uma ponta só" falso. O alerta só vale com todas as contas das duas empresas ligadas.
   - Fonte sem documento de contraparte (OFX, parte dos CNAB) não detecta; o adaptador declara.
10. **`reconciliationDate`.** Não tira nada da fila. É desempate e métrica.

**Situações.** `casado_exato`, `casado_janela`, `sugestao_grupo`, `sugestao_valor`, `so_banco`, `so_origem`. Ajustes humanos: justificado, ignorado e par manual.

**Prova.** A identidade por saldo ("saldo do banco menos saldo do ERP") não é calculável por conta. O extrato do ERP não traz saldo, `accounts-balances` está fora, e a âncora da 0032 é por empresa e só bate com o contábil em 8 de 12 meses. A prova passa a ser por fluxo, num período fechado:

variação do banco menos variação do ERP = só no banco menos só no ERP, mais diferenças de valor aceitas, mais pares que atravessam a borda do período, mais encargos do balde.

O que sobrar é "diferença não explicada". A identidade por saldo só existe se você reabrir `accounts-balances` com chave opaca (item 6.7).

**Complexidade (PAA).**
- Camadas 1 a 4: junção e agregação no Postgres sobre os dois índices. Tempo O(n log n), espaço O(n), com n igual aos movimentos da janela aberta.
- Camada 5: teto fixo por linha, com comentário de uma linha.
- Volume do piloto não medido.
- Chamada externa paginada e incremental, sem consulta em laço.

### 4.3 Segurança e LGPD

Corte no adaptador, em memória, antes do hash e de raw.

**Guarda.**
- tenant e empresa;
- chave opaca da conta, código do banco e dois últimos dígitos;
- dia, valor e sentido;
- categoria de dicionário fechado;
- identificador do lançamento por HMAC;
- booleano de contraparte do grupo;
- saldos;
- fonte e hora da leitura;
- validade do certificado.

**Nunca guarda, em schema, log, teste, fixture ou documento.**
- agência e número de conta;
- nome, CPF, CNPJ, chave Pix e conta de contraparte;
- texto do histórico;
- `traceId`;
- URL de requisição;
- token, segredo e chave privada;
- arquivo original.

**Conta.** HMAC-SHA256 com segredo por tenant sobre banco, agência e conta normalizados.
- O vínculo com a conta do ERP usa o mesmo HMAC, a partir de `checking-accounts` em memória. A reserva é o vínculo manual na tela.
- O segredo do HMAC precisa existir nos dois jobs, o do ERP e o do banco. Ele é separado da chave privada, que fica só no job do banco.
- Trocar esse segredo muda todas as chaves e deixa ajustes órfãos, então a rotação tem roteiro de migração.

**Filtro de titularidade.** A lista de contas da API não devolve o CNPJ do titular, e com certificado nosso o certificado também não diz.
- O carregador só grava contas cuja chave opaca já esteja em `app.conta_bancaria` daquele tenant.
- Conta que a credencial devolve e o tenant não tem cadastrada é ignorada e gera aviso, sem número.
- Isso impede que a credencial de um cliente usada no pedido de outro grave extrato no tenant errado.
- A conferência por CNPJ entra se o banco disser como obter o titular.

**URL.** Agência e conta vão no caminho e na query do banco, e o número da conta vai na query do ERP. É o maior risco, porque os logs do Actions são públicos.
- O cliente HTTP nunca registra URL.
- Exceção HTTP é capturada e relançada só com classe e status, sem traceback nem corpo.
- `app.requisicao_registro` grava a rota modelo.
- Coberto por teste.

**Papel de operador.** Antes de receber credencial, um termo com o cliente autorizando o APO a operar a integração e tratar o extrato. A documentação do banco fala em não compartilhar a chave com "terceiros não autorizados". Roteiro de incidente: revogar a aplicação no portal do banco e o certificado na AC.

**Custo assumido.** Sem o texto do histórico, quem revisa consulta o banco por data e valor.

**Documento versionado.** Sem nome de cliente. O nome do banco aparece só como provedor da ingestão.

### 4.4 Credencial e certificado

**Quem chama.** Só o carregador. Nunca o painel nem a Vercel.

**Risco maior do plano.** Um A1 e-CNPJ do cliente, mesmo emitido só para a integração, representa a empresa em qualquer serviço que aceite ICP-Brasil, como nota fiscal e portais do governo. Ser dedicado facilita trocar, não reduz o poder da chave. Guardar essa chave em Environment de repositório público é a decisão de maior risco do plano.

Ordem de preferência:
1. Certificado nosso, com o APO como "Usuário Externo/Convidado" do portal.
   - O perfil existe (https://developer.santander.com.br/faq).
   - Não está confirmado se o banco aceita certificado que não seja do correntista.
   - Exige que o APO tenha CNPJ para emitir o certificado. Confirmar.
   - Nenhuma chave do cliente é transferida.
2. Certificado ICP-Brasil de tipo aplicação ou equipamento em nome do cliente, se existir e o banco aceitar. Não pesquisado.
3. e-CNPJ A1 dedicado do cliente. Só com decisão escrita sua e do cliente, e com canal de entrega definido.

O cliente não tem acesso ao Environment do nosso repositório, então alguém nosso recebe a chave e a digita. O canal (presencial ou cofre de senhas compartilhado) precisa ser combinado; nunca chat nem e-mail.

**Onde fica.** Environment próprio `banco-<conta_origem>`, em job separado.
- Sem action de terceiro fora de SHA fixo.
- Dependências com hash travado.
- `permissions: contents: read`.
- Só dispara na main protegida.
- No banco de dados não fica segredo.

**Em execução.**
- Chave em arquivo temporário 0600, apagado no fim.
- Token de 15 minutos em memória.
- mTLS por `ssl.SSLContext` da biblioteca padrão.
- Host fixo, sem redirecionamento, com tempo limite.
- Sem `set -x`.

**Renovação.** Margem de 90 dias. A fonte oficial ora pede 30, ora 90 dias de validade mínima. Certificados distintos para sandbox e produção.

**Lista de IP.** Não confirmado se o banco exige. O runner do Actions muda de IP. É pergunta para o banco.

**Pré-requisitos.** Papel `carregador` antes de dado bancário entrar. Decisão 4 antes do segundo cliente com credencial de banco.

### 4.5 Frequência que a conciliação precisa

Não decido a atualização noturna, e o plano não muda a agenda agora.
- **Fase 0.** Roda na agenda atual ou pelo botão.
- **Fase 1 (saldo real e cadeia de saldo).** Precisa de leitura diária do banco, de manhã. Não consome cota do ERP. Depende de aprovação diária no Environment ou de execução agendada sem revisor, e essa escolha vem antes da fase 1.
- **Fase 2 em diante.** Uma leitura por dia útil dos dois lados. No ERP: o extrato (por conta ou por empresa, uma leitura só) e `checking-accounts` por empresa. É pequeno perto das 1000 chamadas, mas disputa a cota. O número de contas é desconhecido.
- **Releitura semanal** do mês corrente e do anterior do extrato do ERP, por causa da conciliação tardia. Custo em cota a medir na sondagem.
- Títulos, balancete e cadastros não precisam acompanhar.
- Se o extrato do ERP ficar mensal, a conciliação vira conferência de fechamento de mês e o fechamento das 9h não existe.
- **Gargalos do "até 9h":** a aprovação manual, o atraso do agendamento do Actions (conhecimento geral, não verificado) e o horário em que o financeiro do cliente lança o dia anterior. O último não está no nosso controle.

### 4.6 Telas e alertas

**Telas.**
- `/caixa`: saldo do banco ao lado do saldo pelo ERP, diferença e hora da leitura. Sem banco ligado, segue como hoje e diz isso.
- Modo TV: usa o Caixa diário que já existe e não depende do banco. Pode sair antes, se você decidir a sessão da TV (item 6.12).
- `/conciliacao` (diretor e financeiro), por empresa, conta e dia:
  - situação do fechamento;
  - as duas listas;
  - sugestões;
  - encargos do mês;
  - diferença explicada e não explicada;
  - idade dos pares;
  - justificar ou ignorar.
- Três números separados na tela: banco, extrato do ERP e contábil. Parte da diferença é do próprio ERP.
- `/carga` e `/monitor`: sistema `banco`.
- Cadastro de conta: script primeiro, tela depois.
- Assistente: depois.

**Alertas.**
- certificado vencendo;
- leitura falhou ou credencial recusada;
- cadeia de saldo quebrada;
- conta devolvida pela credencial e não cadastrada;
- item só no banco há mais de N dias;
- diferença não explicada acima do parâmetro;
- estorno de pagamento baixado (quando houver categoria);
- transferência do grupo com uma ponta só (com todas as contas ligadas);
- leitura de ontem não processada até 9h.

Mensagens sem stack, SQL nem nome de tabela. Valores em real. Tela abaixo de 2 s.

### 4.7 Testes com caso conhecido

Só fixture sintética.
- **Casamento.**
  - par exato;
  - k contra m linhas idênticas;
  - parcelas de valor igual em dias seguidos com uma faltando (a falta tem de aparecer);
  - janela atravessando fim de semana;
  - só no banco e só no ERP;
  - crédito de lote contra N baixas;
  - subconjunto com duas soluções (não sugere);
  - grupo acima do teto;
  - estorno com e sem categoria;
  - balde de encargos;
  - aplicação automática;
  - intragrupo com uma e duas pontas;
  - intragrupo com CNPJ de outro tenant (não liga).
- **Carga.**
  - 404 com saldo parado e 404 com saldo alterado;
  - 51 lançamentos;
  - releitura sem duplicar;
  - falha no meio;
  - cadeia que fecha, que não fecha e que atravessa três dias;
  - conta fora do cadastro ignorada;
  - identidade por fluxo como propriedade;
  - recarga dupla sem mudança.
- **Segurança.**
  - payload com CPF, conta e histórico falsos não deixa rastro em raw nem em log;
  - erro HTTP não imprime URL;
  - RLS por empresa e por tenant;
  - função de ajuste recusa empresa de outro tenant.

## 5. Fases

Sem data prometida. Cada fase só avança com o critério cumprido. Prazo e tarifa do banco são desconhecidos; a estimativa de 2 a 6 semanas é de terceiro.

**Fase 0, preparação (só ERP; consome cota na sondagem).**
- Entregas:
  - decisão sobre dado bancário;
  - perguntas enviadas ao banco;
  - sondagem do ERP: filtro por conta, soma por conta contra por empresa, significado de `date`, estorno, agrupamento, contas de aplicação, permissão em `checking-accounts`, volume;
  - `staging.movimento_extrato`;
  - lista "sem data de conciliação no ERP" por empresa e idade.
- A lista não é "pendência": pode incluir conta que o cliente simplesmente não concilia.
- Pronto quando:
  - a decisão estiver aceita;
  - as perguntas tiverem sido enviadas;
  - o filtro por conta estiver provado ou descartado;
  - a lista estiver no ar com teste.
- A resposta do banco não trava a fase 0. Ela trava a fase 1.
- Pede do cliente:
  - perguntar ao gerente;
  - liberar `checking-accounts`;
  - dizer como concilia e a que horas fecha o dia anterior.

**Fase 1, saldo real no piloto.**
- Antes:
  - banco respondeu;
  - decisão da chave tomada;
  - termo assinado;
  - papel `carregador`;
  - decisão sobre execução diária.
- Entregas:
  - conector;
  - `app.conta_bancaria`;
  - saldo diário;
  - `/caixa` com banco ao lado do ERP;
  - alerta de certificado.
- Pronto quando:
  - a cadeia de saldo fechar por 10 leituras seguidas, ou cada quebra tiver causa identificada e documentada (o comportamento do banco é desconhecido);
  - não houver dado proibido em raw nem em log;
  - desligar a variável devolver a tela ao comportamento atual.
- Pede do cliente: criar a aplicação ou convidar nosso usuário, conforme a resposta do banco.

**Fase 2, casamento.**
- Escopo: exato e janela. Um para muitos por total se a sondagem mostrar agrupamento.
- Entregas: `/conciliacao`, alertas, leitura diária dos dois lados.
- Pronto quando:
  - num mês fechado a identidade por fluxo valer nas contas ligadas;
  - a amostra conferir com a revisão do financeiro do cliente;
  - a recarga dupla não mudar nada.
- Pede do cliente: uma pessoa para revisar.

**Fase 3, casos difíceis e fechamento das 9h.**
- Entregas: subconjunto, encargos, estorno, intragrupo, ajustes humanos.
- Pronto quando:
  - a nossa parte (leitura e processamento prontos antes das 9h) cumprir 20 dias úteis seguidos sem intervenção;
  - os alertas dispararem em caso forjado;
  - a queda do banco não derrubar o Caixa diário.
- O fechamento sem pendência falsa depende do horário de lançamento do cliente e é medido à parte.

**Fase 4, generalização.**
- Antes: pesquisa da API do banco do segundo cliente, que não foi feita para nenhum outro banco.
- Entregas:
  - contrato do adaptador com capacidades;
  - segunda fonte;
  - credencial por KMS ou Vault;
  - roteiro em docs/operacao.
- Pronto quando: um segundo tenant entrar só com cadastro e adaptador, sem mexer em casamento, marts, painel ou assistente.

## 6. Decisões que só você toma

1. **Exceção de dado bancário.** Recomendo aceitar, em decisão nova que cita a 0026. Entram saldo e movimento da conta da pessoa jurídica, sem número. Fora ficam o dado de contraparte e o texto do histórico.
2. **Caminho do piloto.** Recomendo a API direta sobre o núcleo neutro.
3. **Onde fica a chave privada e de quem é o certificado.** Recomendo a ordem da 4.4. Chave de e-CNPJ do cliente em Environment de repositório público só com o seu sim explícito.
4. **Execução diária sem revisor para o job do banco**, restrita à main protegida. Precisa ser decidida antes da fase 1, não da fase 2. Sem isso, alguém aprova toda manhã.
5. **Âncora do saldo.** Recomendo não trocar. O saldo do banco fica ao lado do saldo da 0032; a troca reabre a 0032.
6. **Grão por conta**, com o número em memória e na query do ERP. Recomendo por conta depois da sondagem, e uma leitura só do extrato.
7. **Passar a ler `checking-accounts` com chave opaca.** Recomendo sim. `accounts-balances` segue fora. Sem ele não há identidade por saldo, só por fluxo. Reabrir é sua escolha.
8. **`documentNumber` e `description` do ERP.** Recomendo manter fora até a sondagem.
9. **Arquivo como primeira fonte.** Recomendo não, mantendo 17/10.
10. **Calibração com um mês real em arquivo, local e fora do git.** Recomendo sim, se o cliente concordar.
11. **Autorizar a sondagem no ERP real e o cadastro no sandbox do banco.** O cadastro é criação de conta com aceite de termos e precisa do seu sim.
12. **Sessão da TV.** Recomendo perfil só de leitura, por tenant e empresa, restrito a views agregadas, sem mexer no segundo fator dos outros perfis. Pode ser decidida já, porque a TV não depende do banco.
13. **"Caixa do dono" inclui aplicação automática?** Depende do consultor.
14. **Decisão 4 de estrutura-saas.md.** Antes do segundo cliente com banco.
15. **Agregador.** Adiar. Parecer jurídico antes de qualquer contrato.
16. **Frequência da carga do ERP.** Não mudar agora. Volta antes da fase 2.
17. **Nomes do cliente e do consultor em documentos do repositório público.** Aparecem em 18 arquivos de docs/decisoes e docs/planejamento, a 0032 inclusive. Decidir se passam a usar "cliente piloto" e "consultor".
18. **Commit, push e migrations.** Seguem com você.

## 7. Perguntas

**Para o consultor.**
1. O fechamento é por conta ou por empresa?
2. Quem trata pendências, e a que horas o financeiro lança e concilia?
3. Como conciliam hoje: importando arquivo ou à mão?
4. Qual diferença é aceitável sem explicação, e com quantos dias a pendência vira alerta?
5. Na TV: consolidado ou por empresa? A aplicação automática conta como caixa?
6. Transferências entre empresas do grupo são frequentes?
7. As 9h são requisito desde o começo, ou semanal já atende?
8. A cobrança é por boleto com crédito em lote?

**Para o cliente.**
1. Quantas contas ativas por empresa, e em quais bancos?
2. Quem é o Master, e o dispositivo de segurança está ativo?
3. Aceita convidar um usuário externo? Se não, aceita emitir um A1 só para a integração?
4. O usuário de API do ERP pode receber `checking-accounts`?
5. O cadastro de contas no ERP tem banco, agência e conta iguais aos do banco?
6. Aplicação é conta separada no ERP?

**Para o banco.**
1. Há tarifa para Saldo e Extrato em produção, e como é cobrada?
2. O certificado precisa ser do CNPJ correntista? Usuário convidado pode usar certificado próprio? Aceita certificado ICP-Brasil que não seja e-CNPJ?
3. Uma aplicação cobre as empresas do grupo, ou é uma por CNPJ?
4. Como a aplicação descobre o CNPJ titular das contas devolvidas?
5. O `transactionId` é estável e único? Lançamento futuro ou provisionado aparece e muda?
6. Saldo e extrato são consistentes no mesmo instante? A aplicação automática aparece como linha?
7. Qual o caminho correto dos endpoints v2? Há código de erro que distinga "sem movimento" de rota inexistente?
8. Há cota diária? Há lista de IP?
9. Qual o prazo entre o pedido e a credencial?

## 8. Riscos

- **Chave de e-CNPJ do cliente em Environment de repositório público.** Maior risco. Mitigado só pela ordem de preferência da 4.4.
- **Agência e conta em URL de log público.** Mitigado por rota modelo, erro sem URL e teste.
- **Extrato gravado no tenant errado.** Mitigado pelo filtro de titularidade por chave opaca.
- **404 ambíguo virando "sem movimento".** Mitigado pela regra do saldo.
- **Parcelas de valor igual rolando o erro.** Mitigado por confiança baixa, idade do par e identidade por fluxo.
- **Banco agrupa e ERP detalha.** Antecipa o um para muitos para a fase 2.
- **Categoria inexistente na API do piloto.** Estorno e encargos perdem automação.
- **Filtro por conta do ERP não funcionar.** Recua para o grão por empresa.
- **Saldo e extrato inconsistentes, ou aplicação automática fora do extrato.** A cadeia quebra sem erro nosso.
- **`transactionId` instável.** Mitigado pela troca por dia e pela chave de ajuste independente.
- **Diferença de origem no ERP** (8 de 12 meses). A tela separa.
- **Sandbox diferente de produção.** A documentação avisa.
- **Prazo e tarifa desconhecidos.**
- **Aprovação diária e atraso do agendamento.**
- **Cota do ERP.** A leitura por conta e a releitura semanal ainda não foram medidas.
- **Expectativa.** O APO só lê.
- **Segundo banco.** Nenhuma API pesquisada. O algoritmo do saldo de fechamento é específico de banco que só dá o saldo do instante.
- **Rotação do segredo do HMAC.** Deixa ajustes órfãos.
- **Custo recorrente.** Certificado por CNPJ, tarifa e tratamento de alertas.

## 9. Fontes

**Oficiais do banco.**
- https://developer.santander.com.br/api-library
- https://developer.santander.com.br/api/overview/balance-and-statement
- https://developer.santander.com.br/api/user-guide/balance-and-statement
- https://developer.santander.com.br/faq
- https://developer.santander.com.br/partners
- https://www.santander.com.br/servicos-financeiros/solucoes-para-gestao-de-caixa/extrato-eletronico (lida pelo resumo da busca, não direto)
- https://www.santander.com.br/blog/open-finance-para-empresas

**Regulação.**
- https://normativos.bcb.gov.br/Lists/Normativos/Attachments/51028/Res_Conj_0001_v10_L.pdf
- https://www.bcb.gov.br/content/estabilidadefinanceira/especialnor/IN615.pdf
- https://estrutura.iti.gov.br/

**Terceiros (não oficiais).**
- https://kmee.com.br/blog/comparativo-apis-bancarias-erp-brasil-2026/
- https://ajuda.fortestecnologia.com.br/kb/pt-br/article/557398/como-configurar-a-conta-bancaria-do-santader-para-utilizar-o-ope
- https://ajuda.kobana.com.br/pt-BR/articles/9385571-como-pagar-boletos-e-contas-pela-api-do-santander
- https://www.pluggy.ai/en/pricing
- https://developers.belvo.com/docs/brazil-open-finance-network-limits
- https://documentacao.senior.com.br/gestaoempresarialerp/5.10.3/integracoes/van-bancaria/van-bancaria-integracao.htm
- https://atlaspublico.com.br/regulacao/bcb/resolucao-conjunta-21-2026
- https://capitalaberto.com.br/economia-e-financas/2026/12/open-finance-busca-destravar-adesao-das-empresas

**Repositório.**
- docs/decisoes/0006, 0022, 0023, 0025, 0026 e 0032
- supabase/migrations/0042, 0052, 0053, 0077, 0079 e 0082
- scripts/carregar_origem.py, cliente_origem.py, carregar_crm.py, campos_permitidos.py e sondar_origem.py
- .github/workflows/carga_controlada.yml
- docs/operacao/cliente-novo.md
- docs/planejamento/estrutura-saas.md e camadas-seguranca.md
- .claude/skills/erp-origem-api/referencias/api_webhooks.md

**Não confirmado em fonte oficial.**
- tarifa da API;
- certificado de terceiro ou de tipo aplicação;
- possibilidade de dois A1 simultâneos para o mesmo CNPJ;
- aplicação por grupo;
- como obter o titular da credencial;
- consistência entre saldo e extrato;
- lista de IP;
- prazo de liberação;
- "código da estação";
- tabela oficial de limites do Open Finance;
- art. 38, XX e art. 52-A da Resolução 21;
- preço e prazo de VAN;
- horário de entrega do CNAB;
- caminho de exportação de OFX;
- atraso do agendamento do Actions;
- volume e número de contas do piloto;
- qualquer API de outro banco.

## Apêndice: o que a revisão adversarial mudou na síntese

1. **Chave do cliente.** O A1 "dedicado" continua sendo um e-CNPJ com poder pleno. Virou a decisão mais pesada, com ordem de preferência (certificado nosso como convidado primeiro). A etapa "cliente entrega direto no Environment" saiu, porque o cliente não tem esse acesso.
2. **Conferência de dono.** A comparação por CNPJ não tinha mecanismo: a API não devolve o titular. Entrou o filtro por chave opaca cadastrada no tenant, que impede extrato de um cliente no tenant de outro. A ligação intragrupo ficou restrita aos CNPJs do mesmo tenant.
3. **Identidade de fechamento.** Por saldo e por conta ela não é calculável (ERP sem saldo, `accounts-balances` fora, âncora por empresa). Virou identidade por fluxo. Reabrir `accounts-balances` ficou como escolha sua.
4. **Âncora do Caixa diário.** O plano trocava a âncora pelo saldo do banco como se fosse detalhe técnico. Isso reabre a 0032 e erra com contas parciais. Agora o saldo do banco fica ao lado, e a troca é decisão sua.
5. **Frequência.** A fase 1 exigia 10 dias de cadeia de saldo com carga quinzenal, o que é contraditório. A fase 1 precisa de leitura diária do banco, e a decisão de rodar sem revisor veio para antes dela.
6. **Casamento.** Par exato virou contagem. Parcelas de valor igual ganharam confiança baixa e teste de falta. O tipo de operação saiu como chave. O subconjunto só sugere com solução única. O um para muitos pode subir para a fase 2 conforme a sondagem.
7. **404 e categoria.** O 404 só vale como "sem movimento" com saldo 200 e inalterado. Ficou registrado que a API do piloto não documenta categoria para contas próprias, o que enfraquece estorno e encargos.
8. **Leitura dupla do extrato do ERP.** Ler por empresa e por conta faria o hash alternar sob a mesma chave `id`. Agora é uma leitura só. Também corrigi "voltar a ler" `checking-accounts`: o carregador nunca leu.
9. **Segredo e jobs.** O HMAC precisa estar nos dois jobs e a chave privada só no do banco. Entraram dependência com hash travado e action com SHA fixo no job do banco, erro HTTP sem URL, termo de operador e roteiro de revogação.
10. **Critérios e segundo banco.** A fase 0 não fica mais refém da resposta do banco. O critério das 9h mede só a nossa parte. O adaptador declara capacidades. Ficou explícito que nenhuma API de outro banco foi pesquisada.