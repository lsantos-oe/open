import { useAppStore } from '@/store/useAppStore'
import { AiTool } from '@/types/ai'
import { findByName, resolveOwnerByName, teamDirectoryAsTeamMembers } from './helpers'

export const findIncidentTool: AiTool = {
  name: 'find_incident',
  description: 'Busca incidentes (Sustentação) pelo título. Retorna um único match ou uma lista de matches se houver ambiguidade — nesse caso, pergunte ao usuário qual ele quer antes de prosseguir.',
  input_schema: {
    type: 'object',
    properties: { title: { type: 'string', description: 'Título (ou parte do título) do incidente' } },
    required: ['title'],
  },
  isWrite: false,
  async execute(input) {
    const { incidents } = useAppStore.getState()
    const matches = findByName(incidents, String(input.title), (i) => i.title)
      .map((i) => ({ id: i.id, title: i.title, status: i.status, priority: i.priority }))
    if (matches.length === 1) return { match: matches[0] }
    if (matches.length === 0) return { matches: [] }
    return { matches }
  },
}

export const createIncidentTool: AiTool = {
  name: 'create_incident',
  description: 'Cria um novo incidente (Sustentação), opcionalmente vinculado a um ou mais clientes. Sempre requer confirmação do usuário antes de executar.',
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      description: { type: 'string' },
      priority: { type: 'string', enum: ['low', 'medium', 'high'] },
      impact: { type: 'string', enum: ['low', 'medium', 'high'] },
      clientIds: { type: 'array', items: { type: 'string' }, description: 'Ids dos clientes vinculados (obtidos via find_client)' },
      clientNames: { type: 'array', items: { type: 'string' }, description: 'Nomes dos clientes vinculados, só pro resumo de confirmação' },
      createMirrorTask: { type: 'boolean', description: 'Criar junto a tarefa-espelho da resolução do incidente (mesmo prazo e responsável; sem responsável definido, quem está pedindo). PERGUNTE ao usuário antes de chamar esta tool, a não ser que ele já tenha dito que quer ou que não quer; true cria, false não cria.' },
    },
    required: ['title', 'priority', 'impact', 'createMirrorTask'],
  },
  isWrite: true,
  describe(input) {
    const clientsText = Array.isArray(input.clientNames) && input.clientNames.length
      ? ` vinculado a ${(input.clientNames as string[]).join(', ')}` : ''
    const mirrorText = input.createMirrorTask === true ? ' Também será criada a tarefa-espelho da resolução, dentro do incidente.' : ' Sem tarefa-espelho.'
    return `Estou prestes a criar um novo incidente${clientsText}. O resultado final ficará assim: "${input.title}" (prioridade ${input.priority}, impacto ${input.impact}).${mirrorText} É basicamente isso?`
  },
  async execute(input) {
    const store = useAppStore.getState()
    const id = store.createIncident({
      title: String(input.title),
      description: input.description ? String(input.description) : undefined,
      priority: input.priority as 'low' | 'medium' | 'high',
      impact: input.impact as 'low' | 'medium' | 'high',
      clientIds: Array.isArray(input.clientIds) ? (input.clientIds as string[]) : undefined,
      mirrorTask: input.createMirrorTask === true,
    })
    return { createdIncidentId: id, mirrorTaskCreated: input.createMirrorTask === true }
  },
}

export const updateIncidentTool: AiTool = {
  name: 'update_incident',
  description: 'Edita um incidente já existente (título, responsável, prioridade, impacto, prazo, descrição). Sempre requer confirmação do usuário antes de executar.',
  input_schema: {
    type: 'object',
    properties: {
      incidentId: { type: 'string', description: 'Id do incidente (obtido via find_incident)' },
      incidentTitle: { type: 'string', description: 'Título atual do incidente, só pro resumo de confirmação' },
      title: { type: 'string', description: 'Novo título (opcional)' },
      ownerName: { type: 'string', description: 'Novo responsável do incidente (opcional) — precisa ser um usuário cadastrado no sistema' },
      priority: { type: 'string', enum: ['low', 'medium', 'high'] },
      impact: { type: 'string', enum: ['low', 'medium', 'high'] },
      deadline: { type: 'string', description: 'Novo prazo (YYYY-MM-DD, opcional) — passe string vazia pra remover' },
      description: { type: 'string', description: 'Nova descrição (opcional)' },
    },
    required: ['incidentId', 'incidentTitle'],
  },
  isWrite: true,
  describe(input) {
    const changes: string[] = []
    if (input.title) changes.push(`título → "${input.title}"`)
    if (input.ownerName) changes.push(`responsável → ${input.ownerName}`)
    if (input.priority) changes.push(`prioridade → ${input.priority}`)
    if (input.impact) changes.push(`impacto → ${input.impact}`)
    if (input.deadline !== undefined) changes.push(`prazo → ${input.deadline || '(removido)'}`)
    if (input.description !== undefined) changes.push('descrição atualizada')
    return `Estou prestes a editar o incidente "${input.incidentTitle}". O resultado final ficará assim: ${changes.join(', ') || '(nenhuma alteração informada)'}. É basicamente isso?`
  },
  async execute(input) {
    const store = useAppStore.getState()
    const id = String(input.incidentId)
    if (input.title) store.renameIncident(id, String(input.title))

    const patch: Record<string, unknown> = {}
    if (input.priority) patch.priority = input.priority
    if (input.impact) patch.impact = input.impact
    if (input.deadline !== undefined) patch.deadline = String(input.deadline) || undefined
    if (input.description !== undefined) patch.description = String(input.description) || undefined
    if (input.ownerName) {
      const teamMembers = teamDirectoryAsTeamMembers(store.teamDirectory)
      patch.owner = resolveOwnerByName(String(input.ownerName), teamMembers)
    }
    if (Object.keys(patch).length > 0) store.updateIncident(id, patch as never)
    return { success: true, incidentId: id }
  },
}
