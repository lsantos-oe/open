# Status report — levantamento e proposta (v2, refinada)

Data: 11/12/2026 · Ponto de partida: briefing do caso P26000011 (Lockton LatAm), mas o desenho vale para qualquer projeto

**Decisões já tomadas:** não haverá perfil Executivo/Técnico (quem escolhe o que entra no report define o público); datas ficam como estão; o report passa a refletir a operação do time (pontos em aberto, notas e atas) e a ser personalizável; vários modelos por projeto; notas e atas só as manuais; sem seção "O que mudou" (gerar vários reports já basta por ora).

## 1. Resumo

O report de hoje é um **retrato do plano** (resumo de 4 números, marcos, plano completo, atrasos, riscos). A operação do time vive em outros lugares do Open: pontos em aberto, notas e atas do diário, visão geral. Nada disso entra no report, e o que se configura (seções e colunas) fica só no navegador de quem gerou.

Direção: transformar o report num **conjunto de seções que a pessoa liga, filtra, ordena e salva como modelo do projeto**. O briefing (status por frente, bloqueios com responsável) vira duas dessas seções; notas, atas, visão geral e blocos de texto livre são as outras.

## 2. Levantamento: como o report funciona hoje

### 2.1 Três geradores diferentes, nenhum compartilha lógica

| Gerador | Arquivo | Usado por | Observação |
|---|---|---|---|
| HTML (padrão e Ploomes) | `src/utils/statusReport.ts` | botão "Exportar report" e link público | Roda no navegador, a partir do projeto carregado no app |
| Markdown do app | `src/utils/statusReportMarkdown.ts` | IA do app (`reportTools.ts`) | Usa `project.client` |
| Markdown da API/MCP | `supabase/functions/api/services/insights.ts` (`statusReport`) | tool `generate_status_report` | Já lê pontos em aberto e lista todos os clientes |

Qualquer campo novo precisa ser lido pelos três, ou o report muda conforme o canal. Esse é o maior risco de escopo da proposta.

### 2.2 Link público

O HTML é gerado no navegador de quem clica, enviado como arquivo estático ao bucket público `status-reports` e aberto em `/report/:projeto/:arquivo` dentro de um iframe. Consequências que valem para o desenho:

- **O link é um retrato congelado.** Texto novo (comentário do período, status por frente) fica preservado em links antigos sem esforço extra.
- **Não há registro estruturado do que foi publicado.** Só o HTML. Sem dados guardados, não dá para responder "o que mudou desde o último report" automaticamente.
- Limite de **3 links por projeto**; para criar o quarto é preciso sobrescrever um (a URL é mantida).

### 2.3 Cada lacuna do briefing, contra o código

| Lacuna observada | Causa no código | Já existe algo aproveitável? |
|---|---|---|
| Sem onde registrar o status de uma frente | `phases` tem só `id, project_id, name, order` (+ `is_unassigned`) | Não. Colunas novas |
| Ponto em aberto sem lado responsável nem marco | `open_points` tem `owner` (pessoa), `linked_entry_id` (tarefa/marco) e **`linked_phase_id`** | `linked_phase_id` **já existe no banco e no OData** (`LinkedPhaseId`), mas não está no tipo `OpenPoint` do app nem em nenhuma tela. `linked_entry_id` já serve de "marco impactado". Falta só o lado (Ploomes/Cliente/Terceiro) e o tipo |
| Marco sem data mostra "—" sem motivo | `buildMilestonesSection` imprime `fmtDate(plannedDate)`; sem data vira "—". Não há campo de condição | Não |
| Visão geral e notas fora do report | O report nunca lê `project.overview`; `charterDoc` só entra se a seção "Charter" estiver ligada (desligada por padrão) | O conteúdo existe (Markdown); falta um campo de "comentário do período" |
| Cabeçalho com só um cliente | `buildStandardHeader` e `buildPloomesHeader` usam `project.client`, que o app deriva de `clientIds[0]` | Sim: o projeto tem `clientIds` completos e existe **grupo de clientes** (`G…`, ex.: Lockton LatAm) |

### 2.4 Os bugs, com causa

**No report**

1. **Marco Bloqueado aparece como "Backlog".** `buildMilestonesSection` só conhece três estados (`done`, `overdue`, `pending`) e rotula todo o resto como `entry.pending` = "Backlog". A tabela do plano usa o status real e não tem o problema. Correção: usar o status real e manter o atraso como etiqueta ao lado, como o plano já faz.
2. **Fase "Sem fase" entra na tabela de marcos.** `buildMilestonesSection` percorre todas as fases, inclusive a fase-balde oculta (`isUnassigned`), e não filtra entradas `hiddenFromPlan`. A seção do plano também não filtra nenhum dos dois (o grep por `isUnassigned` e `hiddenFromPlan` no arquivo não acha nada). O briefing só viu o efeito nos marcos; confirmo no report real se o plano repete.
3. **Cabeçalho com um cliente só.** Ver 2.3.

**No conector MCP**

4. **Tarefa criada já Concluída grava início e fim reais = hoje.** `services/tasks.ts` (criação) define `actual_start`/`actual_end` como `today` sempre que o status inicial é `in_progress` ou `done`. A API de criação não aceita datas reais.
5. **Ponto em aberto não pode ser editado.** Existem `create_open_point` e `resolve_open_point`, não há atualização. Resolver e recriar perde comentários e histórico.
6. **O projeto não aceita datas próprias.** É por desenho: início e fim do projeto são derivados das tarefas. Recomendo **manter assim** (uma única fonte de verdade; evita projeto dizendo uma data e plano outra). A data de cada frente no report vem do marco mais tardio da fase (3.3).

## 3. Proposta refinada

### 3.1 O report como catálogo de seções

Cada seção liga e desliga, tem suas próprias opções e pode mudar de ordem. O que está marcado define o público: um report só com frentes e bloqueios serve ao executivo; com plano e riscos, ao time.

| Seção | Situação | Opções |
|---|---|---|
| Cabeçalho | existe, corrigido | Mostra grupo de clientes (ou todos os clientes), líder, data, conclusão prevista, saúde geral |
| Comentário do período | **novo** | Texto escrito na geração; fica salvo com o link |
| Resumo (4 indicadores) | existe | Sem mudança |
| Status por frente | **novo** | Uma linha por fase: saúde, situação, resumo, próximo passo, data do marco mais tardio, com quem está. Escolher quais frentes entram |
| Pontos em aberto | **novo** | Mostrar por tipo (bloqueio, decisão, informativo); agrupar por lado responsável, por frente ou por prioridade; mostrar dias em aberto e marco impactado; incluir os resolvidos no período |
| Notas e atas | **novo** | Só as notas manuais do diário e as atas de reunião (os eventos automáticos do histórico ficam de fora), por período (desde o último report, 7, 15 ou 30 dias, tudo); incluir ou não as atas; sem os comentários |
| Visão geral do projeto | **novo** | O texto da visão geral |
| Charter, Equipe | existem | Sem mudança |
| Marcos | existe, corrigido | Agrupados por frente; status real; concluídos sim ou não |
| Plano | existe | Colunas como hoje; escolher quais frentes entram; sem fase-balde e sem itens ocultos |
| Atrasos, Riscos | existem | Sem mudança |
| Blocos de texto livre | **novo** | Quantos quiser, com título (ex.: "Fora do escopo", "Combinados"). Valem só para aquele report |

### 3.2 Personalização

- **Seletor de frentes:** escolhe quais fases entram nas seções que listam fases. Resolve "Fora de escopo" e frente interna sem apagar nada.
- **Ordem das seções:** arrastar na tela de geração.
- **Vários modelos salvos por projeto, com nome e compartilhados com o time** (ex.: "Cliente", "Interno"): "salvar como modelo" guarda seções, opções, ordem e frentes (não o texto do período). Quem gera depois já abre com o último usado. Hoje a configuração mora em `localStorage` (`reportConfig_<projeto>`), então outra pessoa ou outro navegador começa do zero. O campo `Project.reportPrefs` existe no tipo, mas não tem coluna no banco nem uso: é onde o modelo deve morar.
- **Idioma na geração:** o do projeto como padrão, com troca para PT, ES ou EN. Textos escritos à mão ficam no idioma em que foram digitados.
- **Fora desta rodada:** modelos da organização (um "padrão Enterprise" para todos os projetos) e renomear títulos de seção.

### 3.3 Status por frente (fase)

Campos opcionais na fase; projeto sem preenchimento fica como hoje.

| Campo | Notas |
|---|---|
| Saúde | Verde, amarelo ou vermelho. Manual, com cor sugerida pela tela (marco atrasado ou bloqueio aberto) |
| Situação | Em produção, Em desenvolvimento, Em validação, Aguardando cliente, Aguardando terceiro, Fora de escopo. Lista no app, sem CHECK no banco |
| Resumo | 1 linha |
| Próximo passo | Texto curto. É onde cabe a condição quando algo depende de outro evento ("após o VoBo") |
| Com quem está | Ploomes, Cliente, Terceiro, em ordem (aceita "Ploomes, depois Cliente") |
| Atualizado em / por | Automático; o report mostra frente sem atualização há muitos dias |

**Datas, sem mudança de modelo:** não há campo de data novo. A data-alvo da frente é a do marco mais tardio da fase; marco sem data aparece como "A definir" em vez de "—". A condição vai no Próximo passo ou no Resumo.

Edição: painel "Status" no cabeçalho da fase e uma tela com todas as frentes em linhas (é a mesma tabela do report, editável).

### 3.4 Pontos em aberto

Aproveitar o que existe e acrescentar o mínimo:

- **Frente**: expor `linked_phase_id`, que já está no banco.
- **Marco impactado**: `linked_entry_id`, que já existe.
- **Lado responsável** (novo): Ploomes, Cliente ou Terceiro. É a organização que precisa agir; o `owner` continua sendo a pessoa.
- **Tipo** (novo): Bloqueio, Decisão ou Informativo.
- **Dias em aberto**: calculado de `created_at`.
- **Edição**: `update_open_point` no MCP e PATCH em OData, preservando comentários e histórico.

### 3.5 Correções do report (etapa A)

- Marco Bloqueado aparece como Bloqueado; atraso vira etiqueta ao lado.
- Fase-balde e itens ocultos saem da tabela de marcos e do plano.
- Cabeçalho: se os clientes do projeto são todos de um grupo, mostra o grupo e a quantidade ("Lockton LatAm · 6 clientes"); senão os nomes (até 3, depois "+N"). Vale também para os dois Markdown.

### 3.6 API / MCP

- Fase: campos novos no OData e em `update_phase`.
- Ponto em aberto: `LinkedPhaseId`, `Side`, `Kind` em `create_open_point` e no novo `update_open_point`.
- Tarefa: `ActualStart` e `ActualEnd` opcionais na criação (corrige o bug 4).
- `generate_status_report`: aceita as mesmas seções e opções e usa o modelo salvo do projeto. Os três geradores compartilham a **especificação** (catálogo de seções, esquema da configuração, rótulos), sincronizada para a API como já se faz com `domain/`. Cada ambiente monta o seu report, e um teste com o mesmo projeto de exemplo garante que mostram o mesmo conteúdo. Um montador único só seria possível se a API carregasse o projeto no formato do app, e isso é obra maior sem ganho proporcional.
- `guides.ts` e o comando `status-projeto` do plugin atualizados.

## 4. Ordem de entrega

| Etapa | Conteúdo | Tamanho | Migração |
|---|---|---|---|
| A | Correções do report (3.6), `ActualStart/End`, `update_open_point` | P | não |
| B | Catálogo de seções, vários modelos salvos por projeto, seletor de frentes, ordem, idioma. Entram já: visão geral, notas e atas, pontos em aberto, blocos de texto, comentário do período | G | sim (modelos do projeto, comentário no link) |
| C | Status por frente (campos, edição, seção) | M | sim |
| D | Pontos em aberto com lado, tipo e frente (UI e MCP) | M | sim |

Como a seção Pontos em aberto já sai na B (com o que existe hoje), o time ganha valor antes de D.

## 5. Riscos

- **Dois motores de report** (navegador e API): mitigado pela especificação compartilhada e pelo teste com o mesmo projeto.
- **Limite de 3 links por projeto:** com vários modelos e sem a seção "O que mudou", quem gera relatórios diferentes para públicos diferentes vai esbarrar nesse teto (hoje o quarto exige sobrescrever um). Ver pergunta abaixo.
- **Status velho:** campos manuais envelhecem; mostrar "atualizado há N dias" na frente e realçar acima de um limite a combinar.
- **Links públicos antigos:** continuam como foram gerados (HTML estático), sem o novo layout. É desejado.
- **Notas e atas no link público:** o conteúdo vai para um link aberto a quem tiver o endereço. Antes de gerar, a tela mostra o que entra, e as seções novas começam **desligadas** em projetos que já tinham configuração, para ninguém publicar uma nota interna sem querer.

## 6. Decisões fechadas e pergunta em aberto

Fechado: sem "O que mudou"; vários modelos por projeto, com nome; notas e atas só manuais; sem perfil Executivo/Técnico; limite de 10 links por projeto (feito na etapa A).

Entregue na etapa A (11/12/2026), além do que estava planejado: widgets do cabeçalho escolhíveis no report em HTML (cliente, líder, dev, status, duração, variação, conclusão prevista, data) e título da página/aba com projeto e data.

Aguardando confirmação (assumi o que está abaixo e sigo assim se não houver objeção):
- **Datas:** nenhum campo novo, "A definir" no lugar do "—", condição escrita no Próximo passo.

Nova pergunta, consequência de gerar vários reports:
- **Limite de 3 links por projeto.** Subir para um número maior (por exemplo 10), ou manter 3 e dar um nome ao link para facilitar a sobrescrita? Recomendo subir o limite: o link é só um HTML pequeno no bucket e o limite existia para forçar uma escolha, que agora atrapalha.
