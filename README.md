# APO

APO, Agente da Governança Financeira, mostra ao gestor da construtora a viabilidade, as vendas, os custos e o resultado de cada empreendimento num só lugar, com um assistente de IA que responde em português usando só os números do banco. Os dados vêm do ERP de origem e do CRM de vendas, carregados à noite, depois do expediente da construtora. Este repositório guarda a demo que será apresentada a João Braga em outubro de 2026 e serve de base para o MVP.

Leia `CONTEXTO.md` antes de qualquer coisa. Ele resume o que foi decidido, o que está aberto e onde estão os documentos completos.

## Estrutura

```
dados/            JSON sintéticos no formato do ERP de origem e do CRM (gerados, não versionar os grandes)
scripts/          geradores de dados, carregadores, resumo semanal por e-mail e testes Python
supabase/         migrations (esquema, RLS, marts), seed e testes pgTAP
painel/           Next.js com App Router; catálogo de views e validador de SQL do assistente em painel/lib
docs/             decisões (ADR), operação, planos, relatórios e links dos documentos
.github/          carga noturna, CI e resumo semanal
```

## Como começar

Ambiente Python e dados sintéticos:

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r scripts/dependencias.txt
python scripts/gerar_dados_demo.py          # escreve dados/*.json
python scripts/gerar_dados_complementares.py  # dados/complementos: mapa, medições e inadimplência (usa dados/*.json)
python scripts/gerar_dados_crm.py           # dados/crm: reservas, repasses e leads (usa dados/*.json)
cp .env.example .env                        # preencher DATABASE_URL (pooler em modo sessão) e TENANT_DEMO_ID
```

Banco no Supabase, com a CLI logada:

```bash
supabase link --project-ref <ref do projeto>
supabase db push                            # aplica supabase/migrations na ordem
supabase db push --include-seed             # grava o tenant e os três centros de custo
python scripts/carregar_demo.py             # grava em raw e recarrega o staging
```

O `carregar_demo.py` grava também `dados/complementos` e `dados/crm` quando existem, depois das recargas do ERP. Sem essas pastas a demo carrega como antes, só sem as telas de conferência, execução física, inadimplência, repasse e funil.

Os scripts Python leem o `.env` da raiz e o `.venv`, que só existem na pasta principal do repositório, não nos worktrees. A `DATABASE_URL` é a do Session pooler (Connect, Direct, Session pooler), e caractere especial da senha vai codificado (`@` vira `%40`).

No Dashboard do projeto:

1. Authentication, Users, Add user: criar `diretor@demo.com` e `gerente.aurora@demo.com` com "Auto Confirm User" marcado.
2. Authentication, Sign In / Providers, seção User Signups no topo da página: desligar "Allow new users to sign up" e salvar. O provedor Email continua ligado.
3. Integrations, Data API, aba Settings, campo Exposed schemas: acrescentar `app` e `marts`. `raw` e `staging` ficam de fora. Não confundir com Extra search path, que fica em `public` e `extensions`, e não mexer em Exposed tables nem Exposed functions. Com a tradução do Chrome ligada, os nomes dos schemas aparecem traduzidos.
4. Authentication, Hooks, Customize Access Token (JWT) Claims: Postgres, schema `app`, função `claims_jwt`. Sem o hook o painel mostra "Sem perfil" e nenhuma obra.

Vínculo dos usuários ao tenant (os UUIDs estão em Authentication, Users, e não vão para arquivo versionado):

```bash
python scripts/vincular_usuarios_demo.py --diretor <uuid do diretor> --gerente <uuid da gerente>
```

O diretor vê as três obras; a gerente vê só o Residencial Aurora.

## Documentos

| Documento | Uso |
| --- | --- |
| Escopo do MVP (Claude Doc) | arquitetura completa: ingestão, RLS, LGPD, RAG, cronograma de 16 semanas |
| Apresentação para João Braga (Claude Doc) | o que mostrar na reunião e o que pedir a ele |
| Plano de construção da demo (Claude Doc) | as 3 semanas de trabalho, telas, dados e roteiro |
| `docs/manutencao.md` | onde mexer, o que rodar e o que não fazer para manter a aplicação |

Os links estão em `docs/README.md`. Os três podem ser exportados em PDF ou DOCX pelo próprio documento.
