import { useState } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Notice } from '../ui'
import { useApiFetch } from '../calendar/api'
import { useAssignments } from '../calendar/participations-api'
import { updateFailure } from '../setlist/EditServiceSheet'
import { useSetlist } from '../setlist/setlist-api'

type Pending = 'publish' | 'first' | 'changes' | null
type Missed = { name: string; text: string; open: 'app' | 'public' | 'public-full' | null }
// El enlace público que le toca a quien no tiene cuenta: el setlist, o el servicio completo si además predica.
const publicVersions = [['public', 'PRAISE'], ['public-full', 'FULL']] as const
type Result = { sent: number; missed: Missed[] }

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
  const [publicPaths, setPublicPaths] = useState<Partial<Record<'public' | 'public-full', string>>>({})
  const pending = draft ? 'publish' : query.data?.pending === 'publish' ? null : query.data?.pending ?? null

  const send = async () => {
    setSending(true)
    setFailure('')
    try {
      const sent = await api<Result>(path, { method: 'POST' })
      // A quien no tiene cuenta la app le pediría iniciar sesión: se le manda un enlace público.
      const paths: typeof publicPaths = {}
      for (const [open, version] of publicVersions) {
        if (!sent.missed.some((person) => person.open === open)) continue
        const link = await api<{ path: string }>('/api/share-links', { method: 'POST', body: { version, scope: { kind: 'service', serviceId }, blocks: { keys: true, people: true } } }).catch(() => null)
        paths[open] = link?.path
      }
      setPublicPaths(paths)
      setResult(sent)
    } catch (caught) {
      setFailure(updateFailure(caught))
    }
    await Promise.all(['notice', 'services', 'setlist', 'agenda'].map((key) => client.invalidateQueries({ queryKey: [key] })))
    setSending(false)
  }
  // Sin enlace público (no se pudo crear) o si ya no participa, va solo el mensaje.
  const whatsapp = ({ name, text, open }: Missed) => {
    const to = open === 'app' ? `/servicios/${serviceId}?iglesia=${churchId}` : open ? publicPaths[open] : ''
    return `https://wa.me/?text=${encodeURIComponent(`${name}, ${text}.${to ? ` ${window.location.origin}${to}` : ''}`)}`
  }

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
                <a href={whatsapp(person)} target="_blank" rel="noreferrer" aria-label={`Avisar a ${person.name} por WhatsApp`} className="flex-none font-semibold">WhatsApp</a>
              </li>
            ))}
          </ul>
        </Notice>
      )}
    </div>
  )
}
