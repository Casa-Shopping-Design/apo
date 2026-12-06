# Mapa de endpoints do APO

Leitura do código em 05/12/2026, sobre a `main` em `16a4daa` mais as mudanças da revisão do MVP. Cobre o que entra no sistema: rotas, ações de servidor, telas, o proxy e as funções do banco chamadas pela API. O que sai (ERP, CRM, Anthropic, Resend) está em `apis-e-origem-dos-dados.md`.

Termos usados nas tabelas:

- `getUser`: `supabase.auth.getUser()`, que valida o token no Auth. Não há `getSession` no painel.
- `aal2`: sessão com o segundo fator cumprido.
- `lerNivelSessao` (`painel/lib/supabase/sessao.ts`): lê perfil, aal e exigência de segundo fator.
- `decidirDestino` (`painel/lib/supabase/nivel-acesso.ts`): decide se a sessão segue, vai para o login ou para o segundo fator.

## 1. Rotas (Route Handlers)

O proxy deixa todo caminho `/api/` passar sem barreira. Cada rota confere a sessão dentro dela; rota nova em `/api` precisa repetir a checagem.

| Método e caminho | Arquivo | Quem chama | Autenticação | Limite | Lê e grava |
|---|---|---|---|---|---|
| POST `/sair` | `app/sair/route.ts` | Menu e tela de segurança | `getUser` opcional; `signOut` sempre | Não | `app.registrar_evento_sessao` |
| GET `/api/saude` | `app/api/saude/route.ts` | Monitor de disponibilidade | Pública; detalhes só com o cabeçalho `x-monitor-token` | 503 com `retry-after` quando a carga atrasa | `public.ultima_carga` |
| GET `/api/carga?pedido=` | `app/api/carga/route.ts` | `PainelCarga` (consulta periódica) | `getUser`, aal2, perfil diretor, financeiro ou operador | Não | `app.carga_pedido` |
| POST `/api/assistente` | `app/api/assistente/route.ts` | `ChatAssistente` e `PerguntaLivre` | `getUser`, aal2; perfil lido por `app.perfil_atual` | Por hora, teto diário em dólar, teto por pergunta e franquia mensal, no banco (`app.reservar_pergunta`) | Anthropic, `marts.executar_consulta`, `app.concluir_pergunta` |
| POST `/api/origem/erp` | `app/api/origem/erp/route.ts` | Webhook do ERP | Token `Bearer` conferido por hash no banco | 60 por minuto para token desconhecido, no banco | Fila de avisos (só IDs) |
| POST `/api/origem/crm/[chave]` | `app/api/origem/crm/[chave]/route.ts` | Webhook do CRM | Token no caminho, conferido por hash no banco | Igual ao do ERP | Igual ao do ERP |
| POST `/auditoria/exportar` | `app/(painel)/auditoria/exportar/route.ts` | Filtro da auditoria | `getUser`, diretor ou operador administrador, aal2 | No banco | Registra a exportação antes de ler; devolve CSV |

## 2. Ações de servidor

Todas passam por `comRegistroAcao`, que deixa uma linha no monitor.

| Ação | Arquivo | Tela | Checagem | Grava |
|---|---|---|---|---|
| `escolherCliente` | `app/(painel)/acoes.ts` | Seletor de cliente | `getUser`, aal; vínculo conferido no banco | `app.escolher_tenant` |
| `pedirCarga`, `cancelarPedido` | `app/(painel)/carga/acoes.ts` | `/carga` | Diretor, financeiro ou operador, aal2 | `app.pedir_carga`, `app.cancelar_pedido` |
| `gravarMapaContas` | `app/(painel)/empresas/mapa-contas/acoes.ts` | Mapa de contas | Diretor ou financeiro, aal2 | `app.gravar_mapa_conta_linha` |
| `salvarEstudo`, `salvarAliquota` | `app/(painel)/obras/[id]/dre/estudo/acoes.ts` | Estudo de viabilidade | Diretor ou financeiro, aal2 | `app.gravar_viabilidade`, `app.gravar_aliquota_imposto` |
| `encerrarSessoes` | `app/(painel)/auditoria/acoes.ts` | Sessões ativas | Diretor ou operador administrador, aal2 | `app.encerrar_sessoes` |
| `convidarUsuario` | `app/(painel)/usuarios/acoes.ts` | `/usuarios` | `getUser`, diretor, aal2; o banco grava o convite antes do Auth admin | `app.convidar_usuario`; e-mail de criação de senha pelo `inviteUserByEmail` com a chave de serviço (`lib/supabase/administrador.ts`) |
| `cancelarConvite` | `app/(painel)/usuarios/acoes.ts` | `/usuarios` | `getUser`, diretor, aal2 | `app.cancelar_convite` |
| `responderConvite` | `app/(painel)/convites/acoes.ts` | faixa do layout do painel | `getUser`; o banco confere o e-mail confirmado de quem chama | `app.responder_convite`, depois `app.escolher_tenant` e `refreshSession` |
| `alterarPerfil`, `liberarObra`, `alterarSituacao` | `app/(painel)/usuarios/acoes.ts` | `/usuarios` | `getUser`, diretor, aal2 | `app.alterar_perfil_usuario`, `liberar_obra_usuario`, `alterar_situacao_usuario` |
| `entrar` | `app/entrar/acoes.ts` | Login | Pública; Turnstile quando a chave do site existe | Auth e registro de entrada |
| `pedirLinkSenha` | `app/esqueci-senha/acoes.ts` | Esqueci a senha | Pública; mesma resposta com ou sem conta | E-mail do Auth |
| `confirmarLink` | `app/auth/confirmar/acoes.ts` | Convite e recuperação | Valida o `token_hash` no clique | `verifyOtp` |
| `salvarSenha` | `app/seguranca/senha/acoes.ts` | Troca de senha | `getUser`, aal; senha atual fora do link | `auth.updateUser` |
| `cadastrarSegundoFator`, `verificarSegundoFator` | `app/seguranca/segundo-fator/acoes.ts` | Segundo fator | `getUser`; não cadastra outro fator em aal1 | Auth MFA |

## 3. Telas

Toda tela de `(painel)` passa pelo `layout.tsx`, que exige login e aal2 para quem precisa. Onde a coluna diz "RLS", a tela não confere perfil e o banco filtra as linhas por `app.obras_permitidas`.

| Caminho | Perfil | Fonte principal |
|---|---|---|
| `/` (visão geral) | RLS; operador vai para `/carga` | `marts.posicao_carteira`, `posicao_financeira_obra`, `alertas_obra`, `empresa_resumo`, DRE resumida |
| `/obras` | RLS | `marts.comparativo_obras` |
| `/obras/[id]` (caixa da obra) | RLS | `posicao_financeira_obra`, `fluxo_caixa_mensal`, `marts.fluxo_caixa_cenario` |
| `/obras/[id]/conferencia` | Diretor ou financeiro | `marts.conferencia_origem` |
| `/obras/[id]/dre`, `/imposto`, `/dre` | Diretor, financeiro ou leitura | `dre_viabilidade`, `tendencia_resultado_mensal`, `imposto_obra` |
| `/obras/[id]/dre/estudo` | Diretor ou financeiro | `app.estudo_viabilidade`, `app.aliquota_imposto_obra` |
| `/obras/[id]/estoque`, `/unidades`, `/simulacao`, `/vendas`, `/execucao`, `/inadimplencia`, `/relatorio` | RLS | Views de estoque, mapa de unidades, VSO, repasse, funil, execução e inadimplência |
| `/empresas`, `/empresas/[id]` | Diretor, financeiro ou leitura | `empresa_resumo`, `marts.balanco`, `dfc`, `dre_societaria`, `custo_incorrido` |
| `/empresas/mapa-contas` | Diretor ou financeiro | `marts.mapa_contas`, `contas_a_classificar` |
| `/assistente` | RLS; perguntas prontas por perfil | Catálogo de `painel/lib/catalogo-views.ts` |
| `/carga` | Diretor, financeiro ou operador | `app.carga_pedido` |
| `/monitor`, `/auditoria` | Diretor ou operador | Funções de registro e auditoria |
| `/usuarios` | Diretor, aal2 | `app.listar_usuarios_cliente`, `app.centro_custo` |
| `/entrar`, `/esqueci-senha`, `/auth/confirmar`, `/manutencao` | Públicas | Auth |
| `/seguranca/senha`, `/seguranca/segundo-fator/*` | Login, sem barreira de aal | Auth MFA |

## 4. Proxy

`painel/proxy.ts` (não há `middleware.ts`) pega tudo menos arquivos estáticos e o ícone. Com `MODO_MANUTENCAO`, responde 503 antes de chamar o Auth. Fora disso, renova a sessão, manda quem não tem login para `/entrar` e quem deve o segundo fator para cadastrar ou verificar. Também monta a CSP com nonce a cada requisição. Os outros cabeçalhos de segurança estão em `painel/next.config.ts`.

O proxy só redireciona. A checagem que vale está no layout, em cada rota, em cada ação e no RLS.

## 5. Funções do banco chamadas pela API

O `supabase/config.toml` expõe os schemas `public`, `graphql_public`, `app` e `marts`. `raw` e `staging` ficam fora. Toda função `security definer` tem `search_path` vazio e `revoke` de `public`.

Abertas ao papel anônimo, cada uma com a própria proteção:

| Função | Proteção | Chamador |
|---|---|---|
| `public.ultima_carga()` | Devolve só um agregado | `/api/saude` |
| `app.registrar_evento_origem(...)` | Hash do token do webhook e teto por minuto | Webhooks |
| `app.registrar_entrada_recusada(...)` | Assinatura HMAC de até 60 s e teto por minuto | Ação `entrar` |

Abertas ao usuário logado, todas conferindo usuário, perfil e aal dentro delas:

- Sessão e identidade: `app.perfil_atual`, `tenant_atual`, `obras_permitidas`, `exige_segundo_fator`, `e_operador`, `papel_operador`, `escolher_tenant`, `listar_clientes_usuario`, `listar_clientes_operador`.
- Carga: `app.pedir_carga`, `cancelar_pedido`.
- Assistente: `app.reservar_pergunta`, `concluir_pergunta` (custo assinado desde a 0070), `sql_das_perguntas` e `marts.executar_consulta` (invoker, somente leitura, 8 s).
- Escrita de parâmetros: `app.gravar_viabilidade`, `gravar_aliquota_imposto`, `gravar_mapa_conta_linha`.
- Usuários do cliente (0071): `app.listar_usuarios_cliente`, `convidar_usuario`, `cancelar_convite`, `alterar_perfil_usuario`, `liberar_obra_usuario`, `alterar_situacao_usuario`. Só o diretor com vínculo próprio no cliente ativo, em aal2; a janela de suporte não conta. `listar_meus_convites` e `responder_convite` servem a quem foi convidado, pelo e-mail confirmado da sessão; o vínculo só nasce no aceite.
- Registro e auditoria: `app.registrar_entrada`, `registrar_evento_sessao`, `registrar_requisicao_painel`, `registrar_exportacao_auditoria`, `encerrar_sessoes`, `listar_auditoria`, `listar_requisicoes`, `detalhar_requisicao`, `resumo_requisicoes`, `listar_pessoas_auditoria`, `listar_sessoes_ativas`, `prazo_retencao`.
- Cálculo: `marts.fluxo_caixa_cenario`, `simular_venda_estoque`, `resumo_venda_estoque`, `demonstrativo_contabil`, `balanco`, `dfc`, `dre_societaria`, `custo_incorrido`.

Liberadas ao usuário logado e ainda sem tela: `app.pedir_acesso_suporte`, `responder_acesso_suporte`, `encerrar_acesso_suporte` (0048), `app.gravar_vinculo_contabil_obra` (0063), `app.sql_da_pergunta` (0020) e `marts.fontes_usos` (0038).

Fechadas para os papéis da API, chamadas só pelo carregador com `DATABASE_URL` ou por gatilho: as funções de fila de carga, `staging.recarregar*`, `staging.mascarar_*`, `app.excluir_tenant`, `app.limites_assistente`, as funções internas da 0071 (`diretor_do_cliente`, `travar_usuarios_cliente`, `perfil_no_cliente`, `sobra_diretor`) e o gancho `app.claims_jwt`, que só o Auth executa.

## 6. Workflows

| Workflow | Disparo | O que roda |
|---|---|---|
| `ci.yml` | Pull request | Lint, tipos, Vitest e auditoria do painel; testes do carregador Python; pgTAP e Playwright no Supabase local |
| `seguranca.yml` | Pull request, push na `main` e semanal | CodeQL e gitleaks |
| `carga_controlada.yml` | A cada 15 minutos com `CARGA_CONTROLADA_ATIVA`, ou manual | Controlador da fila e uma carga por cliente, cada uma no seu Environment |
| `carga_noturna.yml` | Dias 1 e 15, ou manual | Dados sintéticos da demo |
| `resumo_semanal.yml` | Segunda-feira, ou manual | E-mail do resumo semanal |
| `aviso_falha.yml` | Fim dos três workflows de carga e resumo | Abre ou fecha issue de falha |
