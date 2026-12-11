import { Button, Notice } from '../ui'
import { useProposalLinks } from './proposal-links-api'

/** Dice en el servicio que el director ya envió sus cantos, aunque no haya llegado ninguna notificación. */
export function PendingProposal({ serviceId, onReview }: { serviceId: string; onReview: () => void }) {
  const waiting = useProposalLinks(serviceId).data?.some((link) => link.proposal?.state === 'SENT')
  if (!waiting) return null
  return (
    <div className="w-full">
      <Notice icon="link" title="Llegó una propuesta de cantos">
        El director ya envió sus cantos. No entran al setlist hasta que los aceptes.
        <div className="mt-2"><Button variant="secondary" onClick={onReview}>Revisar propuesta</Button></div>
      </Notice>
    </div>
  )
}
