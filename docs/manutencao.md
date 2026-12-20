# Guia de manutenção

Ponto de entrada para quem vai corrigir, estender ou publicar o APO: onde mexer, o que rodar e o que não fazer. O resto está nos documentos apontados. As premissas de nomes, segurança e qualidade estão em [`CLAUDE.md`](../CLAUDE.md) (o `AGENTS.md` é o mesmo texto) e valem para todo código e documento.

## O caminho do dado

1. ERP de origem: API REST, lida só pelo carregador. O painel e o assistente nunca chamam o ERP.
2. `scripts/carregar_origem.py` (plano de tarefas por endpoint, lista de campos em `scripts/campos_permitidos.py`) grava o payload em `raw.registro`, com hash e chave de origem. Rodar de novo não duplica ([ADR 0005](decisoes/0005-carga-incremental.md)).
3. Funções `staging.recarregar*` (migrations `supabase/migrations/`) transformam `raw` em tabelas `staging.*`, na mesma transação, com trava por cliente ([ADR 0021](decisoes/0021-financeiro-so-rest.md)).
4. Views e tabelas em `marts` calculam os indicadores. `app` guarda tenant, vínculos, perfis, fila de carga e auditoria. O RLS filtra por `tenant_id` em todas e, onde o dado é por obra, também pela obra.
5. `painel/` (Next.js): `painel/app/(painel)/<tela>/page.tsx` lê por `painel/lib/consultas/*.ts` com o JWT do usuário.
6. Assistente: `painel/lib/catalogo-views.ts` diz ao modelo o que existe, `painel/lib/validador-sql.ts` aceita só `select` sobre o catálogo, e `marts.executar_consulta` roda com assinatura, em transação somente leitura ([ADR 0004](decisoes/0004-validador-parser.md), [0007](decisoes/0007-assistente-texto-livre.md)).

Os schemas `raw` e `staging` não ficam expostos pela API. A demo sintética (`scripts/gerar_dados_*.py`, `scripts/carregar_demo.py`) entra no mesmo formato do ERP, então serve de teste local.

## Para mudar isto, mexa aqui

| Mudança | Onde mexer | O que rodar |
| --- | --- | --- |
| Endpoint novo na carga | Nova `Tarefa` em `PLANO_COMUM` (ou no plano do caminho) em `scripts/carregar_origem.py`, chave em `Chave`, campos em `scripts/campos_permitidos.py`; migration nova com a leitura em staging | Testes Python e `supabase test db`; fixture em `scripts/testes/api_falsa.py` |
| Campo novo no staging | Migration nova que recria a função `staging.recarregar*` da tabela (nunca editar a antiga); campo liberado em `campos_permitidos.py` se o ERP o devolve | `supabase test db`, depois a demo local: `python scripts/carregar_demo.py` |
| Regra de cálculo de um indicador | Migration nova com `create or replace view` em `marts` (a última migration que define a view é a vigente: `grep -ln "marts.<nome>" supabase/migrations/*`); teste com caso conhecido em `supabase/tests/` | `supabase test db`; se a coluna muda, ajuste `painel/lib/catalogo-views.ts` |
| Tela do painel | `painel/app/(painel)/<tela>/`, consulta em `painel/lib/consultas/`, regra de apresentação em `painel/lib/*.ts` com teste em `painel/testes/` | Lint, tipos e Vitest; Playwright se mudar login ou rota protegida |
| Permissão ou RLS | Migration nova com `enable` e `force row level security` e uma política por tabela e ação; perfil e nível em `painel/lib/supabase/nivel-acesso.ts` e `painel/lib/menu.ts` | `supabase test db` (`isolamento_perfis.sql`, `segundo_fator_rls.sql`, o arquivo da tabela) e `scripts/conferir_isolamento_tenants.py` |
| Pergunta do assistente | Exemplo ou view em `painel/lib/catalogo-views.ts`; pergunta fixa em `painel/lib/perguntas-prontas.ts`; prompt em `painel/lib/assistente/prompt.ts` | `npx vitest run testes/catalogo-views.test.ts testes/validador-sql.test.ts testes/assistente.test.ts` |
| Cliente novo | Roteiro [`docs/operacao/cliente-novo.md`](operacao/cliente-novo.md): usuário de API, `scripts/cadastrar_cliente.py`, Environment `cliente-<conta_origem>` no GitHub | `scripts/testar_credencial_origem.py`, `scripts/sondar_origem.py --plano carga`, primeira carga aprovada pelo João |
| Limite ou agenda da carga de um cliente | Flags do `scripts/cadastrar_cliente.py` (`--cota-diaria-rest`, `--cota-diaria-bulk`, `--limite-rest-minuto`, `--modo-carga`, `--horario-carga`, `--teto-pedidos-manuais-dia`, `--cota-diaria-crm`); regra em [ADR 0023](decisoes/0023-carga-controlada-monitor-requisicoes.md) | Conferir `app.origem_configuracao` e `app.carga_pedido` no SQL Editor |
| Trocar de ERP de origem | Só `scripts/cliente_origem.py`, `carregar_origem.py`, `campos_permitidos.py` e as funções de staging; marts, painel e assistente ficam como estão | Todos os conjuntos de teste |

Antes de qualquer item da tabela, leia a ADR do assunto em [`docs/decisoes/`](decisoes/). Migration vai sempre para o próximo número livre. A numeração tem lacunas por histórico; não preencha nem renumere.

## Rodar os testes na máquina

Python (carregador): crie o ambiente uma vez a partir de `scripts/dependencias.txt` e gere os dados que os testes leem.

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r scripts/dependencias.txt
python scripts/gerar_dados_demo.py
python scripts/gerar_dados_complementares.py
python scripts/gerar_dados_contabeis.py
python -m unittest discover -s scripts/testes -p 'teste_*.py'
```

Para um arquivo só, troque o padrão: `-p 'teste_cadastrar_cliente.py'`. Teste que pede `DATABASE_URL` fica de fora sem banco, e o CI roda assim.

Painel (lint, tipos, unidade, auditoria de dependências), dentro de `painel/`:

```bash
cd painel
npm ci
npm run lint
npx next typegen && npx tsc --noEmit
npx vitest run                        # um arquivo: npx vitest run testes/dre.test.ts
node scripts/auditar-dependencias.mjs
```

Banco (pgTAP) e ponta a ponta exigem Docker e a CLI do Supabase. O CI usa a versão fixada em `.github/workflows/ci.yml`.

```bash
supabase start                        # aplica supabase/migrations e o seed
supabase test db                      # roda supabase/tests/*.sql
```

O Playwright (`painel/testes/e2e/`) roda contra o build e o Supabase local, com usuários de teste criados e variáveis `E2E_*` exportadas como no passo "Variáveis do Supabase local e usuários de teste" do CI. Na prática ele é conferido no PR: reproduza local só quando mexer em login, segundo fator ou rota protegida.

O CI (`ci.yml`) roda os três grupos em todo PR e é o veredito. Teste verde local não substitui o CI.

## Regras que mais derrubam quem chega

- Migration aplicada nunca é editada: crie outra ([CLAUDE.md](../CLAUDE.md), Qualidade).
- RLS ligado e forçado no mesmo commit que cria a tabela, sem `using (true)` e com uma política permissiva por tabela e ação ([CLAUDE.md](../CLAUDE.md), Segurança).
- View com `security_invoker = true`; função `security definer` com `set search_path = ''` e `revoke execute` de `public` ([CLAUDE.md](../CLAUDE.md)).
- Nada leva o nome do ERP fora de `raw` e das funções de staging: chave é `id_origem`, URL é `ORIGEM_URL_BASE` ([CLAUDE.md](../CLAUDE.md), Nomes).
- Trocar de ERP mexe só na ingestão e no staging ([CLAUDE.md](../CLAUDE.md), Compatibilidade).
- Campo do ERP só entra em `raw` se estiver na lista de `scripts/campos_permitidos.py`; nome de pessoa, CPF e renda ficam de fora ([ADR 0005](decisoes/0005-carga-incremental.md)).
- Autorização lê `app_metadata` ou tabela própria, nunca `user_metadata` ([CLAUDE.md](../CLAUDE.md)).
- Número do assistente só vem do banco; o SQL gerado passa pelo parser e pela assinatura ([ADR 0004](decisoes/0004-validador-parser.md)).
- `service_role` só no servidor e no carregador; nada de segredo em `NEXT_PUBLIC_`, log ou arquivo versionado.
- A carga precisa poder falhar no meio e rodar de novo sem duplicar ([ADR 0005](decisoes/0005-carga-incremental.md), [0025](decisoes/0025-retomada-carga-rest.md)).
- Respeite a cota diária e o limite por minuto da API do cliente; não dispare carga de cliente real fora do controlador ([ADR 0023](decisoes/0023-carga-controlada-monitor-requisicoes.md)).
- Não leia nem copie `.env`; credencial que apareceu em chat, print ou commit é trocada.
- Comentário, commit e documento sem travessão, sem emoji e sem linha horizontal. Agente não faz commit nem push: entrega os arquivos e o João commita.

## Quando algo quebra

- Carga que falhou: [`docs/operacao.md`](operacao.md), seções "Quando a carga falha" e "Carga controlada por pedido". A issue "Falha na rotina" abre sozinha; o detalhe está em `app.carga_execucao` e `app.carga_pedido`.
- Carga parada por cota, título a pagar incompleto ou raw cheio com staging vazio: [`docs/operacao/cliente-novo.md`](operacao/cliente-novo.md), seção "Quando a carga para".
- Número que não bate com o ERP: compare a tela com a view em `marts`, depois `staging`, depois `raw.registro`. `scripts/conciliar_carga.py` e `scripts/conferir_amostras.py` ajudam; o mapa das telas do ERP fica na skill `erp-origem-interface`, fora do git.
- Erro no painel: `id_requisicao` nos logs da Vercel e no Sentry ([`docs/operacao.md`](operacao.md), seções "Como achar uma requisição" e "Erros no Sentry"). `GET /api/saude` diz se o banco e a última carga estão em dia.
- Login, segundo fator e robôs: [`docs/operacao/segundo-fator.md`](operacao/segundo-fator.md) e [`docs/operacao/protecao-login.md`](operacao/protecao-login.md).
- Base de teste na produção: [`docs/operacao/base-teste-producao.md`](operacao/base-teste-producao.md).

## Publicação

O fluxo é: PR para a `main` com o CI verde; a rotina "Publicação" valida, testa e pede o parecer do agente validador; só então avança o branch `producao`, que a Vercel publica. O passo a passo, os critérios do parecer e o que fazer quando ele recusa estão em [`docs/operacao/publicacao.md`](operacao/publicacao.md).

## Agentes

A definição do agente validador de publicação fica em `.claude/agents/validador-publicacao.md`.
