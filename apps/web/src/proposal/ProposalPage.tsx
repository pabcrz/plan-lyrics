import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Icon, Notice, PendingChip, TextField, fold } from '../ui'
import { formatLongDay, todayIn } from '../calendar/dates'
import { useDiscreet } from '../share/SongbookPage'
import { fetchProposal, ProposalError, sendProposal, shortDate, type ListSong, type ProposalSong, type ProposalView } from './proposal-api'
import { keysOf, readUnsent, sameKeys, saveUnsent, songKey, withCurrent } from './unsent'

const slotText = { SINGLE: '', MORNING: ' · por la mañana', AFTERNOON: ' · por la tarde' } as const

/** Por qué un canto no se puede elegir; vacío cuando está disponible. */
const reason = (song: ProposalSong, today: string) => (song.status === 'BLOCKED' ? `${song.lastUsed! >= today ? 'Programado' : 'Se cantó'} el ${shortDate(song.lastUsed!)}${song.freeFrom ? `, disponible desde el ${shortDate(song.freeFrom)}` : ''}` : song.status === 'TOO_SOON' ? `Disponible desde el ${shortDate(song.availableFrom!)}` : '')

/** Página de quien dirige, con o sin cuenta: arma la lista de cantos sobre el borrador del servicio. El mismo enlace sirve para cambiarla hasta que se publica. */
export function ProposalPage() {
  const { token = '' } = useParams()
  useDiscreet('Propuesta de setlist')
  const view = useQuery({ queryKey: ['proposal', token], queryFn: ({ signal }) => fetchProposal(token, signal), retry: false })
  // Solo un 404 dice que el enlace no sirve; otra falla es pasajera y no quita la lista que ya se ve.
  const gone = view.error instanceof ProposalError && view.error.status === 404
  return (
    <main className="mx-auto min-h-dvh max-w-[480px] px-4 pt-6 pb-10 sm:max-w-[720px]">
      {view.isPending && <p role="status" className="text-text-2">Cargando…</p>}
      {gone ? <Notice tone="warn" icon="alert" title="Este enlace no está disponible">Pide a quien te lo envió que te comparta uno nuevo.</Notice> : view.data ? <Board token={token} view={view.data} /> : view.isError && (
        <Notice tone="warn" icon="alert" role="alert" title="No se pudo abrir la lista">
          Revisa tu conexión e inténtalo de nuevo.
          <div className="mt-2"><Button variant="secondary" loading={view.isFetching} onClick={() => void view.refetch()}>Reintentar</Button></div>
        </Notice>
      )}
    </main>
  )
}

function Board({ token, view }: { token: string; view: ProposalView }) {
  const client = useQueryClient()
  const closed = view.state === 'CLOSED'
  const today = todayIn()
  // Sin cambios propios se ve la lista del borrador tal como está; con cambios, esos cambios sobre la lista de hoy.
  const [unsent, setUnsent] = useState(() => readUnsent(token))
  const joined = unsent ? withCurrent(unsent, view.list) : view.list
  const unchanged = sameKeys(keysOf(joined), keysOf(view.list))
  const picked = closed ? view.list : joined
  // Lo que ya coincide con la lista no está sin enviar: guardarlo devolvería después un canto que el equipo quitó.
  if (unsent && unchanged) setUnsent(null)
  useEffect(() => saveUnsent(token, unsent), [token, unsent])
  const moved = Boolean(!closed && unsent && !unchanged && !sameKeys(unsent.base, keysOf(view.list)))
  const [query, setQuery] = useState('')
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState('')
  const term = query.trim()
  const taken = new Set(keysOf(picked))
  const catalog = view.songs
    .filter((song) => !taken.has(song.id) && (term ? fold(`${song.title} ${song.author}`).includes(fold(term)) : song.inChurch))
    .sort((a, b) => Number(b.inChurch) - Number(a.inChurch))
  const known = [...view.songs, ...picked].some((song) => fold(song.title.trim()) === fold(term))

  const keep = (list: ListSong[] | null) => setUnsent(list && { base: keysOf(view.list), picked: list })
  const move = (index: number, by: number) => {
    const next = [...picked]
    ;[next[index], next[index + by]] = [next[index + by]!, next[index]!]
    keep(next)
  }

  async function deliver() {
    try { return await sendProposal(token, view.version, picked) } catch (caught) {
      if (!(caught instanceof ProposalError) || caught.code !== 'Setlist changed') throw caught
      const fresh = await fetchProposal(token)
      // Si el equipo solo cambió tonos o momentos, los cantos siguen iguales y el envío vale; si no, se muestra lo nuevo antes de enviar.
      if (fresh.state !== 'CLOSED' && sameKeys(keysOf(fresh.list), keysOf(view.list))) return sendProposal(token, fresh.version, picked)
      client.setQueryData(['proposal', token], fresh)
      return null
    }
  }

  async function send() {
    setSending(true)
    setFailure('')
    try {
      const sent = await deliver()
      if (sent) {
        keep(null)
        client.setQueryData(['proposal', token], sent)
      }
    } catch (caught) {
      if (caught instanceof ProposalError && caught.status === 409 && caught.blocked) {
        const blocked = new Set(caught.blocked.map(({ songId, title }) => (title ? songKey({ title }) : songId)))
        const names = picked.filter((song) => blocked.has(songKey(song))).map((song) => song.title)
        keep(picked.filter((song) => !blocked.has(songKey(song))))
        setFailure(`Algunos cantos ya no están disponibles${names.length ? `: ${names.join(', ')}` : ''}. Revisa tu lista y vuelve a enviarla.`)
        await client.invalidateQueries({ queryKey: ['proposal', token] })
      } else if (caught instanceof ProposalError && (caught.status === 404 || caught.code === 'Proposal closed')) {
        await client.invalidateQueries({ queryKey: ['proposal', token] })
      } else setFailure(caught instanceof ProposalError && caught.code === 'Setlist full' ? 'El servicio no tiene espacio para tantos cantos.' : caught instanceof ProposalError && caught.code === 'Setlist changed' ? 'La lista cambió mientras la enviabas. Inténtalo de nuevo.' : caught instanceof ProposalError && caught.status === 429 ? (caught.code === 'Too many sends' ? 'Este enlace ya no admite más envíos. Avisa a quien te lo compartió.' : 'Demasiados intentos seguidos. Espera un minuto e inténtalo de nuevo.') : 'No se pudo enviar. Revisa tu conexión e inténtalo de nuevo.')
    } finally {
      setSending(false)
      // El resultado se avisa arriba y el botón queda debajo de la lista: en un celular no se vería.
      window.scrollTo(0, 0)
    }
  }

  return (
    <>
      <header className="mb-4 grid gap-1">
        <p className="m-0 text-[0.8125rem] text-text-2">{view.church}</p>
        <h1 className="m-0 font-display text-[2rem] leading-tight font-extrabold">Propuesta de setlist</h1>
        <p className="m-0 text-[0.9375rem] text-text-2 first-letter:uppercase">{`${formatLongDay(view.service.date)}${slotText[view.service.slot]} · ${view.service.title}`}</p>
      </header>
      {closed && unchanged && <div className="mb-4"><Notice icon="check" title="Este servicio ya se publicó">La lista queda solo para consulta. Si hay que cambiar algo, avisa a quien te compartió el enlace.</Notice></div>}
      {closed && !unchanged && <div className="mb-4"><Notice tone="warn" icon="alert" role="alert" title="Tus últimos cambios no se enviaron">Este servicio ya se publicó y su lista queda solo para consulta. Si hay que cambiar algo, avisa a quien te compartió el enlace.</Notice></div>}
      {view.state === 'SENT' && unchanged && <div className="mb-4"><Notice icon="check" role="status" title="Tu lista ya está en el borrador">Puedes cambiarla desde este mismo enlace hasta que se publique el servicio.</Notice></div>}
      {moved && <div className="mb-4"><Notice icon="alert" role="status" title="La lista del servicio cambió">Juntamos tus cambios con los del equipo. Revísala antes de enviarla.</Notice></div>}
      {!closed && !moved && !unchanged && <div className="mb-4"><Notice icon="edit" role="status" title="Tienes cambios sin enviar">Se guardan en este dispositivo. El equipo los verá cuando los envíes.</Notice></div>}
      {failure && <div className="mb-4"><Notice tone="warn" icon="alert" role="alert">{failure}</Notice></div>}

      <fieldset disabled={sending} className="m-0 min-w-0 border-0 p-0">
        <section aria-label="Tu lista" className="mb-6 grid gap-2">
          <h2 className="m-0 font-display text-xl font-extrabold">Tu lista</h2>
          {picked.length === 0
            ? <p className="m-0 text-[0.9375rem] text-text-2">{closed ? 'Este servicio no tiene cantos.' : 'Aún no eliges ningún canto.'}</p>
            : (
              <ol className="m-0 grid list-none gap-2 p-0">
                {picked.map((song, index) => (
                  <li key={songKey(song)} className="flex items-center gap-2 rounded-lg bg-surface p-2 pl-3">
                    <span className="grid size-8 flex-none place-items-center rounded-full bg-accent-soft font-display text-sm font-extrabold text-accent-soft-text tabular-nums">{index + 1}</span>
                    <span className="grid min-w-0 flex-1 gap-0.5"><b className="block [overflow-wrap:anywhere]">{song.title}</b>{song.author && <span className="block text-[0.8125rem] text-text-2">{song.author}</span>}{(!song.id || song.pending) && <PendingChip />}</span>
                    {!closed && (
                      <>
                        <Button variant="quiet" icon aria-label={`Subir ${song.title}`} disabled={index === 0} onClick={() => move(index, -1)}><Icon name="down" className="rotate-180" /></Button>
                        <Button variant="quiet" icon aria-label={`Bajar ${song.title}`} disabled={index === picked.length - 1} onClick={() => move(index, 1)}><Icon name="down" /></Button>
                        <Button variant="quiet" icon aria-label={`Quitar ${song.title}`} onClick={() => keep(picked.filter((other) => other !== song))}><Icon name="x" /></Button>
                      </>
                    )}
                  </li>
                ))}
              </ol>
            )}
          {!closed && <Button variant="primary" block loading={sending} disabled={picked.length === 0 || unchanged} onClick={() => void send()}>{view.state === 'SENT' ? 'Enviar cambios' : 'Enviar lista'}</Button>}
        </section>

        {!closed && (
          <section aria-label="Cantos" className="grid gap-3">
            <h2 className="m-0 font-display text-xl font-extrabold">Cantos</h2>
            <TextField label="Buscar por título o autor" type="search" autoComplete="off" maxLength={120} value={query} onChange={(event) => setQuery(event.target.value)}
              help="Aquí están los cantos de tu iglesia. Al buscar aparecen también los de la biblioteca general; si no está en ninguna, puedes agregarlo con su título." />
            {catalog.length === 0 && <p className="m-0 text-text-2">{term ? 'Nada coincide con esa búsqueda.' : view.songs.some((song) => song.inChurch) ? 'Ya elegiste todos los cantos de tu iglesia.' : 'Tu iglesia aún no tiene cantos. Busca uno por su título.'}</p>}
            <ul className="m-0 grid list-none gap-2 p-0">
              {catalog.map((song) => {
                const why = reason(song, today)
                return (
                  <li key={song.id} className="flex items-center gap-3 rounded-lg bg-surface p-3">
                    <span className="min-w-0 flex-1">
                      <span className="block text-base font-bold [overflow-wrap:anywhere]">{song.title}</span>
                      {song.author && <span className="block text-[0.8125rem] text-text-2 [overflow-wrap:anywhere]">{song.author}</span>}
                      {!song.inChurch && <span className="block text-[0.8125rem] text-text-3">Biblioteca general</span>}
                      {why && <span className="mt-0.5 flex items-center gap-1 text-[0.8125rem] text-text-2"><Icon name="clock" width={14} height={14} />{why}</span>}
                    </span>
                    <Button variant="secondary" icon aria-label={`Agregar ${song.title}`} disabled={song.status !== 'AVAILABLE'} onClick={() => keep([...picked, { id: song.id, title: song.title, author: song.author }])}><Icon name="plus" /></Button>
                  </li>
                )
              })}
            </ul>
            {term && !known && (
              <div className="grid gap-2 rounded-lg border border-dashed border-line-strong p-3">
                <p className="m-0 text-[0.9375rem] text-text-2">¿No está el que buscas? Agrégalo con su título y quedará «por registrar» para que el equipo complete sus datos.</p>
                <Button variant="secondary" block onClick={() => { keep([...picked, { title: term.replace(/\s+/g, ' '), author: '' }]); setQuery('') }}><Icon name="plus" />{`Agregar «${term}»`}</Button>
              </div>
            )}
          </section>
        )}
      </fieldset>
    </>
  )
}
