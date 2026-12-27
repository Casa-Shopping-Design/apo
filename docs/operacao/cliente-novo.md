# Cliente novo na produção

Roteiro para colocar uma construtora no APO, do usuário de API no ERP até a primeira carga conferida. Vale para o projeto de produção (Supabase em São Paulo, painel em `app.apotecs.com.br`). A demo tem roteiro próprio em `docs/operacao/publicar-demo.md`.

Três pessoas participam. O cliente cria o usuário de API no ERP dele. O João roda o que pede credencial ou aprovação (teste de credencial, sondagem, secrets, aprovação da carga). O Claude prepara comandos, lê as saídas e confere o banco.

## Endereço de acesso

Hoje todo cliente entra pela mesma página, https://app.apotecs.com.br/entrar. O login grava no JWT o `tenant_id` do vínculo do usuário, e o RLS mostra só os dados daquele cliente. Quem tem conta em um cliente não enxerga outro, qualquer que seja o endereço.

O cliente também pode ter endereço próprio, `<cliente>.apotecs.com.br` (`docs/planejamento/subdominio-por-cliente.md`). Desde a migration 0086 o painel confere o endereço: a tela de entrar mostra o nome do cliente, e quem entra no endereço de outro cliente vê uma página com o link do endereço certo. A conferência só vale com a variável `PAINEL_DOMINIO_BASE=apotecs.com.br` no projeto de produção da Vercel. Sem ela, não cadastre subdomínio: o endereço abriria sem conferência nenhuma. O cadastro está no passo 4.

## Antes de começar

Confira três coisas antes de gastar cota do cliente.

O repositório precisa estar público, ou a organização no GitHub Team. No plano free com repositório privado, o GitHub ignora os secrets de Environment e o revisor obrigatório, e a carga roda sem `DATABASE_URL` nem credencial do ERP. Foi o que travou a carga de 23/11.

O cliente precisa ser incorporadora. O painel lê obra a partir de empreendimento do tipo 1 (obra e centro de custo) ou 2 (obra). Empreendimento do tipo 3 ou 4 é centro de custo administrativo e fica fora, junto com as unidades e os contratos dele. Base de locação, como a da shoppingdesign, carrega o raw e deixa o staging vazio.

O pacote de API do cliente precisa ser conhecido. A cota padrão do cadastro é de 1000 chamadas REST por dia, e a shoppingdesign cortou na 101ª. Peça ao cliente o número do pacote ou confira na tela de consumo da API no ERP.

## 1. Usuário de API no ERP

O cliente cria um usuário de API só para o APO e libera apenas REST, sem Bulk: `companies`, `cost-centers`, `enterprises`, `units`, `indexers`, `price-tables`, `sales-contracts`, `real-estate-map`, `building-projects/progress-logs`, `accounts-statements`, `bills`, `building-cost-estimations`, `accounts-receivable`, `trial-balance` e `accountancy`.

A senha vai direto para o João, nunca por grupo de mensagem nem print. Senha que apareceu em conversa ou imagem é trocada antes da primeira carga.

Anote a conta de origem, que é o subdomínio da base no ERP (letras minúsculas, dígitos e hífen). Ela vira o nome do cliente no banco e do Environment no GitHub.

## 2. Teste de credencial e sondagem

No terminal do João, sem passar a senha por argumento:

```bash
python3 scripts/testar_credencial_origem.py --gateway https://GATEWAY --subdominio CONTA_ORIGEM --usuario USUARIO
```

O teste faz no máximo três chamadas e diz se o Basic entra. Com 200, rode a sondagem com as variáveis `ORIGEM_*` exportadas no terminal:

```bash
python scripts/sondar_origem.py --plano carga
```

As respostas ficam em `dados/brutos/`, fora do git. O Claude lê só status e nomes de campo e responde quatro perguntas:

- algum recurso deu 403 e precisa ser liberado?
- quantos empreendimentos são do tipo 1 ou 2, e as unidades estão neles?
- `sales-contracts` trouxe contrato?
- quantas chamadas a carga completa vai pedir, contra o pacote do cliente?

Se a resposta da segunda pergunta for zero, pare aqui e converse com o cliente antes de cadastrar.

## 3. Environment no GitHub

Em https://github.com/Casa-Shopping-Design/apo/settings/environments/new, crie `cliente-<conta_origem>`. O nome tem de ser exatamente esse, porque é o que o controlador monta.

- Deployment branches: só `main`.
- Required reviewer: João.
- Secrets: `DATABASE_URL` da produção (Session pooler, porta 5432), `ORIGEM_URL_BASE` (sem `/public/api/v1`), `ORIGEM_USUARIO` e `ORIGEM_SENHA`.
- Variável: `ORIGEM_AUTENTICACAO` com `basic`.

Cole os secrets pela página, um de cada vez, e confira o nome de cada um na lista depois de salvar.

## 4. Cadastro no banco de produção

Com a `DATABASE_URL` da produção lida sem eco no terminal:

```bash
read -s DATABASE_URL && export DATABASE_URL
python scripts/cadastrar_cliente.py --conta-origem CONTA_ORIGEM --razao-social "RAZAO_SOCIAL" --cnpj CNPJ --modo-carga manual --cota-diaria-rest COTA_DO_PACOTE
```

`COTA_DO_PACOTE` é o número de chamadas REST por dia do pacote do cliente; sem ele, o padrão é 1000. Rodar de novo com os mesmos argumentos não muda nada, e argumento omitido mantém o valor que já está no banco. Os demais ajustes (`--inicio-contabil`, `--empresas-contabeis`, `--indexador-correcao`, `--janela-inicial-dias`) aparecem em `python scripts/cadastrar_cliente.py --help`. Os dois comandos usam o Python do `.venv` do projeto, que já tem o `psycopg`.

### Endereço próprio do cliente

Opcional, e só depois de `PAINEL_DOMINIO_BASE` estar no projeto de produção da Vercel. O nome tem de 3 a 30 caracteres, só letras minúsculas, dígitos e hífen, começa por letra, não termina em hífen e não tem dois hifens seguidos. Nome de outro cliente e nome reservado (lista em `docs/planejamento/subdominio-por-cliente.md`) são recusados pelo banco.

1. Gravar o subdomínio:

```bash
python scripts/cadastrar_cliente.py --conta-origem CONTA_ORIGEM --subdominio NOME
```

2. No projeto de produção da Vercel, Settings, Domains, adicionar `NOME.apotecs.com.br` e anotar o destino do `CNAME` que a página mostra.
3. No Registro.br, criar o `CNAME` de `NOME` para esse destino e esperar a Vercel emitir o certificado.
4. No Supabase de produção, Authentication, URL Configuration, acrescentar `https://NOME.apotecs.com.br/**` em Redirect URLs. Endereço exato, sem curinga; o motivo está no fim de `docs/planejamento/subdominio-por-cliente.md`.
5. Conferir: `https://NOME.apotecs.com.br/entrar` mostra a razão social do cliente, um usuário do cliente entra e vê os dados, e um usuário de outro cliente cai na página de endereço errado.

Quem já estava logado continua com o token antigo por até uma hora; sair e entrar de novo resolve. Trocar o subdomínio de um cliente repete os passos 2 a 4 para o nome novo e tira o antigo do Registro.br e da Vercel no mesmo dia. O resumo semanal só leva o endereço do cliente com a variável `PAINEL_DOMINIO_BASE` criada nas variables do repositório no GitHub; sem ela o link é o do `PAINEL_URL_BASE`.

## 5. Diretor

O primeiro diretor de cada cliente ainda sai do Dashboard, porque a tela de usuários só abre para quem já é diretor:

1. No Dashboard do Supabase de produção, Authentication, Users, Invite user, com o e-mail do diretor. O link leva a `/auth/confirmar`, onde ele define a senha. Sem SMTP próprio configurado, o e-mail pode não chegar; nesse caso, Add user com Auto Confirm e senha provisória de 12 caracteres ou mais, entregue em mãos.
2. Rodar de novo o cadastro com `--diretor-email EMAIL_DO_DIRETOR`.
3. No primeiro login, o diretor cadastra o aplicativo de segundo fator. Sem ele, diretor e financeiro não leem nada.

Depois disso o diretor cuida do resto pela tela Usuários (`/usuarios`, grupo Administração do menu), com o segundo fator confirmado:

- Convida pelo e-mail, com perfil e obras. Quem ainda não tem conta recebe o e-mail para criar a senha. O acesso só começa quando a pessoa entra no painel e aceita o convite na faixa do topo; quem já tem conta no APO (consultor de outro cliente) aceita do mesmo jeito, sem e-mail novo, e precisa ser avisado pelo diretor. O convite vale 7 dias, e convidar de novo renova o prazo. A tela mostra a mesma resposta para e-mail com e sem conta.
- Troca o perfil, libera e retira obra, bloqueia e reativa conta. Diretor e financeiro veem todas as obras, então a lista de obras só vale para comercial, gerente de obra e leitura.
- Ninguém muda o próprio perfil nem bloqueia a própria conta, e o cliente sempre fica com um diretor ativo.
- O bloqueio vale para a conta inteira, então quem tem acesso a mais de um cliente só é bloqueado pelo suporte. Bloquear pede confirmação, apaga as sessões da pessoa, fecha os dados na hora e faz o Auth recusar a próxima entrada.
- Toda mudança aparece na Auditoria do cliente: convite, convite aceito, recusado ou cancelado, acesso criado, perfil alterado, obra liberada ou retirada, conta bloqueada ou reativada.

O convite depende de `SUPABASE_SERVICE_ROLE_KEY` nas variáveis do projeto da Vercel, só no servidor (nunca com prefixo `NEXT_PUBLIC_`), e de SMTP configurado no Auth de produção. Sem a chave, o convite fica registrado, a tela avisa que o e-mail não saiu e as outras ações continuam funcionando. O plano do cliente (`app.plano.max_usuarios`) limita o número de pessoas, somando quem tem acesso e os convites vivos; sem plano, não há limite.

## 6. Primeira carga

O diretor pede a carga pelo botão em `/carga`. Se ainda não houver diretor, o Claude cria o pedido como dono do banco, com o sim do João.

Enquanto a variável `CARGA_CONTROLADA_ATIVA` não for `true`, o controlador só roda à mão: Run workflow em https://github.com/Casa-Shopping-Design/apo/actions/workflows/carga_controlada.yml. Ele reserva o pedido e cria o job `Carga cliente-<conta_origem>`, que espera a aprovação do João.

Em 24/11 a aprovação pela tela não chegou ao GitHub e não mostrou erro. Se a run continuar em `waiting` depois de aprovar, aprove pelo terminal:

```bash
gh api repos/Casa-Shopping-Design/apo/actions/runs/RUN_ID/pending_deployments --jq '.[].environment.id'
```

```bash
gh api -X POST repos/Casa-Shopping-Design/apo/actions/runs/RUN_ID/pending_deployments -F "environment_ids[]=ENVIRONMENT_ID" -f state=approved -f comment="Primeira carga"
```

O Claude acompanha o pedido em `app.carga_pedido` e as chamadas em `app.requisicao_registro`, e confere raw, staging e marts no fim.

## 7. Segunda carga e conferência

Uma segunda carga logo depois confirma que nada duplicou: contagem de `raw.registro` por endpoint igual, marcas avançadas, staging com o mesmo número de linhas. O Braga confere os números do painel contra o ERP, obra por obra. Divergência volta para o Claude antes de o cliente receber acesso de outros usuários.

## 8. Agenda

Para a carga dos dias 1 e 15, rode o cadastro com `--modo-carga agendado --horario-carga 22:00` (a carga sai entre 22h e meia-noite, depois do expediente) e ligue `CARGA_CONTROLADA_ATIVA=true` em https://github.com/Casa-Shopping-Design/apo/settings/variables/actions. A variável vale para todos os clientes de uma vez.

## Quando a carga para

Cota esgotada: o ERP devolve 429 com Retry-After, e a carga termina como "cota diária esgotada" sem dormir com a transação aberta. O raw do que já veio fica gravado. Na carga seguinte, o carregador põe na frente as tarefas que ficaram sem carga, então um pacote pequeno completa a base em alguns dias.

Títulos a pagar com cota curta: a tarefa `bills` grava os títulos que leu por inteiro e guarda o ponto em `app.carga_retomada`. O pedido termina com "cota diária esgotada; bills: N de T títulos lidos no ciclo", e o pedido seguinte continua do ponto (ADR 0025). Na primeira carga o a pagar só aparece no painel quando o último título é lido. As parcelas a receber e o balancete também gravam o que leram e continuam no pedido seguinte; o a receber não deixa linha em `app.carga_retomada`, porque o próprio raw diz quais títulos já vieram. Para ver onde as outras duas estão (no balancete o código é empresa × 1.000.000 + aaaamm):

```sql
select endpoint, iniciada_em, ultimo_id_origem, atualizado_em from app.carga_retomada where tenant_id = '<tenant>';
```

Rateio de obra suspenso: depois de 30 títulos seguidos sem apropriação de obra, a carga para de pedir `bills/{id}/buildings-cost` e avisa no relatório. A cada 30 dias ela confere 5 títulos por conta própria. Para voltar a pedir antes disso, apague a linha; as cargas seguintes releem só o rateio dos títulos que ficaram sem ele, uma chamada por título:

```sql
delete from app.sub_recurso_origem where tenant_id = '<tenant>' and sub_recurso = 'bills/buildings-cost';
```

Se a base tem obra e a suspensão foi engano, grave `presente` no lugar de apagar. A carga não suspende de novo sozinha:

```sql
insert into app.sub_recurso_origem (tenant_id, sub_recurso, situacao) values ('<tenant>', 'bills/buildings-cost', 'presente')
on conflict (tenant_id, sub_recurso) do update set situacao = 'presente', atualizado_em = now();
```

Raw cheio e staging vazio: quase sempre é empreendimento fora dos tipos 1 e 2, ou `app.centro_custo` sem as obras. Compare os tipos em `raw.registro` do endpoint `enterprises` com as linhas de `app.centro_custo` do tenant.

Pedido preso em `reservado`: o controlador expira pedido sem batimento há mais de 30 minutos na passagem seguinte. Antes de criar outro, confirme que a run antiga foi cancelada.

## Saída de um cliente

1. Marcar o tenant como `inativo`, para a carga parar.
2. Rodar `app.excluir_tenant`, que apaga app, raw e staging do cliente. Contas de login saem pelo Dashboard.
3. Apagar o Environment `cliente-<conta_origem>` no GitHub.
4. Pedir ao cliente que desative o usuário de API no ERP.
5. Se o cliente tiver subdomínio, tirar o CNAME do Registro.br e o domínio da Vercel no mesmo dia, para ninguém aproveitar o endereço.

## O que ainda é manual

Cadastro do cliente, criação do primeiro diretor e aprovação da carga passam pelo terminal e pelo Dashboard. Dá conta dos primeiros clientes. Os outros usuários já saem da tela Usuários. O endereço próprio também é manual: uma linha de comando, um `CNAME`, um domínio na Vercel e uma Redirect URL por cliente. Antes de crescer, entra uma tela de cadastro de cliente que substitua os passos 3 a 5.
