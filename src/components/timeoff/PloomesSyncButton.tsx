import { ReactNode, useState } from 'react'
import { useTimeOffStore } from '@/stores/useTimeOffStore'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import type { PloomesSyncResult } from '@/types/timeOff'
import { useTimeOffContext } from './useTimeOffContext'

const Block = ({ title, children }: { title: string; children: ReactNode }) => (
  <div><p className="font-medium" style={{ color: 'var(--text-primary)' }}>{title}</p><div style={{ color: 'var(--text-secondary)' }}>{children}</div></div>
)

/** Só para administradores: lê saldo CLT, férias, DayOff e cargo no Ploomes e mostra o que mudou. */
export function PloomesSyncButton() {
  const { day, nameOf } = useTimeOffContext()
  const sync = useTimeOffStore((s) => s.syncFromPloomes)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<PloomesSyncResult | null>(null)

  async function run() {
    setBusy(true)
    setResult(await sync())
    setBusy(false)
  }

  return <>
    <Button size="sm" variant="secondary" disabled={busy} onClick={run} title="Lê saldo CLT, férias, DayOff e cargos. Nada é gravado no Ploomes.">{busy ? 'Lendo o Ploomes...' : 'Atualizar do Ploomes'}</Button>
    {result && (
      <Modal open title="Atualizado do Ploomes" onClose={() => setResult(null)} footer={<Button variant="secondary" onClick={() => setResult(null)}>Fechar</Button>}>
        <div className="space-y-3 text-[13px]">
          <Block title={`Saldo CLT de ${result.balances} ${result.balances === 1 ? 'pessoa' : 'pessoas'}`}>
            Férias e DayOff: {result.created} {result.created === 1 ? 'novo' : 'novos'}, {result.updated} {result.updated === 1 ? 'alterado' : 'alterados'}, {result.removed} {result.removed === 1 ? 'cancelado' : 'cancelados'}.
          </Block>
          {result.skipped.length > 0 && <Block title="Já lançado no Open nessas datas (mantido como estava)">
            <ul>{result.skipped.map((s, i) => <li key={i}>{nameOf(s.user_id)}: {s.start_date === s.end_date ? day(s.start_date) : `${day(s.start_date)} a ${day(s.end_date)}`}</li>)}</ul>
          </Block>}
          {!!result.titlesFilled?.length && <Block title={`Cargos preenchidos (${result.titlesFilled.length})`}>
            <ul>{result.titlesFilled.map((t) => <li key={t.name}>{t.name}: {t.title}</li>)}</ul>
          </Block>}
          {!!result.titlesKept?.length && <Block title="Cargo diferente no Ploomes (mantido o do Open)">
            <ul>{result.titlesKept.map((t) => <li key={t.name}>{t.name}: {t.open} no Open, {t.ploomes} no Ploomes</li>)}</ul>
          </Block>}
          {!!result.noTitle?.length && <Block title="Sem cargo no Open e no Ploomes">{result.noTitle.join(', ')}</Block>}
          {result.noBalance.length > 0 && <Block title="Sem saldo CLT no Ploomes">{result.noBalance.join(', ')}</Block>}
          {result.notFound.length > 0 && <Block title="E-mail não encontrado entre os usuários ativos do Ploomes">{result.notFound.join(', ')}</Block>}
          {result.invalid > 0 && <Block title="Ignorados">{result.invalid} {result.invalid === 1 ? 'card sem datas ou tipo válidos' : 'cards sem datas ou tipo válidos'} no Ploomes.</Block>}
        </div>
      </Modal>
    )}
  </>
}
