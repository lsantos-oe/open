---
description: Status report de um projeto do Open (progresso, desvio, atrasos, riscos e próximos passos)
argument-hint: <nome do projeto ou do cliente>
---

Projeto: $ARGUMENTS

1. Ache o projeto com `find_project` (ou `search`). Se houver mais de um, pergunte qual é.
2. Use `generate_status_report` e, se precisar de detalhe, `get_project`.
   - Sem parâmetros, o relatório traz tudo (status por frente, fases, atrasos, riscos e pontos em aberto).
   - Para o que vai ao cliente, use `model` com o nome de um modelo salvo do projeto (o mesmo da tela de status
     report: aplica as seções e as frentes dele). Ou escolha `sections` (`statusByFront`, `phases`, `openPoints`,
     `risks`, `delays`) e `phaseIds` (só algumas frentes). `comment` acrescenta o comentário do período.
   - Se a pessoa disser "o report do cliente" e não souber o modelo, pergunte qual modelo usar.
3. Entregue: progresso, desvio vs. baseline, go-live previsto, status de cada frente (saúde, situação, próximo passo
   e com quem está), tarefas atrasadas (com responsável), riscos abertos, pontos em aberto (tipo, lado e frente) e
   próximos passos — pronto para colar num e-mail ao cliente.
4. Se o status de alguma frente estiver vazio ou antigo, avise e pergunte se quer atualizar (`update_phase` com
   `Health`, `Situation`, `StatusSummary`, `NextStep`, `WithWhom`). Só grave depois da confirmação.
