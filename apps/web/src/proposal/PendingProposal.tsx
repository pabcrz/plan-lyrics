import { useState } from 'react'
import { Button, Notice, showToast } from '../ui'
import { useProposalActions, useProposalLinks } from './proposal-links-api'

/** Dice en el servicio que quien dirige envió su lista, aunque no haya llegado ninguna notificación. */
export function PendingProposal({ serviceId }: { serviceId: string }) {
  const waiting = useProposalLinks(serviceId).data?.filter((link) => link.unseen).map((link) => link.sentAt ?? '').sort().at(-1)
  const { seen } = useProposalActions(serviceId)
  const [busy, setBusy] = useState(false)
  if (!waiting) return null
  async function done() {
    setBusy(true)
    try { await seen(waiting!) } catch { showToast('No se pudo guardar. Inténtalo de nuevo.') } finally { setBusy(false) }
  }
  return (
    <div className="w-full">
      <Notice icon="link" title="Llegó la lista de quien dirige">
        Ya está en el borrador. Revísala, completa los cantos «por registrar» y publica el servicio cuando esté lista.
        <div className="mt-2"><Button variant="secondary" loading={busy} onClick={() => void done()}>Entendido</Button></div>
      </Notice>
    </div>
  )
}
