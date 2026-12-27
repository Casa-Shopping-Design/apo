# Varredura de layout, ergonomia e segurança

27/12/2026, sessão aberta em 24/12. Pedido do João: rever o layout de todas as telas, marcar o fim de cada página, refazer as verificações de segurança, testar todas as funcionalidades no navegador com mais de um perfil, no celular e no desktop, conferir o modelo em que cada cliente tem a sua URL, e ajustar o que fosse pertinente nas duas versões.

Nada foi rodado contra a demo publicada nem contra produção. Tudo foi conferido num ambiente local: Postgres 16 com as migrations, o servidor do Auth, a API REST e o Storage do Supabase, o painel em build de produção e o Chromium com Playwright. O modelo do assistente foi trocado por um servidor de mentira que devolve SQL fixo, inclusive consultas maliciosas, porque a rede da sessão não alcança o provedor.

## Veredito

Nenhuma das cinco auditorias de segurança achou falha crítica ou alta, e nenhum teste achou caminho para ver ou alterar dado de outro cliente ou de obra alheia. O que mudou de mais visível: toda tela termina num rodapé "Fim da página", nenhuma tela estoura a largura no celular, e o endereço por cliente (`<subdominio>.apotecs.com.br`) passou a existir no painel, e não só no banco.

O parecer do agente `validador-publicacao` sobre o conjunto foi "aprovado com ressalvas", sem bloqueio. As ressalvas de código foram tratadas; as de publicação estão na seção "O que fica com o João".

## O que mudou

Fim de página e base de layout:

- Rodapé único (`painel/componentes/RodapePagina.tsx`) no painel e nas telas de acesso, erro e 404: marca "Fim da página", data da carga, "Voltar ao topo" e, quando a variável `NEXT_PUBLIC_IDENTIFICACAO_FORNECEDOR` estiver preenchida, a identificação de quem fornece o painel. O rodapé não aparece enquanto a tela ainda mostra o esqueleto de carregamento.
- No celular a barra do menu fica presa no topo e fecha com Esc. Há "Pular para o conteúdo" para teclado.
- Tabela mais larga que a tela esmaece a borda direita enquanto há coluna escondida. Texto só de leitor de tela não alarga mais a página (era a causa do estouro em Usuários, 811 px, e Auditoria, 620 px).
- Campos com 16 px em tela de toque, para o iPhone não dar zoom. Anel de foco com contraste acima de 3:1 também no item ativo do menu.
- Aviso de sem conexão preso no topo; sem rede, links e envios ficam parados em vez de levar à página de erro do navegador. Quem volta de mais de 5 minutos em segundo plano recebe os dados de agora.
- O botão do assistente é redondo em qualquer largura e o rodapé reserva espaço para ele.

Telas:

- Visão geral em grade (a página do diretor caiu de 3.947 para 2.980 px no desktop e de 7.362 para 5.929 no celular); "Todas as colunas por obra" recolhido no celular.
- Usuários e Auditoria em cartões no celular. Mapa de unidades abre o detalhe no toque e pelo teclado. Abas da obra trazem a ativa para a vista. A aba Unidades não tira mais a pessoa da obra.
- Demonstrativos da empresa e DRE no celular: a coluna de valor aparece ao lado do rótulo (antes ficava com 0 px à vista no Balanço e na DFC).
- Assistente: o campo de pergunta livre vem antes das prontas, que ficam em quatro grupos; a resposta da pergunta pronta fica sempre à vista.
- Impressão: comparativo e DRE da obra saem deitados, sem menu nem links de navegação.

Formulários e acesso:

- Erro do servidor não apaga mais o que foi digitado (estudo, alíquota, convite, senha, mapa de contas). Falha de rede vira mensagem no próprio formulário.
- Sessão expirada leva a `/entrar` com aviso e volta para a tela de origem; o caminho de volta é validado contra redirecionamento aberto.
- Senha óbvia (só algarismos, uma letra repetida, palavra comum com números, o próprio e-mail) é recusada no painel. "Sair" encerra só a sessão daquele navegador.
- Cadastro do autenticador no celular: link `otpauth://` e chave visível.
- Cliente suspenso ou vínculo removido mostra "Não há acesso ativo para a sua conta" em vez do painel vazio.

Endereço por cliente:

- Migration 0086: nome do cliente pelo subdomínio para a tela de entrar, troca de cliente pelo endereço e subdomínio na lista do seletor.
- `painel/proxy.ts` compara o endereço pedido com o claim assinado. Conta sem vínculo cai em `/endereco-errado`, com o link do endereço certo; a API responde 403. Quem tem dois clientes troca pelo endereço.
- `scripts/cadastrar_cliente.py --subdominio` e link do resumo semanal pelo subdomínio.
- Com `PAINEL_DOMINIO_BASE` vazia nada disso liga, e o painel se comporta como hoje.

Segurança:

| Achado | Gravidade | O que foi feito |
| --- | --- | --- |
| Diretor desfazia bloqueio feito pela plataforma | Média | 0087: a linha guarda a origem do bloqueio e só a plataforma desfaz o dela |
| Assistente aceitava texto amplificado por CTE, subconsulta e `\|\|` | Média | Validador recusa; 0088 limita a 2 perguntas em andamento por pessoa e 6 por cliente |
| Número com expoente era reescrito pelo parser (`1e3` virava `1`) | Média | Validador recusa antes do parse |
| Token do webhook do CRM ia para o Sentry | Média | Rota fora da amostragem e token trocado por `[chave]` |
| Janela de suporte valia depois de a pessoa deixar de ser operadora | Baixa | 0087 |
| Todo perfil lia `cnpj`, `conta_origem` e `plano_codigo` do cliente | Baixa | 0087: `select` só nas colunas que a tela usa |
| `responderConvite` sem a barreira do segundo fator | Baixa | Barreira incluída |
| POST de `/sair`, exportação e assistente sem conferência de origem | Baixa | Conferem `Origin` |
| Imagem corrompida aceita como avatar do assistente | Baixa | Conferência do fecho do arquivo e imagem padrão quando a do cliente falha |
| `es-toolkit` 1.52.0 com alerta alto, via recharts | Alta no `npm audit` | Lockfile em 1.54.0; a auditoria falha quando o `npm audit` não responde |

## Testes

| Conjunto | Resultado |
| --- | --- |
| Lint e tipos | Sem erro |
| Vitest | 76 arquivos, 1.429 testes |
| pgTAP em banco limpo, 76 migrations do zero | 68 arquivos, 1.955 asserções, nenhuma falha |
| Playwright do repositório | 15 de 15 |
| Testes Python | 459, com 44 pulados por falta de banco, como no CI |
| `conferir_isolamento_tenants.py` | 17 vínculos, nenhuma linha de outro cliente |
| Varredura no navegador | 10 combinações de perfil e aparelho, até 29 rotas cada: sem estouro lateral, rodapé em todas |

Quatro agentes exercitaram o painel como usuário e como atacante: acesso e convites, assistente, telas e ergonomia, multi-cliente. Os defeitos que acharam foram corrigidos e conferidos de novo no navegador, entre eles a troca de senha que aceitava a senha atual errada no Auth local sem a opção ligada (ver abaixo).

## O que fica com o João

Na publicação, nesta ordem:

1. Aplicar 0086, 0087 e 0088. O painel que está no ar segue funcionando com elas.
2. Depois da 0087, marcar `bloqueio_origem = 'plataforma'` nas contas que o suporte bloqueou antes dela, senão o diretor ainda as reativa.
3. Publicar o painel. O "Sair" passa a encerrar só a sessão do navegador.
4. Conferir no Dashboard do Auth de produção se a troca de senha exige a senha atual. No Auth local sem essa opção a tela aceitava a senha atual errada; com ela ligada a tela recusa.
5. Para ligar o endereço por cliente: `CNAME` e domínio na Vercel, `PAINEL_DOMINIO_BASE=apotecs.com.br` na Vercel e nas variables do GitHub, `--subdominio` no cadastro do cliente. Redirect URLs com o endereço exato de cada cliente, sem curinga.

Decisões:

- Link de convite e de recuperação de senha: hoje vai para o endereço fixo. Trocar os modelos para `{{ .RedirectTo }}` com curinga liberado deixa quem chama `/auth/v1/recover` escolher o subdomínio que recebe o token; a recomendação é manter o endereço fixo.
- Teto diário do assistente por usuário: um usuário ainda esgota o teto do cliente com 20 reservas, agora mais devagar.
- A exigência do segundo fator não é desfeita quando alguém deixa de ser diretor ou financeiro. É o lado seguro, mas a tela não oferece como desfazer.
- Os três aceites vencidos em `painel/scripts/auditar-dependencias.mjs` podem sair: o `npm audit` não lista mais esses pacotes.
- Conformidade: não há política de privacidade nem termos de uso publicados, e a identificação do fornecedor depende de CNPJ que ainda não existe. As perguntas ao assistente não têm prazo de retenção e a auditoria guarda 7 dias. São textos para escrever com advogado.

## O que não foi verificado

- Safari e Firefox, e aparelho de verdade: os testes usaram o Chromium emulando iPhone, iPad e Android.
- O assistente com o modelo real: resistência a prompt injection e formatação das colunas.
- Cookie entre subdomínios irmãos em produção: `*.localhost` não é o mesmo site para o navegador, então só a conferência de `Origin` foi testada.
- Configuração da Vercel, do Dashboard do Supabase e do DNS.
- Tela de carga com pedido real: o cliente da demo não tem configuração de carga.
