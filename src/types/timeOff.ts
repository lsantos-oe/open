/** Férias, folgas e créditos. Valores e saldos sempre em dias (um período = 0,5 dia). */
export type TimeOffKind = 'extra' | 'day_off' | 'credit_vacation' | 'clt_vacation' | 'adjustment'
export type TimeOffPeriod = 'morning' | 'afternoon' | 'night'
export type TimeOffStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'
export type TimeOffDayKind = 'holiday' | 'sunday' | 'saturday' | 'weekday'

export interface TimeOffBreakdownDay {
  date: string
  day: TimeOffDayKind
  periods: TimeOffPeriod[]
  mult: number
  value: number
}

export interface TimeOffRequest {
  id: string
  userId: string
  kind: TimeOffKind
  startDate: string
  endDate: string
  periods: TimeOffPeriod[]
  amount: number
  breakdown: TimeOffBreakdownDay[]
  clientId?: string
  projectId?: string
  description?: string
  status: TimeOffStatus
  /** Pedido que este altera. undefined = a edição ainda não existe no banco (migração 20261226). */
  replaces?: string | null
  /** 'ploomes': veio da leitura do Ploomes; só muda por lá. */
  source: 'open' | 'ploomes'
  createdBy?: string
  createdAt: string
  decidedBy?: string
  decidedAt?: string
  decisionNote?: string
  cancelledBy?: string
  cancelledAt?: string
  cancelNote?: string
}

export interface TimeOffLedgerRow {
  id: number
  userId: string
  requestId: string
  amount: number
  effectiveDate: string
  isReversal: boolean
  createdBy?: string
  createdAt: string
}

export interface TimeOffBalance {
  /** Já pode ser usado. */
  available: number
  /** Aprovado, mas só entra quando a data chegar. */
  planned: number
  /** Soma dos pedidos em análise. */
  pending: number
}

export interface TimeOffRules {
  holidayMult: number
  sundayMult: number
  saturdayMult: number
  weekdayMult: number
  birthdayDays: number
  negativeLimit: number
}

export type TaskDecisionKind = 'postpone' | 'reassign' | 'keep'

export interface TimeOffTaskDecision {
  requestId: string
  entryId: string
  entryName: string
  decision: TaskDecisionKind
  detail?: string
  decidedBy?: string
  decidedAt: string
}

export interface TimeOffPreview {
  amount: number
  breakdown: TimeOffBreakdownDay[]
  balance: number
  after: number
  negativeLimit: number
}

export interface TimeOffInput {
  userId: string
  kind: TimeOffKind
  startDate: string
  endDate: string
  periods: TimeOffPeriod[]
  /** Só em ajuste. */
  amount?: number
  clientId?: string
  projectId?: string
  description?: string
}

/** O que o time todo vê: quem está ausente e quando. */
export interface TimeOffAbsence {
  userId: string
  startDate: string
  endDate: string
  periods: TimeOffPeriod[]
}

/** Saldo de férias CLT, como está no perfil da pessoa no Ploomes. */
export interface TimeOffClt {
  balance: number
  /** Fim do ciclo atual. */
  expiresOn?: string
  /** Dias vendidos no ciclo atual e nos anteriores. Sem valor: ainda não lido. */
  soldDays?: number
  soldBefore?: number
  /** Tem um período de 14 dias ou mais no ciclo atual. As datas podem faltar; no futuro, está só marcado. */
  period14?: boolean
  period14Start?: string
  period14End?: string
  syncedAt: string
}

/** Resultado de "Atualizar do Ploomes". */
export interface PloomesSyncResult {
  balances: number
  created: number
  updated: number
  removed: number
  /** Já havia folga ou férias lançada no Open nas mesmas datas. */
  skipped: { user_id: string; start_date: string; end_date: string }[]
  /** Pessoas do Open sem usuário ativo no Ploomes com o mesmo e-mail. */
  notFound: string[]
  noBalance: string[]
  /** Cargos. Ausentes enquanto a função do servidor não for atualizada. O que já tem cargo no Open nunca é trocado. */
  titlesFilled?: { name: string; title: string }[]
  titlesKept?: { name: string; open: string; ploomes: string }[]
  noTitle?: string[]
  /** Cards sem datas ou tipo válidos. */
  invalid: number
}
