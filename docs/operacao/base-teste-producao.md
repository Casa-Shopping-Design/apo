# Base de teste na produção

Roteiro para ter, no banco de produção (`tqxg`, publicado em `app.apotecs.com.br`), um cliente de mentira com os dados fictícios da demo, para o João e os sócios testarem a produção de ponta a ponta sem tocar na Verg nem na Casa Design. Escrito em 02/12/2026, com a produção na migration 0059 e a `main` na 0068, e revisto em 03/12, quando o João escolheu levar a produção inteira para a `main`.

## O que é a base de teste

É um tenant a mais no mesmo banco dos clientes, com `finalidade = 'teste'`, as três obras da demo (Residencial Aurora, Parque das Águas e Torre Comercial Sul) e um usuário por perfil. Os dados entram pelo mesmo `carregar_demo.py` que alimenta a demo. O RLS que separa a Verg da Casa Design é o mesmo que separa a base de teste das duas, então usar a base de teste também testa o isolamento.

A outra leitura de "base de teste" seria um projeto Supabase separado, uma homologação. Ele isola mais, mas não testa a produção: teria outro Auth, outro gancho, outro SMTP e outro projeto na Vercel, e custaria mais um projeto no plano Pro. Para conferir o que o cliente vê em `app.apotecs.com.br`, o tenant dentro do `tqxg` responde melhor.

## O que protege os clientes reais

A migration 0069 cria a coluna `app.tenant.finalidade` (`cliente`, `demo` ou `teste`) e três regras no banco:

- A finalidade não muda depois que o tenant existe. Um cliente não vira teste, e o teste não vira cliente.
- Tenant de demo ou de teste não aceita linha em `app.origem_configuracao`. Sem ela, o botão de carga recusa o pedido, a agenda dos dias 1 e 15 não cria pedido e o controlador não reserva nada, mesmo um pedido gravado à mão. Nenhum job `Carga cliente-...` nasce para a base de teste.
- `public.ultima_carga()`, que alimenta `/api/saude`, ignora a base de teste. Carga velha ou com falha nela não acende o 503 do monitor. Hoje a produção responde `sem_agenda`, porque os dois clientes estão no modo manual, e continua assim.

No código, `carregar_demo.py` lê a finalidade antes de apagar qualquer coisa e para se o tenant for de cliente ou não existir no banco. Isso importa porque a carga da demo apaga o raw inteiro de cada endpoint antes de gravar. Sem a trava, um `TENANT_DEMO_ID` errado apontado para a produção apagaria o raw da Verg; com ela, o script sai com erro na primeira consulta e não apaga nada.

Os usuários de teste têm vínculo só com a base de teste. João, Braga e Arianne continuam com vínculo só na Verg e na Casa Design.

## Antes de começar: o esquema da produção

A 0069 vem depois de migrations que estão na `main` e ainda não foram aplicadas no `tqxg`. Por isso a produção vai inteira para a `main`: o banco recebe 0061, 0062, 0063, 0065, 0068 e 0069, e o branch `producao` avança até a `main`, com o painel do catálogo Moradas, caixa e contas a classificar. 0058, 0060, 0064, 0066 e 0067 não existem na `main` e não entram.

Conferido em 03/12, com o `tqxg` só em leitura e o resto no Supabase local:

- O `tqxg` na 0059 é igual, objeto por objeto, ao que as migrations do repositório criam até a 0059 (596 tabelas, views, funções, políticas, índices, gatilhos, restrições e permissões). Não há ajuste feito à mão no banco.
- Aplicar as seis migrations por cima da 0059 dá o mesmo esquema de um banco criado do zero com todas elas (641 objetos), que é o esquema em que o CI testa o painel da `main`.
- O painel da `main`, construído e aberto como diretor, mostra todas as telas sem erro com a demo completa e também sem nenhum dado contábil, que é o estado da Verg (11 obras, 1.483 parcelas, nenhuma empresa nem balancete) e da Casa Design (7 obras) hoje.
- Efeito nos dados dos clientes: a 0061 e a 0065 não acham nada para mudar, porque a produção não tem plano de contas nem mapa de contas; a 0068 apaga os 35 registros de saldo de conta corrente (13 da Verg e 22 da Casa Design) e a marca incremental desse endpoint.

Entre o `db push` e o fim do deploy do `producao` na Vercel, o painel antigo fica no ar sobre o esquema novo. A 0065 apaga as views do Fontes e Usos e recria a de empresas, então essas telas do painel antigo dão erro durante esses minutos. As outras telas não mudam. Por isso o avanço do `producao` vem logo depois do `db push`, num horário sem ninguém usando.

## Passo a passo

Todos os comandos rodam na pasta principal, `/Users/joaosena/Documents/painel-sienge-demo`, depois do merge e de `git pull` na `main`, porque o `db push` lê as migrations dessa pasta. Cada um é completo e lê a senha do banco no próprio comando, porque o botão do app abre um shell novo a cada comando. A `DATABASE_URL` passada na linha vale mais que a do `.env`, que aponta para o `xwqw`.

### 1. Commit, PR e merge

João: commit deste branch, PR e merge. O CI roda os testes pgTAP, inclusive `supabase/tests/finalidade_tenant.sql`.

### 2. Demo (`xwqw`) com a 0068 e a 0069

Antes da próxima Carga noturna (dia 15), porque o `carregar_demo.py` novo lê a coluna `finalidade` e para sem ela. A 0069 marca o tenant `demo` como `demo`. O dry-run tem de listar só 0068 e 0069; o `xwqw` já tem a 0061 a 0065.

```bash
cd /Users/joaosena/Documents/painel-sienge-demo && supabase db push --db-url "$(.venv/bin/python -c 'from dotenv import dotenv_values; print(dotenv_values(".env")["DATABASE_URL"])')" --dry-run
```

```bash
cd /Users/joaosena/Documents/painel-sienge-demo && supabase db push --db-url "$(.venv/bin/python -c 'from dotenv import dotenv_values; print(dotenv_values(".env")["DATABASE_URL"])')" --yes
```

Depois, Run workflow na Carga noturna (https://github.com/Casa-Shopping-Design/apo/actions/workflows/carga_noturna.yml). O Claude confere que terminou verde.

### 3. Produção (`tqxg`) com a 0061 a 0069 e o painel da `main`

O dry-run lista o que vai entrar; tem de ser 0061, 0062, 0063, 0065, 0068 e 0069, nessa ordem.

```bash
cd /Users/joaosena/Documents/painel-sienge-demo && supabase db push --db-url "$(security find-generic-password -s apo-tqxg-db-url -w)" --dry-run
```

```bash
cd /Users/joaosena/Documents/painel-sienge-demo && supabase db push --db-url "$(security find-generic-password -s apo-tqxg-db-url -w)" --yes
```

Logo em seguida, o painel:

```bash
cd /Users/joaosena/Documents/painel-sienge-demo && git fetch origin && git push origin origin/main:refs/heads/producao
```

O push só avança o branch se o `producao` for ancestral da `main`, o que é o caso hoje; não precisa de `--force`. A Vercel publica o `apo-producao` sozinha, em uns dois minutos.

Claude, só leitura: as seis versões em `supabase_migrations.schema_migrations`, Verg e Casa Design com finalidade `cliente`, `ultima_carga()` em `sem_agenda`, e `/entrar` e `/api/saude` respondendo em `app.apotecs.com.br`.

### 4. Contas de teste no Auth da produção

João, em https://supabase.com/dashboard/project/tqxgwfkpnbbwtwtdjdtf/auth/users, Add user, Create new user, com Auto Confirm User ligado. Uma conta por perfil, senha gerada e guardada no gerenciador de senhas:

| Conta | Perfil | O que vê |
| --- | --- | --- |
| `diretor.teste@apotecs.com.br` | diretor | As três obras, empresas, DRE, monitor de carga; exige segundo fator |
| `financeiro.teste@apotecs.com.br` | financeiro | Igual ao diretor nos dados; exige segundo fator |
| `socio.teste@apotecs.com.br` | leitura | As três obras por vínculo, como um sócio |
| `gerente.teste@apotecs.com.br` | gerente de obra | Só o Residencial Aurora |

Os endereços são do domínio da empresa e não têm caixa de entrada. Com Auto Confirm, nada precisa chegar por e-mail. A recuperação de senha não funciona nessas contas; se uma senha se perder, troque pelo Dashboard.

### 5. Cadastro da base de teste

```bash
cd /Users/joaosena/Documents/painel-sienge-demo && DATABASE_URL="$(security find-generic-password -s apo-tqxg-db-url -w)" .venv/bin/python scripts/cadastrar_base_teste.py --diretor-email diretor.teste@apotecs.com.br --financeiro-email financeiro.teste@apotecs.com.br --leitura-email socio.teste@apotecs.com.br --gerente-email gerente.teste@apotecs.com.br
```

A saída começa com `banco: aws-0-sa-east-1.pooler.supabase.com` e termina com o `tenant_id`, que entra no passo 6. Conta que ainda não existe aparece como "conta não existe"; crie no passo 4 e rode o mesmo comando de novo, que não duplica nada.

### 6. Dados fictícios

Os geradores têm semente fixa e refazem os mesmos arquivos em `dados/`, fora do git. Troque `TENANT_DA_BASE_TESTE` pelo `tenant_id` do passo 5.

```bash
cd /Users/joaosena/Documents/painel-sienge-demo && .venv/bin/python scripts/gerar_dados_demo.py && .venv/bin/python scripts/gerar_dados_complementares.py && .venv/bin/python scripts/gerar_dados_contabeis.py
```

```bash
cd /Users/joaosena/Documents/painel-sienge-demo && DATABASE_URL="$(security find-generic-password -s apo-tqxg-db-url -w)" TENANT_DEMO_ID=TENANT_DA_BASE_TESTE .venv/bin/python scripts/carregar_demo.py
```

Se o id estiver errado, o script para na primeira linha com "tem finalidade cliente" ou "nao existe neste banco", antes de apagar qualquer coisa. No ensaio local a carga gravou 33.057 linhas de raw, e a segunda rodada não duplicou nada.

`gerar_dados_complementares.py` reescreve `dados/complementos/defaulters-receivable-bills-by-aging.json`, que está no git, porque a inadimplência depende da data do dia. Descarte a mudança depois:

```bash
cd /Users/joaosena/Documents/painel-sienge-demo && git checkout -- dados/complementos/defaulters-receivable-bills-by-aging.json
```

### 7. Conferência do isolamento

Claude, ou João, só leitura. O script assume a sessão de cada vínculo vivo do banco, como o painel faz, e conta em toda tabela e view que o usuário logado pode ler as linhas de outro tenant. Roda numa transação somente leitura e não grava nada.

```bash
cd /Users/joaosena/Documents/painel-sienge-demo && DATABASE_URL="$(security find-generic-password -s apo-tqxg-db-url -w)" .venv/bin/python scripts/conferir_isolamento_tenants.py
```

Toda linha precisa sair `ok`, e a saída termina com código 0. `VAZAMENTO` lista a relação e o número de linhas; nesse caso, suspenda a base de teste (passo 9) e chame o Claude antes de qualquer outro uso. As três relações do fim da saída (`marts.composicao_relatorio`, `marts.linha_relatorio`, `marts.linha_resultado`) são o catálogo de linhas da DRE, igual para todos os clientes.

### 8. Uso

Em https://app.apotecs.com.br/entrar, com cada conta. Diretor e financeiro cadastram o aplicativo de segundo fator no primeiro login. O menu mostra "Base de Teste APO" como nome do cliente.

Vale conferir, por perfil:

- diretor: as três obras na visão geral, DRE, balanço, fluxo de caixa, `/carga` recusando o pedido com "Cliente ainda sem configuração de carga";
- financeiro: os mesmos números do diretor;
- sócio: as três obras e a DRE, sem segundo fator obrigatório;
- gerente: só o Residencial Aurora, inclusive no assistente.

Cada pergunta ao assistente gasta a chave da Anthropic da produção e conta na cota do dia da base de teste, que é separada da cota dos clientes.

Os números da demo dependem do dia da carga (vencidas, posição da DRE do mês). Para atualizar, rode de novo os dois comandos do passo 6.

### 9. Suspender ou apagar

Suspender fecha o acesso das quatro contas na hora e mantém os dados:

```sql
update app.tenant set status = 'suspenso' where conta_origem = 'base-teste';
```

Para apagar, pelo SQL Editor do `tqxg` (https://supabase.com/dashboard/project/tqxgwfkpnbbwtwtdjdtf/sql/new):

```sql
update app.tenant set status = 'inativo' where conta_origem = 'base-teste' and finalidade = 'teste';
select app.excluir_tenant(id) from app.tenant where conta_origem = 'base-teste' and finalidade = 'teste';
```

Depois apague as quatro contas em Authentication, Users. O filtro por `finalidade = 'teste'` impede que um erro de digitação no nome alcance um cliente.

## O que não foi verificado

- Nada foi gravado no `xwqw` nem no `tqxg`; no `tqxg` houve só leitura, em transação somente leitura. O ensaio das migrations e do painel foi no Supabase local, num banco separado do compartilhado entre os worktrees.
- O build do `apo-producao` na Vercel e o login real em `app.apotecs.com.br` depois do avanço do `producao`.
- O texto exato que a tela `/carga` mostra para o tenant sem configuração. A mensagem do banco é a citada no passo 8.
