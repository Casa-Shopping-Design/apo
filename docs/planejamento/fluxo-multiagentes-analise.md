# Fluxo multiagentes: o que já existe, o que falta e em que ordem

10/12/2026. Levantamento feito na main (966e1cb) e no commit d5de14a do worktree `onde-paramos-d5e831`, que guarda o ciclo de agentes ainda sem push. A pesquisa externa usou documentação da Anthropic e textos de engenharia de 2025 e 2026. A lista de fontes no fim diz quais páginas foram lidas direto e quais só pelo resumo da busca.

Duas perguntas guiaram a ordem das propostas. O que protege a entrega do contrato, que é a carga real de um cliente conferida com o financeiro? E o que baixa o custo do ciclo, que na estreia gastou 519 mil tokens e 10 minutos num diff de 12 linhas?

## O que já existe

| Prática | Onde está | Observação |
| --- | --- | --- |
| Premissas escritas | `CLAUDE.md`, `AGENTS.md` | 84 linhas, carregadas em toda sessão e em todo subagente |
| CI no PR | `.github/workflows/ci.yml` | Lint, tipos, Vitest (60 arquivos em `painel/testes/`), unittest do carregador (25 arquivos em `scripts/testes/`), pgTAP (59 arquivos em `supabase/tests/`), Playwright (`painel/testes/e2e/`) no Supabase local, auditoria de dependências |
| Segurança no PR | `.github/workflows/seguranca.yml`, `.gitleaksignore` | CodeQL `security-extended` em TypeScript e Python, gitleaks nos commits do PR, execução semanal |
| Carga agendada e fila | `.github/workflows/carga_noturna.yml`, `carga_controlada.yml`, `scripts/controlar_cargas.py` | Demo nos dias 1 e 15, controlador a cada 15 minutos, um Environment por cliente |
| Aviso de falha | `.github/workflows/aviso_falha.yml` | Abre e fecha issue quando rotina agendada falha ou volta |
| Retomada e carga parcial | `scripts/retomada_carga.py`, migrations 0059, 0073 e 0077 | Ponto de retomada, pendência por tarefa e agenda que retoma sozinha |
| Folha de conferência | `supabase/migrations/0072_conferencia_financeiro.sql`, 0073, tela `/conferencia` | Contagens e somas por obra para o financeiro bater à mão contra o relatório do ERP |
| Conferência do payload | `scripts/sondar_origem.py`, `scripts/conferir_amostras.py`, `scripts/sanitizar_amostras.py`, `scripts/campos_permitidos.py` | Compara a sondagem com a documentação e com os campos que a carga guarda. Roda à mão, e `dados/brutos/` fica fora do git |
| API falsa nos testes | `scripts/testes/api_falsa.py`, `teste_formato_origem.py` | O formato testado é o que foi escrito no teste, não uma amostra gravada do cliente |
| Assistente com trilha | `painel/lib/assistente/`, `painel/testes/assistente.test.ts`, `supabase/tests/assistente*.sql` | Validador por parser, catálogo por perfil, cota, custo assinado e casos de injeção. Todos os testes usam cliente do modelo simulado |
| Saúde e registro | `painel/app/api/saude`, `painel/lib/log.ts`, `sentry.*.config.ts`, `docs/planejamento/observabilidade.md` | Monitor externo e Sentry dependem de conta e chave que o plano deixa com o João |
| Bloqueio de `.env` | `.claude/settings.json` | Só `permissions.deny`. Nenhum hook configurado |
| Skills do projeto | `.claude/skills/erp-origem-api`, `.claude/skills/crm-vendas-api` | Referência das APIs de origem |
| Ciclo de mudança | `.claude/agents/*.md`, `.claude/workflows/ciclo-mudanca.js`, `scripts/rodar_e2e_local.sh` no worktree `onde-paramos-d5e831` | Cinco papéis: regra-negocio (Opus), implementador, testador e conferente-premissas (Sonnet), revisor-adversarial (Fable, só mudança crítica). Sem push |
| Revisão pontual | Sessões de 07/12 e anteriores | Cinco agentes Fable de leitura (banco, servidor, assistente, carregador, telas) |
| Correção automática no PR | Notas das sessões (PRs 15 e 56 com Auto-fix) | Não há arquivo no repositório. Está ligado pelo aplicativo, sem regra escrita de quando usar |

O ciclo já acerta em pontos que os textos consultados recomendam: o teste nasce antes da implementação, quem testa não é quem escreveu, o revisor caro roda uma vez e os papéis de leitura não têm `Edit`.

## O que a estreia do ciclo mostrou

Três causas explicam a maior parte dos 519 mil tokens. Nenhuma delas é o modelo escolhido.

A primeira é que o ciclo tem tamanho fixo. Um diff de 12 linhas passou pelas mesmas cinco etapas de uma migration. A Anthropic mede que um agente gasta cerca de 4 vezes os tokens de uma conversa e um sistema multiagente cerca de 15 vezes, e recomenda regra explícita de escala: tarefa simples, um agente e poucas chamadas.

A segunda é que dois papéis fazem trabalho de script. O testador roda comandos fixos e lê a saída inteira. O conferente lê o diff para achar travessão, emoji, linha horizontal, nome do ERP e `console.log`, que um `grep` acha sem modelo.

A terceira é o contexto repetido. Cada subagente carrega o `CLAUDE.md`, as skills e as descrições de ferramenta, e o cache de prompt de subagente dura cinco minutos por padrão.

O desvio do implementador, que gravou em outro worktree por Bash depois de o Edit ser recusado, tem outra natureza. A instrução no arquivo do papel pede que ele pare. Instrução é pedido, e só hook ou permissão impedem de fato.

## Lacunas

Cada item traz a prática, a fonte, o ganho para o APO, o custo estimado, o modelo e a prioridade. Custo em tokens é estimativa a partir da estreia e precisa ser medido na primeira execução. P0 protege o contrato ou corta o custo já. P1 entra depois da primeira carga conferida. P2 pode esperar.

### L1. Conciliação automática da carga contra a fonte

Prática: time de dados financeiros não confia em contagem de linhas. Reconcilia chave por chave e soma por partição, em centavos e com tolerância zero, e só então libera o número. A conciliação roda depois de cada carga e barra a publicação quando diverge.

Fonte: [dbt audit_helper](https://github.com/dbt-labs/dbt-audit-helper), [guia de migração da dbt Labs](https://docs.getdbt.com/blog/audit-helper-for-migration), [reconciliação na Fivetran](https://www.fivetran.com/learn/data-reconciliation).

Ganho: a folha `/conferencia` hoje depende de alguém do financeiro abrir o relatório do ERP e comparar. Uma rotina `scripts/conciliar_carga.py` compara, por tenant e obra, o que a API devolveu (contagem de títulos e parcelas, soma de saldo, soma paga e recebida) com `raw`, `staging` e `marts.conferencia_financeiro`, grava o resultado numa tabela `app.conciliacao_carga` com RLS e mostra a diferença na própria folha. O financeiro passa a olhar só o que divergiu. É a evidência que o Anexo I pede.

Custo: 1 a 2 dias de implementação, uma migration, zero token em operação. A conciliação reaproveita as respostas que a carga já leu, então não gasta cota da API do cliente. Complexidade O(títulos + parcelas), agregada no Postgres.

Modelo: Opus para escrever os casos conhecidos, Sonnet para implementar, uma rodada do revisor Fable porque mexe em número e em carga. Em operação, nenhum.

Prioridade: P0.

### L2. Contrato do payload real

Prática: para API de terceiro não existe contrato dirigido pelo consumidor, porque o fornecedor não participa. O que se faz é guardar amostras reais, inferir o esquema a partir delas e comparar a estrutura de cada resposta nova com essa base. Esquema escrito à mão envelhece. Mudança de tipo num campo é a deriva mais difícil de ver.

Fonte: [capítulo da Manning sobre testes de esquema para API externa](https://www.manning.com/preview/automating-api-delivery/chapter-7), [contrato contra validação de esquema, Nordic APIs](https://nordicapis.com/contract-testing-vs-schema-validation-know-the-difference/), [deriva de esquema, relato em dev.to](https://dev.to/qa-leaders/your-api-tests-are-lying-to-you-the-schema-drift-problem-nobody-talks-about-4h86).

Ganho: a carga já tropeçou em formato que a documentação não previa (unidades na 0039, título com duas parcelas, 400 no mapa imobiliário). Três peças fecham isso. As amostras sanitizadas por `sanitizar_amostras.py` entram no git em `dados/amostras/`, uma por endpoint e por base. Um teste do carregador passa cada amostra pelas funções de staging, no lugar do formato inventado em `api_falsa.py`. E o carregador calcula a assinatura estrutural de cada resposta (nome de campo e tipo) e avisa quando ela difere da gravada, sem derrubar a carga.

Custo: 1 dia. Zero token em operação. Precisa de uma leitura humana das amostras antes do primeiro commit, para confirmar que nenhum dado pessoal passou pelo sanitizador.

Modelo: Sonnet. Haiku serve para comparar duas assinaturas e escrever o resumo da diferença.

Prioridade: P0.

### L3. Ciclo em níveis, com teste e conferência por script

Prática: o esforço acompanha o tamanho da tarefa. Saída volumosa (teste, log) é filtrada por script ou hook antes de chegar ao modelo. Modelo menor nos papéis simples, `maxTurns` em tarefa limitada, e medir uma fatia pequena antes de rodar o fluxo inteiro.

Fonte: [sistema multiagente de pesquisa da Anthropic](https://www.anthropic.com/engineering/multi-agent-research-system), [custos no Claude Code](https://code.claude.com/docs/en/costs), [custo de workflows](https://code.claude.com/docs/en/workflows#cost), [campos de subagente](https://code.claude.com/docs/en/sub-agents).

Ganho: três níveis no `ciclo-mudanca.js`, escolhidos por argumento.

| Nível | Quando | O que roda |
| --- | --- | --- |
| 0 | Texto, tela, ajuste sem regra | Sessão normal com os hooks de L4 e o CI. Nenhum workflow |
| 1 | Regra de cálculo, consulta, carregador | Caso conhecido, implementação, `scripts/rodar_suites.sh`, `scripts/conferir_premissas.py`. O conferente só entra se o script deixar item para julgamento (eficiência, RLS, autorização) |
| 2 | Migration, autorização, carga, assistente | Nível 1 mais o conferente sempre e uma rodada do revisor |

`scripts/rodar_suites.sh` roda só as suítes que o diff toca (arquivo em `painel/` dispara Vitest e tipos, `scripts/` dispara unittest, `supabase/` dispara pgTAP) e devolve um JSON curto com nome do teste, arquivo e mensagem. `scripts/conferir_premissas.py` cobre o que é mecânico nas seções de nomes, textos e segurança do `CLAUDE.md`.

Custo: meio dia para os dois scripts e o argumento de nível. Estimativa de consumo depois da mudança: nível 1 entre 80 e 150 mil tokens, nível 2 entre 200 e 300 mil. A estreia serve de linha de base.

Modelo: regra-negocio em Opus nos níveis 1 e 2. Implementador em Sonnet. Resumo de falha de teste em Haiku, só quando o JSON do script não bastar. Conferente em Sonnet com `effort: low` e `maxTurns` definido. Revisor em Fable, uma vez, só no nível 2.

Prioridade: P0.

### L4. Hooks que barram violação e escrita fora do worktree

Prática: o que não pode acontecer vira hook ou regra de permissão. Um `PreToolUse` nega a chamada com código de saída 2 ou com `permissionDecision: "deny"`, e o motivo volta para o modelo. O campo `if` filtra por comando, como `Bash(git commit *)`. Subagente aceita hooks no próprio frontmatter. Cada erro que o agente comete vira uma trava nova no ambiente dele.

Fonte: [referência de hooks](https://code.claude.com/docs/en/hooks), [guia de hooks](https://code.claude.com/docs/en/hooks-guide), [subagentes](https://code.claude.com/docs/en/sub-agents), [relato do Mitchell Hashimoto](https://mitchellh.com/writing/my-ai-adoption-journey), [engenharia de ambiente para agentes, no site do Martin Fowler](https://martinfowler.com/articles/harness-engineering.html).

Ganho: quatro travas, todas em `.claude/settings.json` e em `.claude/hooks/`.

1. `PreToolUse` em `Edit|Write|Bash` que nega caminho fora do diretório da mudança. Para o Bash, o script recusa redirecionamento, `sed -i`, `tee` e `git -C` apontando para outro worktree. Fecha o desvio da estreia.
2. `PreToolUse` com `if: "Bash(git commit *)"` e `if: "Bash(git push *)"` que nega sempre, porque o `CLAUDE.md` deixa commit e push com o João.
3. `PreToolUse` que nega `supabase db reset` sem a autorização da execução e qualquer comando com `DATABASE_URL` de banco hospedado.
4. `PostToolUse` em `Edit|Write` que roda `conferir_premissas.py` no arquivo alterado e devolve as violações na hora, antes de o conferente existir.

O campo `isolation: worktree` do subagente não resolve o caso do João. A documentação diz que a cópia nasce do branch padrão, não do `HEAD` da sessão, então o agente não veria a mudança em andamento. Serve para revisão de leitura sobre a main e para refatoração isolada.

Custo: meio dia. Zero token. O hook 4 economiza uma volta do ciclo sempre que pega a violação cedo.

Modelo: nenhum.

Prioridade: P0.

### L5. Ficha da mudança e gabarito com origem

Prática: a especificação vem antes do código e fica no repositório. Böckeler separa três graus: especificação primeiro, especificação como âncora e especificação como fonte. Os revisores tratam o terceiro como promessa. O que funciona em time pequeno é o primeiro grau somado a teste vermelho antes do verde.

Fonte: [comparação de Kiro, Spec Kit e Tessl no site do Martin Fowler](https://martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html), [Spec Kit no blog do GitHub](https://github.blog/ai-and-ml/generative-ai/spec-driven-development-with-ai-get-started-with-a-new-open-source-toolkit/), [red/green TDD no guia do Simon Willison](https://simonwillison.net/guides/agentic-engineering-patterns/red-green-tdd/).

Ganho: o papel regra-negocio já exige entrada, esperado e origem, mas o resultado some no retorno do workflow. Duas peças guardam isso. Uma ficha curta por mudança de nível 1 ou 2 em `docs/mudancas/`, com pedido, casos, lacunas e o que ficou fora. E um arquivo de gabaritos por cliente, `dados/gabaritos/<conta_origem>.json`, com os números que o financeiro confirmou (data, quem confirmou, relatório de origem, valor). Um teste lê o gabarito e compara com o mart depois da carga. Cada rodada de conferência com o financeiro aumenta o arquivo, e o número confirmado uma vez não regride sem alguém ver.

Custo: 2 horas para o modelo da ficha e o teste do gabarito. A ficha soma perto de 5 mil tokens por mudança. Adotar Spec Kit ou Kiro inteiros não compensa para um desenvolvedor.

Modelo: Opus, no papel que já existe.

Prioridade: P0 para o gabarito, P1 para a ficha.

### L6. Avaliação do assistente com o modelo de verdade

Prática: conjunto de perguntas com resposta esperada, corrigido primeiro por código e só no que é subjetivo por modelo juiz calibrado contra julgamento humano. Em texto para SQL a métrica base é a exatidão de execução: o resultado da consulta gerada é igual ao da consulta de referência. Injeção entra como caso de teste repetível, e a permissão no banco pesa mais que o texto do prompt.

Fonte: [avaliação de agentes, engenharia da Anthropic](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents), [plugin de injeção de SQL do promptfoo](https://www.promptfoo.dev/docs/red-team/plugins/sql-injection/), [métrica FLEX para texto para SQL](https://arxiv.org/html/2409.19014v4), [injeção de prompt para SQL, Pedro e outros](https://arxiv.org/pdf/2308.01990).

Ganho: os 46 casos de `painel/testes/assistente.test.ts` simulam o modelo. Eles provam que o servidor recusa o que deve, não que o `claude-sonnet-5` gera a consulta certa para "quanto falta receber na obra X". Falta `painel/avaliacao/perguntas.json` com 40 a 60 itens sobre o banco da demo, em três grupos: pergunta com valor esperado (comparação de linhas, sem modelo), pergunta fora do catálogo (esperado: recusa) e tentativa de injeção, na pergunta e plantada em nome de obra ou de conta dentro do banco. Um script roda contra o Supabase local e grava taxa de acerto, de recusa correta e custo por pergunta. Roda quando `prompt.ts`, o catálogo ou o modelo mudam, e uma vez por semana. A pergunta livre, que falhava sem diagnóstico em novembro, passa a ter medida.

Custo: 1 dia. Cada execução com 50 perguntas fica perto de 300 mil tokens de entrada e 25 mil de saída no modelo do assistente, cerca de 1 dólar pelos preços gravados em `prompt.ts`. A chave fica em segredo do CI, nunca em variável `NEXT_PUBLIC_`.

Modelo: o próprio modelo do assistente gera. Correção por código. Juiz em Haiku só para a redação ("a frase cita número que não veio da linha?"), e a rota já tem checagem por código para isso. Opus uma vez, para escrever as perguntas e as consultas de referência.

Prioridade: P1. Sobe para P0 se a pergunta livre entrar na demonstração ao cliente.

### L7. Rotina diária de operação da carga

Prática: tarefa agendada que lê o estado, decide por regra e só chama modelo para escrever o resumo. No Claude Code isso é tarefa agendada na nuvem ou `claude -p` num workflow com `--max-turns`, `--model` e lista de ferramentas permitidas. A execução agendada não pede aprovação, então as permissões têm de ser mínimas.

Fonte: [tarefas agendadas na nuvem](https://code.claude.com/docs/en/routines), [Claude Code no GitHub Actions](https://code.claude.com/docs/en/github-actions).

Ganho: hoje o João descobre o estado da carga abrindo o banco ou o GitHub. Nenhuma carga rodou entre 25/11 e 02/12 sem que nada avisasse. A rotina `scripts/relatar_operacao.py` roda toda manhã com um papel de banco só de leitura e monta, por tenant: última carga e idade, pendências em `app.carga_pendencia`, ponto de retomada, cota usada, resultado da conciliação de L1 e erros 4xx e 5xx do registro de requisições. Sai como issue ou e-mail. A decisão de retomar continua na agenda da 0077 e no controlador, que são determinísticos. Agente com poder de disparar carga não entra: a cota do cliente é de 100 requisições por dia e o custo de um erro é alto.

Custo: meio dia. Com resumo em Haiku, menos de 10 mil tokens por dia. Sem modelo, zero, e o relatório sai em tabela.

Modelo: nenhum ou Haiku.

Prioridade: P1, logo depois de L1.

### L8. Verificação depois do deploy

Prática: o deploy só conta como feito depois de uma verificação automática no ar. Tráfego gradual quando o plano permite, e reversão em um clique.

Fonte: [Rolling Releases na Vercel](https://vercel.com/docs/rolling-releases), [Instant Rollback](https://vercel.com/docs/instant-rollback).

Ganho: um workflow `verificar_publicacao.yml` disparado por `deployment_status` chama `/api/saude` com o `MONITOR_TOKEN`, confere se o commit devolvido é o publicado e roda `login.spec.ts` contra a demo com um usuário de teste. Se falhar, abre issue pelo mesmo caminho do `aviso_falha.yml`. O monitor externo e o `SENTRY_DSN` do lote 1 de `observabilidade.md` continuam sendo a peça que avisa quando cai. Vale conferir se já foram ligados.

Custo: 2 horas. Zero token. Rolling Releases exige o plano Pro, já contratado, mas com poucos usuários a amostra é pequena demais para decidir algo.

Modelo: nenhum.

Prioridade: P1.

### L9. Medir o custo por papel

Prática: acompanhar tokens por agente, não só o total. O painel `/workflows` mostra o consumo de cada agente durante a execução, e `/usage` atribui consumo a subagentes e skills e sugere cortes.

Fonte: [custos no Claude Code](https://code.claude.com/docs/en/costs), [workflows](https://code.claude.com/docs/en/workflows#cost).

Ganho: o número 519 mil não diz qual papel gastou. Anotar tokens e minutos por papel em cada execução, na ficha de L5, mostra onde cortar. Ajustes a testar com essa medida: `subagentPromptCacheTtl` em `1h` quando o ciclo passa de cinco minutos, `omitClaudeMd` nos papéis que não julgam premissas, `effort` baixo nos papéis de leitura.

Custo: 15 minutos por execução, à mão.

Modelo: nenhum.

Prioridade: P0, por ser quase de graça.

### L10. Revisão de segurança no PR sem gastar Fable

Prática: revisão de segurança por modelo em todo PR, olhando só o diff, com filtro de falso positivo e comentário na linha. O README da action da Anthropic avisa que ela não é protegida contra injeção de prompt e deve rodar só em PR confiável. O produto Code Review gerenciado existe para planos Team e Enterprise, usa `REVIEW.md` e não deixa escolher o modelo.

Fonte: [claude-code-security-review](https://github.com/anthropics/claude-code-security-review), [anúncio da revisão de segurança](https://www.anthropic.com/news/automate-security-reviews-with-claude-code), [Code Review](https://code.claude.com/docs/en/code-review).

Ganho: CodeQL e gitleaks não enxergam as regras próprias do APO (duas políticas permissivas na mesma tabela, view sem `security_invoker`, `definer` sem `revoke`, Server Action sem conferir permissão). A revisão de cinco agentes Fable enxerga, mas custa caro. O meio do caminho tem duas partes. Um teste pgTAP de catálogo que falha quando qualquer tabela exposta está sem RLS forçado ou com mais de uma política permissiva por ação, e quando alguma `security definer` está sem `search_path` vazio. E o comando `/security-review` local em Sonnet antes de abrir PR de nível 2. Como o repositório é público, action de revisão com segredo só deve rodar em PR de branch do próprio repositório.

Custo: meio dia para o teste de catálogo, zero token depois. A revisão local em Sonnet fica entre 30 e 80 mil tokens por PR. A varredura de cinco agentes Fable passa a rodar uma vez por marco (antes da primeira carga real em produção, antes de cliente novo), não por PR.

Modelo: Sonnet por PR. Fable por marco.

Prioridade: P1.

### L11. Testes de propriedade

Prática: o agente lê a função, infere as propriedades que ela deve manter e escreve testes que geram entradas ao acaso. A equipe de segurança da Anthropic usou esse método com Hypothesis e relatou falhas reais em NumPy e outros pacotes.

Fonte: [texto do Frontier Red Team](https://red.anthropic.com/2026/property-based-testing), [artigo no arXiv](https://arxiv.org/abs/2510.09907), [comando do Hypothesis para Claude Code](https://hypothesis.works/articles/claude-code-plugin/).

Ganho: o caso conhecido cobre o exemplo que alguém lembrou. No APO há propriedades que valem para qualquer entrada: carregar duas vezes dá o mesmo estado, retomar em qualquer ponto de corte dá o mesmo resultado da carga inteira, as frações de rateio de um título somam 1, a soma por obra fecha com o total do tenant, o validador nunca aceita comando que não seja `select` sobre view do catálogo, a máscara de nome de conta nunca deixa três dígitos seguidos. Cada uma vira um teste com Hypothesis (carregador) ou fast-check (painel).

Custo: 1 dia para as seis propriedades. Duas dependências de desenvolvimento novas, com versão travada. Alguns segundos a mais no CI.

Modelo: Opus para propor as propriedades, Sonnet para escrever.

Prioridade: P1 para idempotência e retomada, P2 para o resto.

### L12. Teste de mutação nos módulos de regra

Prática: cobertura de linha não diz se o teste pega erro. A Meta gera poucas mutações com modelo, mira o tipo de falha que importa e escreve o teste que mata cada uma. Engenheiros aceitaram 73% dos testes gerados.

Fonte: [artigo da Meta no arXiv](https://arxiv.org/abs/2501.12862), [engenharia da Meta, setembro de 2025](https://engineering.fb.com/2025/09/30/security/llms-are-the-key-to-mutation-testing-and-better-compliance/), [StrykerJS](https://stryker-mutator.io/docs/stryker-js/introduction/), [mutmut](https://mutmut.readthedocs.io/).

Ganho: teste escrito por agente tende a confirmar a implementação do próprio agente. Mutação mostra se o teste da DRE, do fluxo de caixa ou do imposto falharia com um sinal trocado. Rodar Stryker só nos módulos de regra de `painel/lib/` e mutmut só nas funções de staging e de retomada, uma vez por semana ou antes de marco, fora do CI do PR. Para SQL não há ferramenta madura. O revisor pode propor de três a cinco mutações por view crítica (trocar `<` por `<=` no vencimento, tirar o filtro de distrato) e conferir se o pgTAP cai.

Custo: meio dia para configurar. Minutos de CPU e zero token nas ferramentas. A parte de SQL fica entre 50 e 100 mil tokens por view, quando for feita.

Modelo: nenhum para Stryker e mutmut. Sonnet para escrever o teste que mata a mutação sobrevivente.

Prioridade: P2.

### L13. Agente que lê o CI e corrige, com limite

Prática: workflow disparado por `workflow_run` com falha, que baixa o log com `gh run view --log-failed`, entrega ao modelo com `--max-turns` e abre PR separado. Branch de correção fica fora do gatilho, para não entrar em laço. A documentação lembra que commit feito com o `GITHUB_TOKEN` padrão não dispara CI.

Fonte: [Claude Code no GitHub Actions](https://code.claude.com/docs/en/github-actions), [correção automática de PR em sessão na nuvem](https://code.claude.com/docs/en/claude-code-on-the-web).

Ganho: o Auto-fix do aplicativo já cobre isso nos PRs do João. Falta a regra de uso: liga em falha de lint, tipo e teste instável, desliga em PR com migration ou regra de cálculo, porque ali o conserto fácil é afrouxar o teste. O arquivo do implementador já proíbe isso, mas a sessão do Auto-fix não lê o papel. Um workflow próprio só compensa se o Auto-fix deixar de atender.

Custo: 15 minutos para escrever a regra no `AGENTS.md`.

Modelo: Sonnet.

Prioridade: P2.

### L14. Erro de agente vira regra permanente

Prática: sempre que o agente erra, o ambiente muda para o erro não se repetir, no arquivo de instruções ou, melhor, numa trava.

Fonte: [relato do Mitchell Hashimoto](https://mitchellh.com/writing/my-ai-adoption-journey), [Agent Harness Engineering, Addy Osmani](https://addyosmani.com/blog/agent-harness-engineering/).

Ganho: os relatórios de sessão já registram os desvios, mas a correção fica na memória pessoal e não no repositório. Uma lista curta em `docs/operacao/desvios-de-agente.md`, com data, o que houve e qual hook ou teste passou a impedir, mantém o `CLAUDE.md` pequeno e deixa a regra onde ela é executada.

Custo: 10 minutos por desvio.

Modelo: nenhum.

Prioridade: P1.

## Modelo por papel

| Papel | Modelo | Quando roda |
| --- | --- | --- |
| Caso conhecido e ficha | Opus | Níveis 1 e 2 |
| Implementação | Sonnet | Níveis 1 e 2 |
| Rodar suítes | Script | Sempre |
| Resumo de falha ou de log | Haiku | Só quando o JSON do script não basta |
| Premissas mecânicas | Script e hook | Sempre |
| Premissas de julgamento | Sonnet, esforço baixo | Nível 2, ou quando o script pedir |
| Revisão adversarial | Fable | Nível 2, uma vez |
| Varredura completa (banco, servidor, assistente, carregador, telas) | Fable | Por marco, não por PR |
| Segurança por PR | Sonnet | Nível 2 |
| Avaliação do assistente | Modelo do assistente, juiz Haiku | Mudança de prompt, catálogo ou modelo, e semanal |
| Operação diária | Script, Haiku opcional | Todo dia |

O Fable aparece em dois lugares. Fora deles, o que hoje gasta Fable é leitura ampla, e leitura ampla custa por volume de contexto, não por dificuldade.

## Proposta em fases

### Fase 1. Proteger a carga real e cortar o custo do ciclo

Entra antes da próxima carga de cliente. Soma perto de quatro dias.

1. Hooks de L4, primeiro o de escrita fora do worktree e o de commit e push. Sem eles, qualquer execução do ciclo repete o desvio da estreia.
2. Scripts de L3 (`rodar_suites.sh`, `conferir_premissas.py`) e os três níveis no workflow. A medida de L9 começa na primeira execução.
3. Amostras sanitizadas no git e teste de contrato de L2, com as bases que já foram sondadas.
4. Conciliação de L1 e gabarito de L5. A primeira conferência com o financeiro já sai com a diferença calculada e alimenta o gabarito.

Critério de saída: uma carga real conciliada sem diferença aberta, ou com cada diferença explicada, e uma mudança de nível 1 executada abaixo de 150 mil tokens.

### Fase 2. Operar sem olhar o banco à mão

Entra com a primeira carga conferida. Perto de três dias.

1. Relatório diário de L7, que já inclui o resultado da conciliação.
2. Verificação depois do deploy de L8 e conferência do lote 1 de `observabilidade.md`.
3. Avaliação do assistente de L6, com o primeiro conjunto de perguntas sobre a demo.
4. Propriedades de idempotência e retomada de L11.
5. Lista de desvios de L14 e ficha da mudança de L5.

Critério de saída: uma semana em que o estado da carga chegou por relatório, e a taxa de acerto do assistente com número registrado.

### Fase 3. Endurecer antes do segundo cliente

1. Teste de catálogo de segurança e `/security-review` em Sonnet por PR de nível 2, de L10.
2. Uma varredura Fable completa, a única da fase, com as lacunas acima já fechadas.
3. Mutação nos módulos de regra de L12 e as propriedades restantes de L11.
4. Regra de uso do Auto-fix de L13.

## O que fica de fora

Equipes de agentes (agent teams) gastam cerca de 7 vezes uma sessão comum, segundo a documentação, e a coordenação entre agentes de código ainda é fraca. Spec Kit e Kiro inteiros trazem cerimônia de time para um desenvolvedor só. Agente com permissão de disparar carga ou aplicar migration em banco hospedado contraria o fluxo do `CLAUDE.md` e a cota do cliente. Modelo juiz para decidir se um número está certo também não entra: número se confere por código contra a consulta.

## O que foi conferido neste levantamento

Os caminhos da tabela foram lidos nos dois worktrees. Nenhum arquivo além deste foi criado ou alterado, nada foi executado contra banco ou serviço externo e nenhum commit foi feito. As estimativas de token partem de um único dado medido, o da estreia, e as demais são projeção. O estado do monitor externo, do `SENTRY_DSN` e do Auto-fix não está no repositório e precisa de confirmação do João. Os nomes de arquivos e tabelas propostos seguem a seção de nomes do `CLAUDE.md`, e toda tabela nova sugerida nasce com RLS ligado e forçado na mesma migration.

## Fontes

Lidas direto na página (as de subagentes e de hooks são longas e foram lidas só até a parte que trata dos campos e do bloqueio):

- [Subagentes no Claude Code](https://code.claude.com/docs/en/sub-agents)
- [Referência de hooks](https://code.claude.com/docs/en/hooks)
- [Custos no Claude Code](https://code.claude.com/docs/en/costs)
- [Workflows dinâmicos](https://code.claude.com/docs/en/workflows)
- [Claude Code no GitHub Actions](https://code.claude.com/docs/en/github-actions)
- [Code Review](https://code.claude.com/docs/en/code-review)
- [Sistema multiagente de pesquisa, engenharia da Anthropic, 2025](https://www.anthropic.com/engineering/multi-agent-research-system)

Consultadas pelo resumo da busca, a conferir antes de citar número fora deste documento:

- [Avaliação de agentes, engenharia da Anthropic, 2026](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)
- [Testes de propriedade com Claude, Frontier Red Team, 2026](https://red.anthropic.com/2026/property-based-testing) e [artigo no arXiv, 2025](https://arxiv.org/abs/2510.09907)
- [Comando do Hypothesis para Claude Code](https://hypothesis.works/articles/claude-code-plugin/)
- [Geração de testes guiada por mutação na Meta, 2025](https://arxiv.org/abs/2501.12862) e [texto de engenharia da Meta](https://engineering.fb.com/2025/09/30/security/llms-are-the-key-to-mutation-testing-and-better-compliance/)
- [StrykerJS](https://stryker-mutator.io/docs/stryker-js/introduction/) e [mutmut](https://mutmut.readthedocs.io/)
- [Kiro, Spec Kit e Tessl comparados, site do Martin Fowler](https://martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html)
- [Spec Kit, blog do GitHub, 2025](https://github.blog/ai-and-ml/generative-ai/spec-driven-development-with-ai-get-started-with-a-new-open-source-toolkit/)
- [Padrões de engenharia com agentes, Simon Willison, 2026](https://simonwillison.net/guides/agentic-engineering-patterns/)
- [My AI Adoption Journey, Mitchell Hashimoto, 2026](https://mitchellh.com/writing/my-ai-adoption-journey)
- [Harness engineering, site do Martin Fowler](https://martinfowler.com/articles/harness-engineering.html) e [Addy Osmani](https://addyosmani.com/blog/agent-harness-engineering/)
- [claude-code-security-review](https://github.com/anthropics/claude-code-security-review) e [anúncio](https://www.anthropic.com/news/automate-security-reviews-with-claude-code)
- [Plugin de injeção de SQL do promptfoo](https://www.promptfoo.dev/docs/red-team/plugins/sql-injection/)
- [Injeção de prompt para SQL, Pedro e outros, 2023](https://arxiv.org/pdf/2308.01990) e [métrica FLEX](https://arxiv.org/html/2409.19014v4)
- [dbt audit_helper](https://github.com/dbt-labs/dbt-audit-helper), [guia de migração](https://docs.getdbt.com/blog/audit-helper-for-migration) e [reconciliação de dados, Fivetran](https://www.fivetran.com/learn/data-reconciliation)
- [Testes de esquema para API externa, Manning](https://www.manning.com/preview/automating-api-delivery/chapter-7), [Nordic APIs](https://nordicapis.com/contract-testing-vs-schema-validation-know-the-difference/) e [relato sobre deriva de esquema](https://dev.to/qa-leaders/your-api-tests-are-lying-to-you-the-schema-drift-problem-nobody-talks-about-4h86)
- [Rolling Releases](https://vercel.com/docs/rolling-releases) e [Instant Rollback](https://vercel.com/docs/instant-rollback) na Vercel
- [Tarefas agendadas na nuvem do Claude Code](https://code.claude.com/docs/en/routines)
