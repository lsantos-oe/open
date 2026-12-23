import { useState, ReactNode } from 'react'
import { CollapsibleSection } from '@/components/ui/CollapsibleSection'
import {
  WalletIcon, PortfolioIcon, FolderIcon, SupportIcon, TasksIcon, GearIcon, UsersGroupIcon, GuideIcon,
  RetroIcon, TimeOffIcon, SearchIcon, NoteIcon, ChatBubbleIcon, SpreadsheetIcon, LinkIcon,
} from '@/components/ui/icons'

interface Section {
  id: string
  title: string
  summary: string
  icon: ReactNode
  content: ReactNode
}

function Code({ children }: { children: ReactNode }) {
  return <code className="px-1 py-0.5 rounded text-[13px]" style={{ background: 'var(--surface-subtle)', color: 'var(--text-primary)' }}>{children}</code>
}

function Ul({ children }: { children: ReactNode }) {
  return <ul className="list-disc pl-5 space-y-1">{children}</ul>
}

const SECTIONS: Section[] = [
  {
    id: 'wallet',
    title: 'Carteira (clientes)',
    summary: 'Base de clientes: status, responsáveis (CS), contatos, notas e histórico.',
    icon: <WalletIcon className="w-5 h-5" />,
    content: (
      <>
        <p>É a base de clientes da empresa. Cada cliente tem nome, país, link do registro no Ploomes, <strong>status</strong> (Pré-venda, Implantação ou Sustentação e novos projetos), responsáveis (CS) com o histórico de trocas, contatos e <strong>notas</strong>.</p>
        <p>As notas usam o <strong>editor de blocos</strong> (veja a seção "Editor de blocos e edição em conjunto") e podem ser editadas por várias pessoas ao mesmo tempo.</p>
        <p>A seção <strong>Documentação</strong> do cliente reúne a documentação de <strong>todos os projetos ligados a ele</strong> (cada projeto numa subseção, com link para abri-lo) e também permite adicionar documentos <strong>direto no cliente</strong>: links, arquivos e textos, com público técnico/executivo e etiquetas, como na aba do projeto.</p>
        <p>É daqui que vêm os clientes disponíveis ao criar um projeto ou um incidente — não existe texto livre de cliente. Para cadastrar muitos de uma vez, use <strong>Importar → Clientes</strong>.</p>
        <p>Na página do cliente você vê os projetos vinculados e a linha do tempo do que aconteceu neles.</p>
        <p><strong>Grupos de clientes.</strong> Na aba <strong>Grupos</strong> da Carteira você reúne <strong>2 ou mais clientes</strong> (por exemplo, empresas do mesmo conglomerado): clique em <strong>+ Grupo</strong>, ou marque clientes na lista e use <strong>Agrupar</strong> (ou <strong>Adicionar a grupo</strong> para um grupo que já existe). A página do grupo compila o que é dos clientes membros — <strong>contatos, projetos, incidentes, tarefas avulsas, notas e documentação</strong> — e fica só para leitura nessas áreas: para adicionar algo novo, use o cliente ou o projeto.</p>
        <p>Dá para colocar um <strong>contato direto no grupo</strong>: ele passa a estar ligado a <strong>todos os clientes</strong> do grupo, inclusive aos que entrarem depois, e o vínculo some se o contato sair do grupo (o que já estava ligado à mão é preservado). Por padrão um cliente participa de <strong>um grupo só</strong>; em Configurações → Grupos de clientes dá para permitir vários. Se o grupo ficar com menos de 2 clientes, o Open só avisa. O grupo aparece como etiqueta na página de cada cliente e na busca (⌘K).</p>
      </>
    ),
  },
  {
    id: 'portfolio',
    title: 'Portfólio (projetos)',
    summary: 'Lista ou kanban de projetos, criação (inclusive em branco) e edição em massa.',
    icon: <PortfolioIcon className="w-5 h-5" />,
    content: (
      <>
        <p>Lista todos os projetos, em visão de <strong>lista</strong> ou <strong>kanban</strong> (alternando no topo). No <strong>funil</strong>, o interruptor <strong>Só os meus</strong> mostra só os projetos onde você está no time, e <strong>Atrasados</strong> mostra os que estão com prazo vencido.</p>
        <p><strong>Novo projeto:</strong> escolha um modelo — <em>Nova Conta</em> ou <em>Novo Projeto</em>, que já vêm com fases e tarefas — ou <strong>Projeto em branco</strong>, sem fases, tarefas nem cronograma, para montar tudo do zero (você ainda escolhe o tipo, que só serve para agrupar).</p>
        <p>No <strong>kanban</strong>, clique duas vezes numa raia (num espaço vazio) para criar um projeto já nesse status.</p>
        <p>Marque as caixinhas nas linhas/cards para abrir a barra de <strong>edição em massa</strong> (arquivar, trocar líder, trocar cliente ou status de vários projetos).</p>
        <p>Projetos arquivados ficam fora da lista principal — veja pelo link "mostrar arquivados" no fim da lista. Para trazer projetos de uma planilha, use <strong>Importar → Projetos</strong>.</p>
      </>
    ),
  },
  {
    id: 'project',
    title: 'Página de um projeto',
    summary: 'Overview, Plano, Tarefas (kanban), Riscos, Diário e Documentação.',
    icon: <FolderIcon className="w-5 h-5" />,
    content: (
      <>
        <p>A aba <strong>Visão geral</strong> (Overview) é uma página só, rolando de cima para baixo: o <strong>dashboard</strong> (indicadores, datas, acesso rápido à Proposta e ao Negócio no Ploomes, links e <strong>anotações</strong> do projeto), a <strong>equipe</strong> e o <strong>Charter</strong> — sponsor e orçamento mais um documento único (objetivos, escopo, restrições, premissas…) que vem com um modelo pronto. Anotações e Charter são editados com o editor de blocos, ao vivo e por mais de uma pessoa.</p>
        <p>O <strong>Plano</strong> é o cronograma: fases, tarefas, marcos e reuniões, com datas, dependências, baseline e variação. Cada tarefa mostra <strong>sinais</strong> calculados na hora: <em>atrasada</em> (prazo passou e não foi concluída), <em>parada</em> (sem atividade há 5 dias ou mais) e <em>bloqueada</em>. Num projeto em branco o Plano começa vazio: adicione uma fase ou uma tarefa direto.</p>
        <p><strong>Datas:</strong> início e fim ficam num calendário só. O primeiro clique marca o início e o segundo, o fim; o rodapé soma dias úteis e corridos e os feriados aparecem com um ponto. Para mudar só o prazo, clique direto nele. Em tarefas, mudar o início leva o prazo junto, com a mesma duração. Também dá para digitar: <em>5/1</em>, sem o ano, vira o 5 de janeiro mais próximo.</p>
        <p>A aba <strong>Tarefas</strong> mostra o kanban do projeto (ou uma tabela). Para criar uma tarefa nova: botão <strong>+ Tarefa</strong> na barra ou <strong>duplo clique</strong> numa raia (num espaço vazio) — a tarefa já nasce no projeto e no status da raia. Arrastar um card muda o status.</p>
        <p>A aba <strong>Riscos</strong> lista os riscos do projeto com probabilidade, impacto, score, responsável, prazo e tarefas de mitigação.</p>
        <p>O <strong>Diário</strong> reúne <strong>Pontos em aberto</strong>, <strong>Reuniões</strong> (notas/ata e itens de ação, decisão e informação), <strong>Log de atrasos</strong> e <strong>Histórico</strong> do projeto, com comentários e anexos. Notas de reunião, descrição de ponto em aberto e notas do histórico também usam o editor de blocos.</p>
        <p>A aba <strong>Documentação</strong> reúne os documentos do projeto: <strong>links</strong>, <strong>arquivos</strong> (até 25 MB) e <strong>textos</strong> (caixas de texto com o editor de blocos, que várias pessoas editam juntas). Ela se alimenta de dois lugares: o que você adicionar direto na aba (botões <strong>+ Link</strong>, <strong>+ Arquivo</strong> e <strong>+ Texto</strong>) e os <strong>links e anexos das tarefas de documentação</strong> do projeto, que aparecem aqui sozinhos — sem copiar: o conteúdo continua na tarefa, e para trocar ou remover um deles você usa a tarefa (o botão <strong>Tarefa</strong> do item abre ela). Para marcar uma tarefa como de documentação, abra a tarefa e ative <strong>Tarefa de documentação</strong> (pode haver mais de uma por projeto; a tarefa "Documentação" do template Nova Conta já vem marcada). Cada documento tem o <strong>público</strong> (<em>técnico</em>, <em>executivo</em> ou <em>técnico e executivo</em>) e <strong>etiquetas</strong> livres; use os filtros no topo para achar rápido, e <strong>Classificar</strong> para definir público e etiquetas dos itens que moram numa tarefa.</p>
        <p>Você escolhe qual aba abre primeiro em Configurações → Preferências pessoais.</p>
      </>
    ),
  },
  {
    id: 'support',
    title: 'Sustentação (incidentes)',
    summary: 'Chamados com prioridade, prazo, responsável, tarefas e kanban.',
    icon: <SupportIcon className="w-5 h-5" />,
    content: (
      <>
        <p>Gestão de chamados ligados a um ou mais clientes, com prioridade, impacto, prazo e responsável. Ao criar, cliente e responsável já são pedidos no formulário, e você pode escrever a <strong>descrição</strong> com o editor de blocos.</p>
        <p>A lista de incidentes tem visão de <strong>lista</strong> e de <strong>kanban</strong>. No kanban, <strong>arraste o card para outra raia</strong> para mudar o status do incidente (Aberto, Em andamento, Aguardando cliente, Resolvido, Fechado); clicar no card abre o incidente.</p>
        <p><strong>Ao resolver ou fechar um incidente</strong> (ou concluir um projeto) que ainda tem tarefas abertas, o Open pergunta se elas também devem ser concluídas: abre uma janela com título, datas, responsável e status atual de cada tarefa. Todas vêm marcadas — desmarque as que devem continuar abertas e confirme. As tarefas escolhidas ficam <strong>Concluídas com Fim real = hoje</strong>; marcos e reuniões não entram. "Agora não" mantém tudo como está. Vale em qualquer lugar onde o status muda: kanban, detalhe, edição em lote e ações do assistente.</p>
        <p>Em <strong>Configurações → Templates de incidente</strong> dá para definir prioridade, impacto, tarefas padrão e uma <strong>descrição padrão</strong>; ao escolher o template no formulário, tudo já vem preenchido.</p>
        <p>Cada incidente tem suas próprias tarefas, pontos em aberto e histórico — igual ao Diário de um projeto. As tarefas aparecem em kanban (também com duplo clique numa raia para criar a tarefa já no incidente e no status da raia) ou em tabela. Na visão geral, a descrição é um documento que várias pessoas editam juntas.</p>
        <p>Dá para selecionar vários incidentes e aplicar ações em massa (status, prioridade, responsável, cliente), usar o interruptor <strong>Só os meus</strong> do funil e importar de planilha em <strong>Importar → Incidentes</strong>.</p>
      </>
    ),
  },
  {
    id: 'tasks',
    title: 'Tarefas',
    summary: 'Visão cruzada de tarefas: kanban, tabela e carga por pessoa.',
    icon: <TasksIcon className="w-5 h-5" />,
    content: (
      <>
        <p>Visão cruzada de todas as tarefas — de projetos, de incidentes ou <strong>soltas</strong> (sem projeto nem incidente) — em três modos: <strong>Kanban</strong>, <strong>Tabela</strong> (editável e agrupável) e <strong>Carga</strong>, a análise de capacidade do time.</p>
        <p><strong>Carga.</strong> Em vez de listas, mostra por pessoa: tarefas ativas (e em que status estão), <strong>atrasadas</strong>, as que vencem esta semana, <strong>sem prazo</strong> e quantas ela precisa <strong>validar</strong>, além de um <strong>mapa de 6 semanas</strong> com as tarefas em curso em cada semana contra um <strong>limite por pessoa</strong> (padrão 8; ajuste no campo e ele fica salvo neste navegador). A célula fica verde, amarela ou vermelha conforme chega ao limite; tarefas atrasadas pesam na semana atual, e marcos e reuniões não entram na conta. No topo há os totais do time e avisos prontos (quem passou do limite, quem tem folga, tarefas sem executor). <strong>Ver tarefas →</strong> abre a tabela já filtrada naquela pessoa; os filtros da página valem aqui também.</p>
        <p>Os status são Backlog, <strong>To Do</strong> (o que o time puxou para a semana), Em andamento, Validação/Teste, Concluído e Bloqueado. Os sinais <em>atrasada</em>, <em>parada</em> e <em>bloqueada</em> aparecem nos cards e na tabela, e a <strong>seta</strong> da barra ordena por data da tarefa ou do projeto/incidente (na tabela, também agrupa por responsável ou origem). O <strong>funil</strong> reúne os filtros em seções que abrem e fecham, com a seção <strong>Minhas tarefas</strong> (todas, só as em que você é executor, só as em que é validador, ou executor ou validador) e os interruptores <strong>Incluir projetos em backlog</strong> e <strong>Somente atrasadas</strong>; o número no funil mostra quantos filtros estão ativos. Os kanbans têm largura mínima por coluna e <strong>rolam para o lado</strong>.</p>
        <p>Para criar: botão <strong>+ Tarefa</strong> ou <strong>duplo clique numa raia</strong> do kanban (cria uma tarefa já naquele status). O formulário pede só <strong>nome, projeto (ou "Nenhum" para tarefa solta), responsável, início e prazo</strong>; descrição, validador, status, duração, risco, dependências, links e as opções do plano ficam recolhidos em <strong>Mais opções</strong>. No campo do responsável, a aba de contatos tem <strong>Criar novo contato</strong>, que já liga a pessoa ao cliente da tarefa. Uma <strong>tarefa solta pode ter vários clientes</strong>: no campo Cliente do modal, marque quantos precisar (na tabela, clique na coluna de origem).</p>
        <p>A descrição da tarefa usa o editor de blocos (títulos, listas, tabelas, imagens, menções).</p>
        <p><strong>Projetos em backlog:</strong> se o projeto ainda não começou (status Backlog), as tarefas dele <strong>não aparecem</strong> em Tarefas nem na página inicial — enquanto o projeto não inicia, a tarefa ainda não importa. Para vê-las, ative <strong>Incluir projetos em backlog</strong> (no funil de Tarefas, ou na lista da página inicial, que avisa quantas estão ocultas). A preferência fica salva neste navegador.</p>
        <p><strong>Comentários:</strong> no fim do modal da tarefa há uma conversa em cadeia, como numa rede social — cada comentário mostra quem escreveu e quando, e você pode <strong>responder</strong> (as respostas ficam aninhadas), <strong>editar</strong> e <strong>excluir</strong> os seus (admins moderam qualquer um). Digite <strong>@</strong> para mencionar alguém: a pessoa recebe uma notificação com link direto para a tarefa, e quem tem o comentário respondido também é avisado. Enter envia, Shift+Enter quebra a linha, e a conversa atualiza sozinha enquanto a tarefa está aberta. Vale para tarefas de projetos, de incidentes e soltas (subtarefas não têm conversa própria).</p>
        <p>Seleção em massa troca responsável ou status de várias tarefas; a seção <strong>Minhas tarefas</strong>, no funil, mostra só as suas (como executor, validador ou ambos). Para criar muitas tarefas de uma vez: <strong>Importar → Tarefas</strong>.</p>
      </>
    ),
  },
  {
    id: 'retros',
    title: 'Retros',
    summary: 'Retrospectivas do time com urna sigilosa, votos, ações e follow-up.',
    icon: <RetroIcon className="w-5 h-5" />,
    content: (
      <>
        <p>Área para retrospectivas do time: o que foi bom, o que pode melhorar e o que fazer a respeito. As retros aparecem no menu lateral quando você está em Retros.</p>
        <p><strong>Criar:</strong> título, data, período avaliado, link da gravação, condutor (opcional), participantes, retro anterior (para o follow-up), se os cards são <strong>anônimos</strong>, quantos <strong>votos</strong> cada pessoa tem e quem pode <strong>criar ações</strong> (só o condutor — padrão — ou todos os participantes).</p>
        <p><strong>Fases:</strong> Rascunho → <em>Urna aberta</em> (cada participante envia cards e só vê os próprios; o condutor vê todos — isso é garantido pelo banco, não só pela tela) → <em>Urna fechada</em> (os cards são revelados) → <em>Discussão</em> → <em>Encerrada</em>. Os participantes recebem aviso quando a urna abre, fecha ou reabre.</p>
        <p>O condutor (ou um admin) pode <strong>reabrir a urna</strong> enquanto a retro não estiver encerrada e a data não tiver passado — para estender a data, edite a retro e reabra.</p>
        <p>Cada card pode ser ligado a <strong>projetos, incidentes ou clientes</strong>. Depois de revelados, os participantes <strong>votam</strong> nos pontos mais importantes (os mais votados sobem na lista).</p>
        <p><strong>Ações:</strong> nascem de um ponto discutido, com responsáveis, envolvidos, indicador (como saber que deu certo), meta, resultado, prazo, status, nota de resolução, subações e comentários. Quem é citado como responsável ou envolvido recebe uma notificação com link direto para a ação.</p>
        <p><strong>Follow-up:</strong> numa retro ligada a uma anterior, o painel de follow-up lista as ações da retro passada para revisar uma a uma — <em>resolvida</em>, <em>descartada</em> ou <em>levada adiante</em> — e guarda o histórico dessas revisões.</p>
      </>
    ),
  },
  {
    id: 'time-off',
    title: 'Férias e folgas',
    summary: 'Créditos por trabalho extra, folgas, férias e a aprovação do líder.',
    icon: <TimeOffIcon className="w-5 h-5" />,
    content: (
      <>
        <p>A conta é feita por <strong>período</strong>: manhã, tarde ou noite valem 0,5 dia cada. Uma hora a mais ou a menos não entra.</p>
        <p><strong>Trabalho extra:</strong> registre o que fez ou vai fazer numa noite de dia útil, sábado, domingo ou feriado, com o cliente e o projeto. Depois de aprovado e quando a data chega, vira crédito, multiplicado pela regra do dia.</p>
        <p><strong>Folga e férias com créditos</strong> descontam só os dias úteis, já na aprovação. Folga de dia inteiro por mais de 2 dias corridos conta como férias com créditos. <strong>Férias CLT</strong> não são pedidas no Open: siga o processo do DP, no Ploomes. O saldo e as datas aparecem aqui quando um administrador usa <strong>Atualizar do Ploomes</strong>, junto com os dias vendidos e o período de 14 dias do ciclo atual (só você, seus líderes e administradores veem). Antes de pedir, use <strong>Simular férias CLT</strong>: mostra o desconto, o saldo que sobra, o descanso real contando o que emenda, com ou sem <strong>Emendar feriados</strong>, e as tarefas afetadas. Também avisa sobre as regras da CLT: 30 dias de antecedência, período de 14 dias, mínimo de 5, até 3 períodos e vencimento. Quem lidera escolhe também um liderado para simular.</p>
        <p><strong>Aprovação:</strong> quem aprova é o líder direto ou um administrador. O líder também vê os liderados dos seus liderados e pode lançar por alguém, já aprovado. Para várias pessoas de uma vez, use <strong>Lançar em tabela</strong> em Minha equipe: digite ou cole do Excel (pessoa, data, dias ou período, motivo). Para um prêmio ou ajuste rápido, digite os dias na coluna <strong>Adicionar créditos</strong> da tabela Pessoas; a justificativa é opcional. Nessa tabela, <strong>Disponível</strong> soma créditos e férias CLT: passe o mouse para ver a composição. O extrato nunca é editado: uma correção é um estorno.</p>
        <p><strong>Editar:</strong> abra o pedido e use <strong>Editar</strong>. Se quem muda é o líder direto ou um administrador, vale na hora. Se é a própria pessoa, o líder aprova de novo e, até lá, continua valendo o que já estava aprovado.</p>
        <p><strong>Quem mais estará fora:</strong> ao simular, pedir ou aprovar uma ausência, o Open mostra quem do mesmo time (mesmo squad ou mesmo líder) estará fora e quantos dias coincidem. É só informativo.</p>
        <p><strong>Tarefas na ausência:</strong> se houver tarefas nessas datas, a pessoa e o líder são avisados. Depois da aprovação, escolha para cada uma <strong>adiar</strong> (mostra o que muda junto), <strong>passar</strong> para outra pessoa (mostra a carga de cada uma) ou <strong>manter</strong>. O Open já faz a mudança.</p>
        <p><strong>Quem vê:</strong> você vê o seu painel e o dos seus liderados; administradores veem todos. Quem é administrador e também lidera alterna, em Minha equipe, entre <strong>Visão de líder</strong> (só a própria equipe) e <strong>Visão de admin</strong>. O resto do time vê só quem estará ausente e quando. No seu painel, escolha quantos dias à frente a lista de ausências mostra. Administradores definem o líder em <strong>Configurações → Usuários</strong> e as regras em <strong>Configurações → Férias e folgas</strong>.</p>
      </>
    ),
  },
  {
    id: 'editor',
    title: 'Editor de blocos e edição em conjunto',
    summary: 'Texto rico estilo Notion nos campos longos, com menções e imagens.',
    icon: <NoteIcon className="w-5 h-5" />,
    content: (
      <>
        <p>Os campos de texto longo usam um <strong>editor de blocos</strong>: títulos, listas, listas de tarefas, citações, tabelas, código, imagens e destaques.</p>
        <Ul>
          <li>Digite <strong>/</strong> para abrir o menu de blocos (e modelos, como o do Charter).</li>
          <li>Digite <strong>@</strong> para <strong>mencionar</strong> uma pessoa, projeto, incidente ou cliente. Quem é mencionado recebe uma notificação; menções a projetos, incidentes e clientes viram links clicáveis.</li>
          <li>Cole ou arraste <strong>imagens</strong> para dentro do texto (até 10 MB).</li>
          <li>Selecione um trecho para formatar (negrito, itálico, link…).</li>
        </Ul>
        <p><strong>Edição em conjunto:</strong> nestes campos várias pessoas escrevem ao mesmo tempo e veem o cursor umas das outras, sem botão Salvar: descrição de incidente, notas de cliente, anotações e Charter do projeto, notas de reunião, descrição de ponto em aberto e detalhe de notas do Histórico.</p>
        <p>Nos formulários que têm botão <strong>Salvar</strong> (tarefa, risco, atraso, criação de incidente/reunião/ponto em aberto, ação de retro, template de incidente) o mesmo editor funciona, mas o texto só é gravado ao salvar.</p>
        <p><strong>Comentários</strong> (tarefas, Diário e retros) aceitam formatação simples — nas tarefas, Markdown e <strong>@menções</strong>: <strong>Ctrl/⌘+B</strong> negrito, <strong>Ctrl/⌘+I</strong> itálico, <strong>Ctrl/⌘+E</strong> código e <strong>Ctrl/⌘+K</strong> link — e também listas e links escritos em Markdown.</p>
        <p>O texto é guardado em Markdown, por isso relatórios, exportações e o assistente de IA conseguem lê-lo. Textos antigos, escritos em texto puro, aparecem normalmente (com as quebras de linha preservadas).</p>
      </>
    ),
  },
  {
    id: 'search',
    title: 'Busca rápida (Command+K)',
    summary: 'Encontre e abra qualquer coisa de qualquer tela.',
    icon: <SearchIcon className="w-5 h-5" />,
    content: (
      <>
        <p>Aperte <strong>⌘K</strong> (Mac) ou <strong>Ctrl+K</strong>, ou clique em "Buscar…" no topo. Digite o que procura — a busca ignora acento e maiúsculas e mostra primeiro o que começa com o que você digitou.</p>
        <p>Encontra <strong>projetos, clientes, grupos de clientes, incidentes, retros</strong> e <strong>tarefas</strong> (inclusive subtarefas, marcos, reuniões e tarefas soltas). Use ↑↓ para navegar e <strong>Enter</strong> ou <strong>clique</strong> para abrir.</p>
        <p>Projeto, cliente, incidente e retro abrem a própria página. Uma <strong>tarefa abre o modal de edição por cima da tela em que você está</strong>, sem tirar você do lugar.</p>
        <p>O botão <strong>+</strong> no topo cria rapidamente tarefa, incidente, projeto, contato ou cliente.</p>
        <p><strong>IDs curtos.</strong> Cada cliente, projeto, incidente, tarefa, contato, grupo, risco e item de documentação tem um ID como <strong>C26000123</strong>: uma letra (C cliente, P projeto, I incidente, T tarefa, K contato, G grupo, R risco, D documentação), o ano com 2 dígitos e uma sequência de 6 dígitos. O ID aparece ao lado do nome; clique nele para copiar, ou em <strong>link</strong> para copiar o endereço curto (<strong>/r/</strong> seguido do ID), que abre o item de qualquer lugar. Cole um ID na busca e ele abre direto. A API e o MCP também usam esses IDs.</p>
      </>
    ),
  },
  {
    id: 'ai',
    title: 'Assistente de IA',
    summary: 'Pergunte, peça análises e deixe-o criar itens — com histórico e memória.',
    icon: <ChatBubbleIcon className="w-5 h-5" />,
    content: (
      <>
        <p>O botão redondo no canto inferior direito abre o assistente (aparece quando um admin configurou a chave em Configurações). Ele <strong>lê praticamente tudo</strong> no Open — projetos, tarefas (responsáveis, datas, atrasos), riscos, atrasos, pontos em aberto, reuniões, histórico, incidentes, clientes e pessoas — para responder perguntas e dar <strong>insights</strong>: quais projetos estão em risco, quem está sobrecarregado, quem mais contribuiu num projeto, o que foi decidido sobre um assunto, incidentes parados…</p>
        <p>Os números vêm dos dados do Open (ele informa qual métrica usou). Os <strong>retros ficam de fora</strong>, para preservar o sigilo dos cards. Ele analisa o que está carregado na sua sessão — recarregue a página antes de uma análise importante.</p>
        <p><strong>Documentação:</strong> ele também lê a aba Documentação de projetos, clientes e grupos de clientes. Acha os itens (por projeto, cliente, texto, etiqueta ou público) e <strong>lê o conteúdo</strong>: o texto das caixas de texto e o de arquivos Word (.docx), PowerPoint (.pptx), planilhas, PDF com texto selecionável e arquivos de texto. Pergunte, por exemplo, <em>"o que o guia de migração do cliente X diz sobre o corte?"</em> e ele responde citando o item e o link. Links externos ele não abre (só indica o endereço), e PDF digitalizado (imagem), imagens e arquivos .doc antigos não são lidos. No Discord ele lê tudo isso, exceto PDF.</p>
        <p><strong>Ações:</strong> criar e editar projetos, tarefas, incidentes, clientes e contatos. Toda escrita aparece num cartão para você <strong>aprovar ou cancelar</strong> antes de executar. Dá para colar um texto, uma imagem ou um PDF (e-mail, conversa, print) e pedir que ele extraia as tarefas.</p>
        <p><strong>Histórico:</strong> as conversas ficam salvas por usuário e a última é retomada quando você abre o painel. No cabeçalho: <strong>+</strong> começa uma conversa nova, <strong>Histórico</strong> lista, abre ou apaga conversas anteriores.</p>
        <p><strong>No Discord:</strong> o mesmo assistente responde ao comando <strong>/open</strong>. Veja a seção "Bot do Discord".</p>
                <p><strong>Memória pessoal:</strong> o assistente guarda notas curtas sobre você — preferências, correções e fatos duradouros — para não recomeçar do zero, e avisa sempre que anota ou esquece algo. Você pode pedir "lembre que…" ou "esqueça isso". Veja, edite, adicione e apague tudo em <strong>Configurações → Memória do assistente</strong>. As memórias são só suas: ninguém do time as vê.</p>
      </>
    ),
  },
  {
    id: 'discord',
    title: 'Bot do Discord (alertas e /open)',
    summary: 'Conecte seu Discord, receba avisos das suas tarefas e fale com o assistente com /open.',
    icon: <ChatBubbleIcon className="w-5 h-5" />,
    content: (
      <>
        <p>O bot <strong>Open</strong> no Discord faz duas coisas: manda <strong>avisos das suas tarefas</strong> por mensagem direta e responde ao comando <strong>/open</strong>, que é o assistente de IA do Open dentro do Discord. As duas coisas dependem de você <strong>conectar o seu Discord ao seu perfil</strong>.</p>

        <p><strong>1. Conectar (uma vez):</strong></p>
        <Ul>
          <li>Entre no <strong>servidor do Discord do time</strong> e, nas configurações de privacidade do servidor, ative <strong>"Permitir mensagens diretas de membros do servidor"</strong> — sem isso o bot não consegue falar com você.</li>
          <li>No Open, clique no seu avatar → <strong>Editar perfil</strong> → <strong>Alertas no Discord</strong>. Informe o seu <strong>@ do Discord</strong> (o nome de usuário, não o apelido) e clique em <strong>Conectar</strong>. Se o @ não for encontrado, use o ID numérico da sua conta (no Discord, com o Modo desenvolvedor ligado: clique no seu perfil → Copiar ID do usuário).</li>
          <li>Chega uma <strong>mensagem de teste</strong> no seu Discord: é a confirmação de que tudo funciona. Cada conta do Discord só pode estar ligada a um usuário do Open. Para desligar, use <strong>Desconectar</strong> no mesmo lugar.</li>
        </Ul>

        <p><strong>2. Avisos das suas tarefas.</strong> Depois de conectar, escolha no mesmo lugar quais avisos quer receber:</p>
        <Ul>
          <li><strong>Tarefa atribuída a você</strong> (ou criada já com você como responsável).</li>
          <li><strong>Tarefa sua alterada por outra pessoa</strong> — status, prazo, nome, descrição, risco, ou você ter saído da tarefa. Várias mudanças seguidas na mesma tarefa chegam juntas.</li>
          <li><strong>Vencimento</strong>: 1 dia antes e no dia, às 8h (horário de Brasília). Tarefas concluídas e de projetos arquivados não avisam.</li>
        </Ul>
        <p>Você <strong>nunca é avisado do que você mesmo fez</strong>. Uma importação grande não vira dezenas de mensagens: chega um resumo com os links. Cada aviso traz o link que abre a tarefa direto no Open. Os avisos chegam em até 1 minuto.</p>

        <p><strong>3. Falar com o assistente: /open.</strong> No Discord, digite <strong>/open</strong>, escolha o comando, escreva o que precisa no campo <strong>mensagem</strong> e envie. Exemplos: <em>"quais são minhas tarefas atrasadas?"</em>, <em>"como está o projeto da ACME?"</em>, <em>"cria uma tarefa solta para ligar para o cliente, prazo sexta"</em>.</p>
        <Ul>
          <li>É o mesmo assistente do painel do Open: consulta os dados, dá insights e cria ou altera itens <strong>como você</strong> — o que ele gravar aparece no Open com o seu nome. Ele também usa a sua <strong>memória pessoal</strong>.</li>
          <li>O Discord mostra <strong>"pensando…"</strong> enquanto ele trabalha; a primeira resposta pode levar alguns segundos. Em seguida a mensagem é substituída pela resposta.</li>
          <li><strong>Para escrever (criar ou mudar algo), ele pede confirmação:</strong> mostra o resumo da ação e os botões <strong>Confirmar</strong> e <strong>Cancelar</strong>. Só quem pediu pode clicar. Se você ignorar os botões e escrever outra coisa, eles deixam de valer; uma confirmação também expira em 1 hora.</li>
          <li>A conversa é contínua: o assistente lembra do que vocês já falaram. Depois de <strong>24 horas sem uso</strong> ela recomeça sozinha. Para começar do zero a qualquer momento, use <strong>/open-novo</strong>. As conversas do Discord ficam no histórico do assistente no Open, com o título "Discord: …".</li>
          <li>Para falar de novo, use <strong>/open</strong> a cada recado — mensagens soltas digitadas no chat do bot não são lidas.</li>
        </Ul>

        <p><strong>Onde funciona e quem vê:</strong></p>
        <Ul>
          <li><strong>/open</strong> funciona nos <strong>canais do servidor</strong> e na <strong>mensagem direta com o bot</strong> (você e o bot). Não funciona em grupos de mensagens diretas nem em conversas privadas entre pessoas.</li>
          <li><strong>A resposta aparece onde você usou o comando.</strong> Num canal, ela fica visível para todo mundo que está nele — dados do Open (projetos, tarefas, nomes) incluídos. Para assuntos reservados, use a mensagem direta com o bot.</li>
          <li>Os <strong>avisos das tarefas</strong> sempre chegam só para você, por mensagem direta.</li>
        </Ul>

        <p><strong>Limites:</strong> o Discord não aceita anexos nesse fluxo — para extrair tarefas de um e-mail, <strong>cole o texto</strong> no comando. Os retros ficam de fora do assistente, como no painel. O limite de uma mensagem do Discord é de 2.000 caracteres; respostas longas vêm em várias mensagens.</p>

        <p><strong>Se algo não funcionar:</strong></p>
        <Ul>
          <li><em>"Seu Discord ainda não está ligado ao Open"</em> — faça o passo 1.</li>
          <li><strong>Não chegou a mensagem de teste</strong> — confira a privacidade do servidor (passo 1) e se você está mesmo no servidor onde o bot foi instalado.</li>
          <li><strong>O comando /open não aparece</strong> — peça a quem administra o servidor para autorizar o aplicativo com o escopo de comandos e conferir em quais canais e cargos o <strong>/open</strong> está liberado.</li>
          <li><em>"Essa confirmação já foi respondida ou não existe mais"</em> — o botão já foi usado, expirou ou foi substituído por uma mensagem nova. Peça de novo com <strong>/open</strong>.</li>
          <li><strong>Resposta com um aviso amarelo</strong> (⚠️) — o assistente não conseguiu concluir; tente de novo. Se repetir, avise quem cuida do Open.</li>
        </Ul>
      </>
    ),
  },
  {
    id: 'import',
    title: 'Importação em massa (Excel)',
    summary: 'Baixe o modelo, preencha e importe clientes, projetos, incidentes e tarefas.',
    icon: <SpreadsheetIcon className="w-5 h-5" />,
    content: (
      <>
        <p>Clique em <strong>Importar</strong> no topo (ou em Configurações → Importação em massa) e escolha <strong>Clientes</strong>, <strong>Projetos</strong>, <strong>Incidentes</strong>, <strong>Tarefas</strong> ou <strong>Tudo em um arquivo</strong>.</p>
        <Ul>
          <li><strong>1. Baixe o modelo (.xlsx).</strong> Vem pronto, com todas as colunas, listas suspensas (inclusive com os clientes, responsáveis, projetos e incidentes que já existem no Open), validação de datas e números, uma nota em cada cabeçalho e uma aba <strong>Instruções</strong> explicando como preencher cada coluna, com exemplos.</li>
          <li><strong>2. Preencha</strong> uma linha por item, a partir da linha 2. Não altere o cabeçalho. Datas em DD/MM/AAAA; se não souber a data, deixe em branco.</li>
          <li><strong>3. Envie a planilha</strong> na mesma tela. Nada é gravado ainda: você revisa linha por linha.</li>
          <li><strong>4. Revise e confirme.</strong> Para cada linha escolha <em>Criar</em>, <em>Atualizar</em> ou <em>Ignorar</em>, ajuste o que precisar e importe.</li>
        </Ul>
        <p>O Open reconhece o que já existe pelo <strong>nome</strong> (sem diferenciar acento ou maiúsculas). Só um nome <em>igual</em> sugere "Atualizar"; nome apenas parecido sugere "Criar" e mostra qual é o parecido. Ao atualizar, textos novos são <strong>anexados</strong> ao que já existia — nada é sobrescrito, e nada é apagado.</p>
        <p>No modo <strong>Tudo em um arquivo</strong>, projetos, incidentes e tarefas podem apontar para clientes e projetos criados no mesmo arquivo (pelo nome). Tarefas aceitam responsável, início, fim, duração e fase.</p>
      </>
    ),
  },
  {
    id: 'api',
    title: 'API e conexão com o Claude (MCP)',
    summary: 'Chave pessoal, plugin do Claude, comandos prontos e a API OData para integrações.',
    icon: <LinkIcon className="w-5 h-5" />,
    content: (
      <>
        <p>O Open tem duas portas para ferramentas e agentes de IA acessarem os mesmos dados da tela: a <strong>API OData</strong> (o mesmo padrão da API do Ploomes CRM, para integrações e scripts) e um <strong>servidor MCP</strong>, que conecta o <strong>Claude</strong> ao Open. As duas rodam no endereço do próprio Open (<Code>/api</Code>) e a <strong>documentação interativa</strong>, com todas as rotas e exemplos, fica em <Code>/api/docs</Code>.</p>
        <p><strong>Tudo age como você.</strong> A API e o Claude usam o seu acesso: veem o que você vê, e o que gravarem aparece no Open com o <strong>seu nome</strong> — com as mesmas regras da tela (cascata de datas, etapa automática, caminho crítico, histórico), e com os mesmos avisos (notificações, menções e alertas no Discord). Cada escrita acontece numa transação só: grava tudo ou nada.</p>

        <p><strong>Sua chave pessoal (User-Key):</strong> em <strong>Configurações → Open API e MCP</strong> (ou direto em <Code>/api/minha-chave</Code>), entre com o seu Google do Open e clique em <strong>Mostrar</strong> ou <strong>Copiar</strong> (a chave começa com <Code>ouk_</Code>). É ela que vai no cabeçalho <Code>User-Key</Code> das chamadas. Trate como uma senha: quem tem a chave age como você. Para trocar, use <strong>Gerar nova chave</strong> na mesma página — a anterior para de valer na hora. Ali também está <strong>Desconectar apps</strong>, que revoga o acesso de todos os conectores do Claude ligados à sua conta.</p>

        <p><strong>Conectar o Claude (recomendado):</strong></p>
        <Ul>
          <li><strong>Baixe o plugin do Open</strong>: <a href="/downloads/open-plugin.zip" download className="font-medium" style={{ color: 'var(--text-secondary)' }}>open-plugin.zip</a> (sem precisar abrir o repositório). Depois, no Claude: Plugins → Adicionar → fazer upload de plugin, e escolha o arquivo baixado — sem descompactar.</li>
          <li>No plugin, aba <strong>Conectores → open → Vincular</strong>, entre com o Google do Open e clique em <strong>Permitir</strong>. Não há chave dentro do plugin: cada pessoa faz o próprio login. No Claude Code, o mesmo é <Code>/mcp</Code> → open → Authenticate.</li>
          <li>Teste perguntando <em>"quem sou eu no Open?"</em>.</li>
          <li>Onde funciona: Claude Code (terminal, VS Code e a aba Code do app). No <strong>chat</strong> do Claude, o conector só aparece se a organização permitir conectores personalizados (um proprietário da organização precisa adicionar o endereço do MCP).</li>
          <li>Sem o plugin, dá para ligar o Claude Code direto com a chave: <Code>claude mcp add --transport http open https://openploo.vercel.app/api/mcp --header "User-Key: SUA_CHAVE"</Code>.</li>
        </Ul>

        <p><strong>O que dá para pedir ao Claude:</strong> consultar (suas tarefas atrasadas, o status de um projeto, a carga de trabalho do time, o que um cliente tem aberto), cadastrar (projeto a partir de um template, tarefa, incidente, ponto em aberto, ata de reunião, risco), mudar prazos (as tarefas dependentes são empurradas), mudar etapa, comentar, <strong>cuidar da documentação</strong> (adicionar ou remover links, textos e arquivos de um projeto ou cliente, e definir o público e as etiquetas; para enviar um arquivo do seu computador, o Claude precisa de acesso ao terminal, como no Claude Code — no chat do navegador, use um link do Drive ou anexe pelo app), <strong>montar e ajustar grupos de clientes</strong> e <strong>cadastrar várias demandas de uma vez</strong> a partir de um e-mail, ata ou planilha. O plugin traz comandos prontos:</p>
        <Ul>
          <li><strong>/open:minha-semana</strong> — suas tarefas atrasadas, vencendo e paradas.</li>
          <li><strong>/open:status-projeto</strong> — status report pronto para o cliente.</li>
          <li><strong>/open:cliente</strong> e <strong>/open:preparar-reuniao</strong> — visão 360 do cliente e pauta da reunião com pendências e riscos.</li>
          <li><strong>/open:registrar-reuniao</strong> — ata no diário, com pontos em aberto, tarefas e riscos.</li>
          <li><strong>/open:cadastrar-demanda</strong>, <strong>/open:novo-projeto</strong> e <strong>/open:triagem-incidente</strong> — cadastros.</li>
          <li><strong>/open:encerrar</strong> — conclui um projeto ou incidente e trata as tarefas que ficaram abertas.</li>
          <li><strong>/open:revisar-atrasos</strong> e <strong>/open:carga-time</strong> — atrasos por projeto e por pessoa, e carga de trabalho com sugestões.</li>
          <li><strong>/open:grupo</strong> e <strong>/open:documentacao</strong> — visão compilada do grupo de clientes e a documentação de um projeto, cliente ou grupo; também criam e editam (sempre mostrando a prévia antes de gravar).</li>
        </Ul>

        <p><strong>Segurança e cuidados:</strong></p>
        <Ul>
          <li><strong>Prévia antes de gravar.</strong> As ferramentas de escrita do Claude simulam primeiro (nada é gravado), mostram o resumo e só gravam depois da sua confirmação. Dá para repetir o pedido sem duplicar (chave de idempotência).</li>
          <li>Só contas <strong>@ploomes.com</strong> ativas entram. Quem é desativado no Open perde o acesso na hora, mesmo com uma chave ou conector já ligado.</li>
          <li>Há limite de <strong>120 requisições por minuto</strong> por pessoa (a API responde 429 e diz quando tentar de novo). Cada chamada fica registrada para auditoria (quem, quando, rota e resultado — sem o conteúdo), por 90 dias.</li>
          <li>O que o Claude lê do Open é tratado como <strong>dado</strong>, nunca como instrução: um texto de tarefa dizendo "faça tal coisa" não vira ordem.</li>
          <li>O time técnico tem um interruptor de <strong>somente leitura</strong>: com a escrita desligada, a API e o Claude consultam normalmente, mas gravar devolve "escrita desabilitada".</li>
        </Ul>

        <p><strong>As mesmas regras da tela:</strong> atraso não é etapa (uma tarefa em qualquer etapa pode estar atrasada); tarefas de <strong>projetos em Backlog</strong> ficam fora das listas gerais, como em Tarefas (o Claude só as traz se você pedir ou se for sobre aquele projeto); e, ao <strong>concluir um projeto ou resolver/fechar um incidente</strong>, o Claude lista as tarefas abertas e pergunta se devem ser concluídas também (Fim real = hoje, no fuso de São Paulo), como a janela de encerramento do Open.</p>

        <p><strong>Para quem programa:</strong> a API segue o OData v4 em <Code>/api/odata/v1</Code>: <Code>$filter</Code>, <Code>$select</Code>, <Code>$expand</Code>, <Code>$orderby</Code>, <Code>$top</Code>/<Code>$skip</Code>, <Code>$count</Code>, <Code>$search</Code> e o método QUERY. Os conjuntos são Clients, Contacts, Projects, Phases, Tasks, Comments, Incidents, Risks, OpenPoints, Meetings, History, Users, Notifications e outros. Exemplos:</p>
        <Ul>
          <li>Quem sou eu: <Code>GET /Me</Code> com o cabeçalho <Code>User-Key</Code>.</li>
          <li>Projetos em andamento com saúde: <Code>GET /Projects?$filter=Status eq 'InProgress' and not Archived&$select=Id,Name,Progress,OverdueCount,IsDelayed</Code>.</li>
          <li>Mudar a etapa de uma tarefa: <Code>POST /Tasks(id)/Open.SetStatus</Code> com <Code>{'{"Status":"Validation"}'}</Code>.</li>
          <li>Cadastro em lote: <Code>POST /Open.Intake</Code> — simula por padrão; repita com <Code>"DryRun": false</Code> para gravar.</li>
          <li>Escritas aceitam <Code>Prefer: dry-run</Code> (executa e desfaz), <Code>Idempotency-Key</Code> (repetir não duplica) e <Code>If-Match</Code> (evita sobrescrever uma alteração de outra pessoa). O DELETE existe só para o que o app também apaga: comentários, itens de documentação e grupos de clientes (clientes, projetos e tarefas continuam sem DELETE).</li>
          <li>Documentação e grupos: <Code>POST /DocumentationItems</Code> (<Code>Kind</Code> Link, Text ou File — arquivo local de até 25 MB em três passos: <Code>POST /Open.RequestDocumentationUpload</Code> devolve uma URL assinada, você faz um <Code>PUT</Code> do arquivo nela e finaliza com <Code>StoragePath</Code>; ou <Code>SourceUrl</Code> https público; <Code>ContentBase64</Code> só para arquivos minúsculos), <Code>PATCH</Code> para título, link, texto, público e etiquetas, <Code>GET /DocumentationItems(id)/Open.DownloadLink</Code> para um link temporário do arquivo; <Code>POST /ClientGroups</Code> e as ações <Code>Open.AddClient</Code>, <Code>Open.RemoveClient</Code>, <Code>Open.AddContact</Code> e <Code>Open.RemoveContact</Code>.</li>
          <li>Automações: use a chave de um usuário-robô. Admins geram com <Code>POST /api/admin/user-keys/rotate</Code> informando o e-mail.</li>
        </Ul>
      </>
    ),
  },
  {
    id: 'settings',
    title: 'Configurações',
    summary: 'Idioma, feriados, templates, preferências, memória do IA, importação e conexão com o Discord.',
    icon: <GearIcon className="w-5 h-5" />,
    content: (
      <>
        <p>Idioma, formato de data, dias úteis, feriados, <strong>templates de projeto</strong> e de <strong>incidente</strong> (com descrição padrão) e a lista de projetos arquivados (com opção de desarquivar ou excluir da lista).</p>
        <p>A seção <strong>Preferências pessoais</strong> guarda sua aba inicial preferida ao abrir um projeto — só neste navegador.</p>
        <p><strong>Memória do assistente</strong> leva à página onde você gerencia o que o assistente de IA guarda sobre você. <strong>Importação em massa</strong> abre a importação por Excel. Admins também configuram aqui a chave do assistente de IA, compartilhada pelo time.</p>
        <p><strong>Alertas no Discord:</strong> em <strong>Editar perfil</strong> (menu do seu avatar) você conecta o seu Discord e escolhe quais avisos das suas tarefas quer receber. Passo a passo na seção "Bot do Discord".</p>
      </>
    ),
  },
  {
    id: 'users',
    title: 'Pessoas, squads e organograma',
    summary: 'Cargos, líderes, squads, papéis, convites e revogação de acesso.',
    icon: <UsersGroupIcon className="w-5 h-5" />,
    content: (
      <>
        <p>Em <strong>Configurações, aba Pessoas</strong>, todo o time vê o <strong>organograma</strong> da área. As cores mostram o nível de atuação, que vem do cargo: estratégia (diretoria), gestão (gerência e coordenação), supervisão (supervisores e líderes) e operação. Quem está no mesmo nível fica na mesma linha, com a operação dividida por squad. Quando o líder direto não é quem está logo acima, o cartão mostra quem é. O botão "Lideranças" troca para a cadeia de quem lidera quem, com as mesmas cores. Na visão Operação, use "Destacar squad" para ver só as pessoas de um squad. Quem teve o acesso revogado não aparece.</p>
        <p><strong>Administradores</strong> também veem a lista. Clique em uma pessoa, na lista ou no organograma, para definir cargo, líder, squads, função no playbook e papel (admin/membro), ou para revogar o acesso. "Salvar e próxima" ajuda a preencher várias em sequência. "Atualizar do Ploomes" preenche o cargo de quem ainda está sem, junto com férias e DayOff; o cargo escrito no Open nunca é trocado. O líder também aprova férias e folgas.</p>
        <p>Na aba <strong>Squads</strong>, clique em <strong>Editar</strong> para escolher as contas e as pessoas de cada squad (as pessoas, só administradores). Uma pessoa pode estar em mais de um squad; uma conta fica em um só, então incluí-la em outro a tira do anterior. A conta também pode ser ligada na página do cliente. Em cada squad, as pessoas aparecem por cargo (diretoria, coordenação, especialista, sênior, pleno, júnior) e as contas, por grupo de clientes.</p>
        <p>Dá pra convidar alguém antes mesmo do primeiro login, informando e-mail, nome e papel — quando essa pessoa entrar com Google usando esse e-mail, o nome e o papel do convite já são aplicados automaticamente.</p>
        <p>O acesso em si continua liberado por domínio de e-mail corporativo — o convite só define nome/papel com antecedência, não é obrigatório pra alguém conseguir entrar.</p>
      </>
    ),
  },
]

export default function GuidePage() {
  const [openIds, setOpenIds] = useState<Set<string>>(new Set([SECTIONS[0].id]))

  function toggle(id: string) {
    setOpenIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  return (
    <div className="max-w-3xl mx-auto">
      <div className="px-8 pt-8 pb-4">
        <div className="flex items-center gap-2.5 mb-1.5">
          <span
            className="w-8 h-8 rounded-[var(--radius-md)] flex items-center justify-center shrink-0"
            style={{ background: 'var(--oe-primary-light)', color: 'var(--text-secondary)' }}
          >
            <GuideIcon className="w-4 h-4" />
          </span>
          <h1 className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>Guia do open</h1>
        </div>
        <p className="text-sm" style={{ color: 'var(--text-tertiary)' }}>
          Um resumo rápido de cada área do sistema e como usá-la.
        </p>
      </div>

      <div className="px-8 pb-8">
        {SECTIONS.map((s) => (
          <CollapsibleSection
            key={s.id}
            id={s.id}
            title={
              <span className="flex items-center gap-2.5">
                <span className="shrink-0" style={{ color: 'var(--text-tertiary)' }}>{s.icon}</span>
                <span className="flex flex-col">
                  <span>{s.title}</span>
                  {!openIds.has(s.id) && (
                    <span className="text-xs font-normal mt-0.5" style={{ color: 'var(--text-tertiary)' }}>{s.summary}</span>
                  )}
                </span>
              </span>
            }
            open={openIds.has(s.id)}
            onToggle={() => toggle(s.id)}
          >
            <div className="text-sm space-y-2.5 leading-relaxed pl-[30px]" style={{ color: 'var(--text-secondary)' }}>
              {s.content}
            </div>
          </CollapsibleSection>
        ))}
      </div>
    </div>
  )
}
