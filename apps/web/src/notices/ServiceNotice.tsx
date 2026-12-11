import { useState } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Notice } from '../ui'
import { useApiFetch } from '../calendar/api'
import { useAssignments } from '../calendar/participations-api'
import { updateFailure } from '../setlist/EditServiceSheet'
import { useSetlist } from '../setlist/setlist-api'

type Pending = 'publish' | 'first' | 'changes' | null
type Result = { sent: number; missed: Array<{ name: string; text: string }> }

const label = { publish: 'Publicar y avisar', first: 'Avisar al equipo', changes: 'Avisar cambios' } as const

/** Publica el servicio o cuenta sus cambios al equipo, y dice a quién hay que avisar por otro lado. Nada se envía solo. */
export function ServiceNotice({ serviceId, churchId, draft }: { serviceId: string; churchId: string; draft: boolean }) {
  const api = useApiFetch()
  const client = useQueryClient()
  const path = `/api/services/${encodeURIComponent(serviceId)}/notice`
  // Cualquier cambio en la lista o en el equipo vuelve a preguntar si hay algo que avisar.
  const setlistAt = useSetlist(serviceId).dataUpdatedAt
  const teamAt = useAssignments(serviceId).dataUpdatedAt
  const query = useQuery({ queryKey: ['notice', serviceId, setlistAt, teamAt], queryFn: () => api<{ pending: Pending }>(path), placeholderData: keepPreviousData, retry: false })
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  const pending = draft ? 'publish' : query.data?.pending === 'publish' ? null : query.data?.pending ?? null

  const send = async () => {
    setSending(true)
    setFailure('')
    try {
      setResult(await api<Result>(path, { method: 'POST' }))
    } catch (caught) {
      setFailure(updateFailure(caught))
    }
    await Promise.all(['notice', 'services', 'setlist', 'agenda'].map((key) => client.invalidateQueries({ queryKey: [key] })))
    setSending(false)
  }
  const whatsapp = (name: string, text: string) => `https://wa.me/?text=${encodeURIComponent(`${name}, ${text}. ${window.location.origin}/servicios/${serviceId}?iglesia=${churchId}`)}`

  if (!pending && !result && !failure) return null
  return (
    <div className="grid w-full gap-1.5">
      {pending && <Button block loading={sending} onClick={() => void send()}>{label[pending]}</Button>}
      {pending === 'publish' && <p className="m-0 text-[0.8125rem] text-text-3">Mientras sea borrador, solo lo ve quien edita servicios.</p>}
      {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}
      {result && result.sent > 0 && <p role="status" className="m-0 text-[0.8125rem] font-medium text-pub-fg">{result.sent === 1 ? 'Avisamos a 1 persona' : `Avisamos a ${result.sent} personas`}</p>}
      {result && result.missed.length > 0 && (
        <Notice icon="alert" title="No recibieron el aviso">
          <ul className="m-0 grid list-none gap-1 p-0">
            {result.missed.map((person) => (
              <li key={person.name} className="flex min-h-touch items-center justify-between gap-3">
                <span className="min-w-0">{person.name}</span>
                <a href={whatsapp(person.name, person.text)} target="_blank" rel="noreferrer" aria-label={`Avisar a ${person.name} por WhatsApp`} className="flex-none font-semibold">WhatsApp</a>
              </li>
            ))}
          </ul>
        </Notice>
      )}
    </div>
  )
}
