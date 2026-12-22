# O cliente piloto tem Bulk contratado? Registro de 21/12/2026

Atualizado em 22/12 com a leitura da produção e uma chamada ao Bulk. Este registro junta o que já foi testado sobre o Bulk do ERP de origem com a base do cliente piloto e classifica cada trava da carga entre 11/10 e 25/11. O repositório é público, então cliente, base e usuário de API aparecem sem nome.

## Resposta curta

Não dá para afirmar. O Bulk respondeu 403 nas quatro vezes em que foi chamado com a credencial do piloto, a última em 22/12, sempre pela rota documentada da v1. O 403 sai igual quando o pacote não tem Bulk e quando o usuário de API não tem a permissão de carga em massa, e essa permissão nunca foi pedida. Quem separa os dois casos é a tela Integrações, Consumo de APIs do ERP, ou o administrador da base marcando o Bulk no usuário de API para uma nova sondagem.

Nenhuma trava da carga no período veio da falta do Bulk. A carga roda só pelo REST desde a migration 0040.

## O que foi testado

| Data | Credencial | Rota | Resposta | O que prova |
| --- | --- | --- | --- | --- |
| 11/10 | usuário de teste do fornecedor, base de demonstração | `group/v2/bulk-data/v1` | 404 "Unknown endpoint" | Só que a rota estava errada. Não era a base do piloto nem a rota documentada (ADR 0020) |
| 17/10 | piloto, v1 com Basic | `public/api/bulk-data/v1` | 403 em todo o Bulk | O usuário de API tinha acabado de nascer e não tinha autorização nenhuma: 17 de 19 recursos deram 403 |
| 20/10 | piloto, depois da liberação | `public/api/bulk-data/v1` | 403, 0 de 5 | O pedido de liberação listou só REST, por decisão nossa de 17/10. O 403 era o esperado |
| 25/11 | piloto, primeira carga em produção | a mesma, pelo carregador | 403, seguiu só REST | O mesmo de 20/10 |
| 22/12 | piloto, uma chamada avulsa | `public/api/bulk-data/v1/income`, de 21/12 a 22/12 | 403 `Permission denied`, sem `developerMessage`, em 0,5 s | A rota existe e a credencial vale, mas o acesso ao Bulk segue negado. Nada mudou desde 25/11 |

Os dois primeiros testes com o piloto estão nas notas de sessão, fora do git. Os arquivos brutos das respostas não foram guardados. O terceiro ficou no log da execução da carga. O de 22/12 foi uma chamada só, sem nova tentativa, feita depois de conferir que a credencial local era a da base do piloto; a resposta não foi gravada.

Em 21/12 a busca no histórico (`git log -p --all -S"bulk"`) só achou a sondagem de 11/10 e o código do carregador. Não há resposta registrada do Braga sobre o pacote; em 17/12 ele ficou de tratar disso com o responsável pelo ERP no cliente.

## Leitura da produção em 22/12

Consulta só de leitura, em transação `read only`, no banco de produção.

| O que foi lido | Resultado |
| --- | --- |
| `app.requisicao_registro` com `sistema = 'erp_bulk'`, por cliente, rota e status | Nenhuma linha |
| Janela que a tabela guardava | De 16/12 a 21/12, 8.327 linhas, 8.298 delas do REST do ERP |
| `app.modo_carga` do piloto | Só REST, conferido pela última vez em 25/11 |
| `app.modo_carga` da segunda base | Só REST, conferido pela última vez em 22/11 |

O carregador não chamou o Bulk nenhuma vez na janela guardada. O motivo é a regra de `_usar_bulk` em `scripts/carregar_origem.py`: depois de um Bulk recusado, a carga só volta a tentar 30 dias depois da última conferência (`reverificar_bulk_dias`, padrão 30). A data de 25/11 confirma o 403 da primeira carga, porque `gravar_modo` com só REST é chamado apenas quando o Bulk responde indisponível.

Pela mesma regra, a primeira carga do piloto com data a partir de 25/12 tenta o Bulk sozinha, e a chamada entra em `app.requisicao_registro` com rota e status. Isso vale se o padrão de 30 dias não foi trocado na configuração do cliente. A da segunda base faz o mesmo a partir de 22/12.

## O que falta para fechar

O teste por chamada se esgotou: o 403 de 22/12 é o mesmo de outubro e de novembro, e repetir a chamada não separa pacote de permissão. Restam dois caminhos, os dois do lado do cliente:

- A tela de consumo de APIs no ERP do piloto, que mostra o pacote contratado.
- O administrador da base marcar o Bulk no usuário de API. Se depois disso a chamada der 200, o pacote tem Bulk; se o ERP não oferecer a opção ou o 403 continuar, não tem.

A carga do piloto vai tentar o Bulk sozinha na primeira execução a partir de 25/12 e deve receber o mesmo 403, a menos que a permissão mude antes. Isso não trava nada: ela segue pelo REST e só volta a tentar 30 dias depois.

## Travas da carga de 11/10 a 25/11

"Nossa" é erro ou escolha do nosso código, configuração ou operação. "Permissão" é recurso não liberado ao usuário de API no ERP. "Pacote" é limite do plano contratado pelo cliente.

| Data | O que travou | Causa | Como saiu |
| --- | --- | --- | --- |
| 11/10 | Bulk com 404 "Unknown endpoint" | Nossa: rota da v2 que não existe na documentação | Rota da v1 no `sondar_origem.py` |
| 11/10 | Cinco recursos REST com 403 no usuário de teste | Permissão | Não se aplica ao piloto |
| 17/10 | Gateway com 404 "no Route matched" | Nossa: subdomínio errado na URL | URL com o prefixo do usuário de API |
| 17/10 | Token da v2 com 401 | Nossa: a credencial é da v1, com Basic | Sondagem e carregador aceitam Basic |
| 17/10 | 17 de 19 recursos com 403 | Permissão: usuário de API nasce sem autorização | Liberados pelo cliente em 20/10 |
| 20/10 | Sondagem caía com timeout de leitura do gateway | Nossa | Tratamento do timeout na sondagem |
| 20/10 | Diário de obra (progress-logs) com 403 | Permissão | Segue sem liberar; a carga não para por isso |
| 20/10 e 25/11 | Bulk com 403 | Não dá para separar permissão de pacote | Carga só pelo REST (0040) |
| 29/10 | Segunda base sem como criar usuário de API | Permissão: só administrador da base cria | Usuário criado depois do perfil de administrador |
| 16/11 | Segunda base com 403 em empreendimentos, unidades, tabelas de preço e saldos | Permissão | Liberados antes da primeira carga |
| 22/11 | Segunda base: 429 depois de poucas chamadas, com espera de 23 horas | Pacote: cota de 100 chamadas por dia, confirmada em 24/11 | Teto configurado baixado de 1.000 para 100 |
| 22/11 | Carregador dormiu com a transação aberta até o job estourar o tempo | Nossa | PR 35: espera longa vira parada por cota |
| 23 e 24/11 | Aprovação do job não registrava pela tela | Nossa: execução criada com o repositório privado | Execução nova e aprovação pelo terminal |
| 24/11 | Segunda base com staging vazio depois da carga | Nossa: só empreendimento tipo 1 ou 2 virava obra | Migration 0057 |
| 24/11 | Credencial do piloto com 401 | Sem causa confirmada; não se repetiu em 25/11 | Teste de uma chamada em 25/11 deu 200 |
| 25/11 | Títulos a pagar recomeçavam do zero a cada dia | Nossa: sem retomada por título | Migration 0059 |
| 25/11 | Environments sem conexão depois da troca da senha do banco | Nossa: troca sem regravar os segredos | Segredos regravados no mesmo dia |
| 25/11 | Mapa imobiliário com 400 | Nossa: parâmetro da chamada | PR 68, em 17/12 |
| 25/11 | Carga do piloto parou em 1.000 chamadas | Nossa: teto diário que escolhemos. Não houve 429 | Retomada no dia seguinte; base completa em 19/12 |

Das 19 linhas, 11 têm causa nossa, 5 são permissão no ERP, 1 é pacote do cliente (o da segunda base, não o do piloto) e 2 ficam sem causa separada: o 403 do Bulk e o 401 de 24/11.

O pacote do piloto continua desconhecido. Em 25/11 foram 1.000 chamadas REST em cinco minutos sem 429, e em dezembro mais de 5.000 num dia sem bloqueio, o que não mede o pacote: o REST pago pode cobrar excedente em vez de bloquear.
