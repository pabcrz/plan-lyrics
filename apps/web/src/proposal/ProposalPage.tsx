import { useState } from 'react'
import { useParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Icon, Notice, TextField, fold } from '../ui'
import { todayIn } from '../calendar/dates'
import { formatLongDay } from '../calendar/dates'
import { useDiscreet } from '../share/SongbookPage'
import { fetchProposal, ProposalError, sendProposal, shortDate, type ProposalSong, type ProposalView } from './proposal-api'

const slotText = { SINGLE: '', MORNING: ' · por la mañana', AFTERNOON: ' · por la tarde' } as const

/** Por qué un canto no se puede elegir; vacío cuando está disponible. */
const reason = (song: ProposalSong, today: string) => (song.status === 'BLOCKED' ? `${song.lastUsed! >= today ? 'Programado' : 'Se cantó'} el ${shortDate(song.lastUsed!)}${song.freeFrom ? `, disponible desde el ${shortDate(song.freeFrom)}` : ''}` : song.status === 'TOO_SOON' ? `Disponible desde el ${shortDate(song.availableFrom!)}` : '')

/** Página del director: arma la propuesta de setlist de un servicio sin cuenta. Un editor la revisa y la acepta. */
export function ProposalPage() {
  const { token = '' } = useParams()
  useDiscreet('Propuesta de setlist')
  const view = useQuery({ queryKey: ['proposal', token], queryFn: ({ signal }) => fetchProposal(token, signal), retry: false })
  return (
    <main className="mx-auto min-h-dvh max-w-[480px] px-4 pt-6 pb-10 sm:max-w-[720px]">
      {view.isPending && <p role="status" className="text-text-2">Cargando…</p>}
      {view.isError ? <Notice tone="warn" icon="alert" title="Este enlace no está disponible">Pide a quien te lo envió que te comparta uno nuevo.</Notice> : view.data && <Board token={token} view={view.data} />}
    </main>
  )
}

function Board({ token, view }: { token: string; view: ProposalView }) {
  const client = useQueryClient()
  const closed = view.state === 'ACCEPTED'
  const today = todayIn()
  const byId = new Map(view.songs.map((song) => [song.id, song]))
  const [picked, setPicked] = useState(view.sent)
  const [query, setQuery] = useState('')
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState('')
  const unchanged = picked.length === view.sent.length && picked.every((id, index) => id === view.sent[index])
  const catalog = view.songs.filter((song) => !picked.includes(song.id) && (!query.trim() || fold(`${song.title} ${song.author}`).includes(fold(query))))

  const move = (index: number, by: number) => setPicked((current) => {
    const next = [...current]
    ;[next[index], next[index + by]] = [next[index + by]!, next[index]!]
    return next
  })

  async function send() {
    setSending(true)
    setFailure('')
    try {
      client.setQueryData(['proposal', token], await sendProposal(token, picked))
    } catch (caught) {
      if (caught instanceof ProposalError && caught.status === 409) {
        const gone = new Set((caught.blocked ?? []).map((item) => item.songId))
        const names = [...gone].map((id) => byId.get(id)?.title).filter(Boolean)
        setPicked((current) => current.filter((id) => !gone.has(id)))
        setFailure(gone.size > 0
          ? `Algunos cantos ya no están disponibles${names.length ? `: ${names.join(', ')}` : ''}. Revisa tu lista y vuelve a enviarla.`
          : 'Esta propuesta ya no se puede cambiar.')
        await client.invalidateQueries({ queryKey: ['proposal', token] })
      } else if (caught instanceof ProposalError && caught.status === 404) {
        await client.invalidateQueries({ queryKey: ['proposal', token] })
      } else setFailure(caught instanceof ProposalError && caught.status === 429 ? (caught.code === 'Too many sends' ? 'Esta propuesta ya no admite más envíos. Avisa a quien te compartió el enlace.' : 'Demasiados intentos seguidos. Espera un minuto e inténtalo de nuevo.') : 'No se pudo enviar. Revisa tu conexión e inténtalo de nuevo.')
    } finally { setSending(false) }
  }

  return (
    <>
      <header className="mb-4 grid gap-1">
        <p className="m-0 text-[0.8125rem] text-text-2">{view.church}</p>
        <h1 className="m-0 font-display text-[2rem] leading-tight font-extrabold">Propuesta de setlist</h1>
        <p className="m-0 text-[0.9375rem] text-text-2 first-letter:uppercase">{`${formatLongDay(view.service.date)}${slotText[view.service.slot]} · ${view.service.title}`}</p>
      </header>
      {closed && <div className="mb-4"><Notice icon="check" title="Tu propuesta ya fue aceptada">El setlist ya está en el servicio. Esta lista queda solo para consulta.</Notice></div>}
      {!closed && view.state === 'SENT' && unchanged && <div className="mb-4"><Notice icon="check" role="status" title="Propuesta enviada">Puedes cambiarla y volver a enviarla mientras no la acepten.</Notice></div>}
      {failure && <div className="mb-4"><Notice tone="warn" icon="alert" role="alert">{failure}</Notice></div>}

      <section aria-label="Tu propuesta" className="mb-6 grid gap-2">
        <h2 className="m-0 font-display text-xl font-extrabold">Tu propuesta</h2>
        {picked.length === 0
          ? <p className="m-0 text-[0.9375rem] text-text-2">Aún no eliges ningún canto.</p>
          : (
            <ol className="m-0 grid list-none gap-2 p-0">
              {picked.map((id, index) => {
                const song = byId.get(id)
                return (
                  <li key={id} className="flex items-center gap-2 rounded-lg bg-surface p-2 pl-3">
                    <span className="grid size-8 flex-none place-items-center rounded-full bg-accent-soft font-display text-sm font-extrabold text-accent-soft-text tabular-nums">{index + 1}</span>
                    <span className="min-w-0 flex-1"><b className="block [overflow-wrap:anywhere]">{song?.title ?? 'Canto no disponible'}</b>{song?.author && <span className="block text-[0.8125rem] text-text-2">{song.author}</span>}</span>
                    {!closed && (
                      <>
                        <Button variant="quiet" icon aria-label={`Subir ${song?.title}`} disabled={index === 0} onClick={() => move(index, -1)}><Icon name="down" className="rotate-180" /></Button>
                        <Button variant="quiet" icon aria-label={`Bajar ${song?.title}`} disabled={index === picked.length - 1} onClick={() => move(index, 1)}><Icon name="down" /></Button>
                        <Button variant="quiet" icon aria-label={`Quitar ${song?.title}`} onClick={() => setPicked((current) => current.filter((other) => other !== id))}><Icon name="x" /></Button>
                      </>
                    )}
                  </li>
                )
              })}
            </ol>
          )}
        {!closed && <Button variant="primary" block loading={sending} disabled={picked.length === 0 || unchanged} onClick={() => void send()}>Enviar propuesta</Button>}
      </section>

      {!closed && (
        <section aria-label="Cantos" className="grid gap-3">
          <h2 className="m-0 font-display text-xl font-extrabold">Cantos</h2>
          <TextField label="Buscar por título o autor" type="search" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} />
          {catalog.length === 0 && <p className="m-0 text-text-2">{view.songs.length === 0 ? 'Aún no hay cantos para elegir.' : query.trim() ? 'Nada coincide con esa búsqueda.' : 'Ya elegiste todos los cantos.'}</p>}
          <ul className="m-0 grid list-none gap-2 p-0">
            {catalog.map((song) => {
              const why = reason(song, today)
              return (
                <li key={song.id} className="flex items-center gap-3 rounded-lg bg-surface p-3">
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-bold [overflow-wrap:anywhere]">{song.title}</span>
                    {song.author && <span className="block text-[0.8125rem] text-text-2 [overflow-wrap:anywhere]">{song.author}</span>}
                    {why && <span className="mt-0.5 flex items-center gap-1 text-[0.8125rem] text-text-2"><Icon name="clock" width={14} height={14} />{why}</span>}
                  </span>
                  <Button variant="secondary" icon aria-label={`Agregar ${song.title}`} disabled={song.status !== 'AVAILABLE'} onClick={() => setPicked((current) => [...current, song.id])}><Icon name="plus" /></Button>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </>
  )
}
