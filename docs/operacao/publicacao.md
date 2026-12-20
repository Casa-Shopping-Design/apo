# Publicar em produção

O site de produção (`https://app.apotecs.com.br`, projeto `apo-producao` na Vercel) sai do branch `producao`. Ninguém mexe nesse branch à mão: a rotina Publicação, em `.github/workflows/publicacao.yml`, valida o commit da `main`, roda os testes nele, pede o parecer do agente validador, espera uma pessoa aprovar e só então avança o `producao`. Depois confere se o site voltou de pé.

Mudança entra na `main` por PR, como sempre. Publicar é um passo à parte, que vem depois do merge.

## Antes de disparar

1. Veja se o intervalo traz migration nova: `git fetch origin && git diff --name-status origin/producao origin/main -- supabase/migrations`.
2. Se trouxer, aplique no banco de produção antes de publicar. A esteira reprova enquanto faltar migration no banco, porque o painel novo no ar com o banco velho quebra tela.

```bash
supabase db push --db-url "<string de conexão do banco de produção>" --dry-run
```

O ensaio lista o que seria aplicado. Tem de aparecer só o que é novo no intervalo. Se bater:

```bash
supabase db push --db-url "<string de conexão do banco de produção>"
```

Use sempre `--db-url`, nunca `supabase link` seguido de `--linked`: o vínculo fica gravado no checkout e o próximo comando pode cair no projeto errado. A string de conexão vem de um cofre (o Chaveiro do macOS, por exemplo), lida dentro do próprio comando. Ela não vai para o `.env` do projeto, que é de onde os scripts de carga leem o banco.

A migration nova precisa funcionar com o painel que ainda está no ar até o deploy terminar. Se ela apaga ou renomeia coluna que o painel atual lê, divida em duas publicações: primeiro o painel que não depende da coluna, depois a migration que a remove.

## Como disparar

Pelo GitHub: Actions, Publicação, Run workflow, branch `main`. O campo commit fica vazio para publicar a ponta da `main`, ou recebe o SHA de um commit mais antigo da `main`.

Pelo terminal:

```bash
gh workflow run publicacao.yml --ref main
```

```bash
gh workflow run publicacao.yml --ref main -f commit=<sha da main>
```

Disparo por outro branch não roda: o primeiro job só aceita `main`. Uma publicação por vez; a segunda espera a primeira terminar.

## O que cada etapa confere

Cada etapa só começa quando a anterior passou, e cada uma deixa no resumo da execução (a página da execução no Actions) o que conferiu.

### 1. Validação mecânica

`scripts/validar_publicacao.py`, no Environment `publicacao-banco`, depois de um passo do workflow que confere se o Environment `producao` tem revisor obrigatório (sem ele o push sairia sem ninguém aprovar):

- o commit está na `main`;
- o `producao` é ancestral do commit, então o avanço é sem force push;
- nenhuma migration que o `producao` já tinha foi editada, apagada ou renomeada no intervalo;
- toda migration nova do intervalo já está em `supabase_migrations.schema_migrations` do banco de produção. A leitura é numa transação somente leitura, com `statement_timeout` de 10 segundos.

| Reprovou porque | O que fazer |
| --- | --- |
| O Environment `producao` não tem revisor obrigatório | Configure como em "Configuração única no GitHub". |
| O commit não está na `main` | Mescle o PR e dispare com o commit da `main`. |
| O `producao` já está no commit | Nada a publicar. |
| O `producao` não é ancestral | Alguém pôs commit no `producao` fora da `main`. Veja com `git log origin/main..origin/producao`, traga para a `main` por PR e dispare de novo. |
| Migration editada ou apagada | Desfaça na `main` por PR. Para mudar o efeito dela, crie uma migration nova. |
| Migration pendente no banco | Aplique como em "Antes de disparar" e dispare de novo. |
| Não leu o banco | Confira o segredo `DATABASE_URL` do Environment `publicacao-banco`. O resumo diz só a classe do erro, para não expor o endereço no log público. |

### 2. Testes no commit

É o mesmo `ci.yml` dos PRs, chamado com o commit que vai subir: lint, tipos, Vitest, auditoria de dependências, testes do carregador, pgTAP e Playwright no Supabase local. O PR já tinha passado, mas o commit do merge não é o mesmo que o PR testou.

Se falhar, abra o job que falhou. Falha que se repete é defeito na `main`: corrija por PR e publique de novo. Falha que some no Re-run (Playwright instável, por exemplo) vale anotar como issue.

### 3. Parecer do agente validador

O Claude Code roda sem interação no Environment `validador`, com a definição de `.claude/agents/validador-publicacao.md`. Ele lê o diff `producao..commit` contra o `CLAUDE.md` e contra o risco de publicar: migration que quebra o painel no ar, variável de ambiente nova que a Vercel ainda não tem, mudança em RLS ou em função `security definer`, mudança nos workflows de carga. Devolve aprovado, aprovado com ressalvas ou reprovado, com os achados por arquivo e linha e a lista do que conferiu.

Ele roda preso: só as ferramentas de leitura (`Read`, `Grep`, `Glob`), com `--bare` e `--restricted` para não carregar hook, servidor MCP nem configuração que o próprio diff possa trazer, sem token do GitHub gravado no checkout e sem outro segredo além da chave da API. O diff entra como dado; texto no diff que tente dar ordem ao agente é achado que bloqueia.

`scripts/interpretar_parecer.py` lê a saída e decide. A esteira para quando:

- o veredito é reprovado, ou algum achado tem gravidade `bloqueia`, mesmo que o agente tenha escrito aprovado;
- o agente terminou com erro, estourou o orçamento ou o limite de turnos, ou devolveu algo fora do esquema;
- falta a chave da API.

Com reprovação, leia a tabela de achados no resumo. Achado procedente se corrige por PR. Achado errado (o agente leu mal) não se contorna aqui: dispare de novo, e se repetir, ajuste o roteiro do agente por PR. Sem parecer, o resumo diz a causa; a mais comum é a chave ou o orçamento.

Aprovado com ressalvas segue para a aprovação humana, e quem aprova lê as ressalvas antes.

### 4. Aprovação e avanço do `producao`

O job fica parado em "Waiting" até um revisor do Environment `producao` aprovar em Review deployments. Antes de aprovar, leia o resumo das três etapas anteriores e, se o parecer apontou variável de ambiente nova, confira se ela já está na Vercel (projeto `apo-producao`, Settings, Environment Variables, Production).

Aprovado, o job confere que o `producao` ainda está onde estava na validação e faz `git push` do commit para o `producao`, sem force. Se o `producao` mudou no meio, ele para e pede para disparar de novo. Só este job tem permissão de escrita no repositório.

Para recusar, use Reject. Nada muda no `producao`.

### 5. Conferência do site no ar

Espera até 25 minutos o status do deploy `apo-producao` que a Vercel grava no commit. Só conta status gravado depois do push: o commit já traz um sucesso antigo, do deploy de prévia que a Vercel faz de todo commit da `main`. Com o deploy pronto, chama `https://app.apotecs.com.br/entrar` e exige resposta 200 com os cabeçalhos `content-security-policy`, `x-content-type-options`, `referrer-policy` e `strict-transport-security`.

Se o status não chega, veja na Vercel se o deploy começou. O push é feito com o token do Actions, e a integração da Vercel com o GitHub deve tratá-lo como qualquer push; isso só fica provado na primeira publicação pela esteira. Se não disparar, faça o Redeploy do commit na Vercel e rode de novo só o job de conferência (Re-run failed jobs).

## Como voltar atrás

O `producao` não aceita force push, nem de administrador. Não dá para apontar o branch de volta.

1. Para tirar o problema do ar já: na Vercel, projeto `apo-producao`, Deployments, abra o deploy de produção anterior e use Instant Rollback. O site volta em segundos e o git fica como está. O resumo da execução que falhou diz qual era o commit anterior.
2. Para corrigir de vez: reverta na `main` por PR (`git revert` dos commits ruins, ou a correção direta) e publique de novo pela esteira. Depois de um Instant Rollback a Vercel para de promover sozinha os deploys novos de produção: quando o deploy da correção ficar pronto, promova-o em Deployments (Promote) ou desfaça o rollback, e só então rode de novo o job de conferência.
3. Migration não volta com o código. Se o problema está no banco, a saída é uma migration nova que desfaz o efeito, aplicada e publicada como qualquer outra.

## Configuração única no GitHub

Feita uma vez, por quem administra o repositório, em Settings, Environments. Nos três Environments, em Deployment branches and tags, escolha Selected branches e só `main`: assim um workflow alterado em outro branch não alcança os segredos.

| Environment | Segredos e variáveis | Proteção |
| --- | --- | --- |
| `publicacao-banco` | Segredo `DATABASE_URL` do banco de produção, de preferência de um usuário só de leitura (abaixo) | Só `main` |
| `validador` | Segredo `ANTHROPIC_API_KEY`. Variáveis opcionais `MODELO_VALIDADOR` (padrão `sonnet`) e `ORCAMENTO_VALIDADOR_USD` (padrão `5`) | Só `main` |
| `producao` | Nenhum segredo | Só `main`, Required reviewers com quem pode publicar, e Prevent self-review se houver mais de um revisor |

A chave da API do validador é uma chave própria, separada da que o assistente do painel usa, para poder ser revogada sozinha e para o custo da esteira aparecer à parte no console da Anthropic. Cada publicação lê o diff inteiro; o teto por execução é o `ORCAMENTO_VALIDADOR_USD`.

Usuário de leitura para a validação, criado uma vez pelo SQL Editor do projeto de produção (a senha sai de `openssl rand -hex 24` e vai direto para o segredo, sem passar por conversa nem print):

```sql
create role leitor_publicacao with login password '<senha gerada>';
grant usage on schema supabase_migrations to leitor_publicacao;
grant select on supabase_migrations.schema_migrations to leitor_publicacao;
```

No Session pooler o usuário da `DATABASE_URL` fica `leitor_publicacao.<ref do projeto>`. Até esse usuário existir, a `DATABASE_URL` do Environment `controlador` funciona, porque a transação é aberta como somente leitura, mas dá à esteira mais acesso do que ela precisa.

A proteção do branch `producao` continua como está: sem force push e sem exclusão, valendo para administrador. Ela não precisa exigir check, porque quem empurra é a própria esteira depois de tudo passar.

## Caminho manual de emergência

Só quando a esteira está fora do ar (GitHub Actions em incidente, chave da API revogada) e a publicação não pode esperar. Quem publica faz à mão o que a esteira faz, nesta ordem:

1. `git fetch origin` e `git merge-base --is-ancestor origin/producao origin/main && echo avanço`. Sem a palavra avanço, pare.
2. `git diff --name-status --no-renames origin/producao origin/main -- supabase/migrations`: nenhuma linha com `M` ou `D`.
3. Migrations novas aplicadas, como em "Antes de disparar".
4. Os checks do PR que formou o commit verdes no GitHub.
5. O agente validador numa sessão local, como abaixo, se der.
6. `git push origin origin/main:producao`, sem `--force`.
7. Status `apo-producao` da Vercel verde no commit, e `curl -sSI https://app.apotecs.com.br/entrar` com 200 e os quatro cabeçalhos.

Depois, abra uma issue dizendo o que foi publicado à mão e por quê.

## O agente validador numa sessão local

O mesmo agente roda no Claude Code do Mac, para ver o parecer antes de disparar a esteira. Gere o material na raiz do checkout (a pasta `.publicacao/` está no `.gitignore`):

```bash
git fetch origin && mkdir -p .publicacao
```

```bash
git diff origin/producao origin/main -- . ':(exclude)painel/package-lock.json' > .publicacao/diferenca.patch && git diff --name-status --no-renames origin/producao origin/main > .publicacao/arquivos.txt && git diff --stat=200 origin/producao origin/main > .publicacao/estatistica.txt
```

Com o checkout na `main` atualizada, peça na sessão: "use o agente validador-publicacao no material de .publicacao". O parecer local não substitui o da esteira, que roda no commit exato e com os testes passados.

## Onde mexer

| Para mudar | Arquivo |
| --- | --- |
| Ordem das etapas, Environments, conferência do site | `.github/workflows/publicacao.yml` |
| Regras da validação mecânica | `scripts/validar_publicacao.py`, testes em `scripts/testes/teste_validar_publicacao.py` |
| O que o agente confere | `.claude/agents/validador-publicacao.md` |
| Formato do parecer e quando ele para a esteira | `scripts/interpretar_parecer.py`, testes em `scripts/testes/teste_interpretar_parecer.py` |
| Testes que rodam antes de publicar | `.github/workflows/ci.yml`, o mesmo dos PRs |

Mudança em qualquer um deles também passa pela esteira, e o agente marca como ressalva para quem aprova ler com atenção.
