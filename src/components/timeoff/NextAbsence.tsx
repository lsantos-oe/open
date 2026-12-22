import { differenceInCalendarDays, format, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { useAppStore } from '@/store/useAppStore'
import { useTimeOffStore } from '@/stores/useTimeOffStore'
import { Badge } from '@/components/ui/Badge'
import type { TimeOffRequest } from '@/types/timeOff'
import { localTodayISO } from '@/utils/closeOut'
import { absenceSource, periodsText, requestWhen, returnDate } from '@/utils/timeOff'
import { useTimeOffContext } from './useTimeOffContext'

const short = (iso: string, year: boolean) => format(parseISO(iso), year ? "d MMM yyyy" : 'd MMM', { locale: ptBR })

/** Próxima ausência de uma pessoa: quando é, quanto falta (ou quando volta) e de qual saldo saem os dias. */
export function NextAbsence({ list, onOpen }: { list: TimeOffRequest[]; onOpen: (id: string) => void }) {
  const { day } = useTimeOffContext()
  const absences = useTimeOffStore((s) => s.absences)
  const { holidays, workdays } = useAppStore((s) => s.settings)
  const r = list[0]
  if (!r) return <span style={{ color: 'var(--text-tertiary)' }}>Nada marcado</span>

  const today = localTodayISO()
  const wait = differenceInCalendarDays(parseISO(r.startDate), parseISO(today))
  const away = r.status === 'approved' && wait <= 0
  // o ano só aparece quando a data está longe o bastante para confundir
  const far = wait > 300
  const half = r.kind === 'day_off' && r.periods.length === 1 ? `, ${periodsText(r.periods)}` : ''
  const range = `${short(r.startDate, far)}${r.endDate === r.startDate ? '' : ` a ${short(r.endDate, far)}`}${half}`
  const when = away ? `volta ${short(returnDate(r.endDate, r.userId, absences, holidays, workdays), far)}` : wait <= 0 ? 'hoje' : wait === 1 ? 'amanhã' : `em ${wait} dias`
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(r.id) }} title={`${requestWhen(r, day)}. Clique para ver o pedido.`} className="block text-left rounded group" data-testid="next-absence">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="font-medium whitespace-nowrap group-hover:underline" style={{ color: 'var(--text-primary)' }}>{range}</span>
        {away ? <Badge size="sm" variant="yellow">Ausente, {when}</Badge> : r.status === 'pending' ? <Badge size="sm">Em análise</Badge>
          : <span className="text-[12px] whitespace-nowrap" style={{ color: 'var(--text-tertiary)' }}>{when}</span>}
      </span>
      <span className="block text-[12px]" style={{ color: 'var(--text-tertiary)' }}>{absenceSource(r)}{list.length > 1 && ` · mais ${list.length - 1} depois`}</span>
    </button>
  )
}
