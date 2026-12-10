import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Button, Icon, Notice, format12h, from24h } from '../ui'
import { formatDay, formatLongDay } from '../calendar/dates'
import { compareSlots } from '../calendar/model'
import { Notes } from '../calendar/PreachingSection'
import { groupBlocks, songCount } from '../setlist/setlist-api'
import { HymnSong, type HymnEntry } from './HymnSong'
import { fetchPublicLink, PublicLinkError, type PublicService, type PublicSong, type PublicView } from './share-api'
import { clearSaved, readSaved, writeSaved } from './public-saved'
import { formatFull, versionLabel } from './share-model'

/** Lo que se lee en el encabezado: la congregación ve «Setlist», no el nombre interno de la versión. */
const heading = (version: PublicView['version']) => (version === 'CONGREGATION' ? 'Setlist' : versionLabel[version])
const slotText = { SINGLE: '', MORNING: 'Mañana', AFTERNOON: 'Tarde' } as const

/** Esta página no se indexa ni cita su origen: se pide a los buscadores y al navegador desde la propia página. */
function useDiscreet(title: string) {
  useEffect(() => {
    const previous = document.title
    const metas = [['robots', 'noindex, nofollow, noarchive'], ['referrer', 'no-referrer']].map(([name, content]) => {
      const meta = document.createElement('meta')
      meta.name = name!
      meta.content = content!
      document.head.append(meta)
      return meta
    })
    document.title = title
    return () => { metas.forEach((meta) => meta.remove()); document.title = previous }
  }, [title])
}

/** Una línea del índice del himnario: número grande y título. Con letra publicada, toda la línea abre su página. */
function SongRow({ song, number, onOpen }: { song: PublicSong; number: number; onOpen?: () => void }) {
  return (
    <li className="relative grid min-h-16 grid-cols-[2.75rem_1fr] items-center gap-2 border-b border-line py-2">
      <span className={`font-hymn text-[1.75rem] leading-none font-bold lining-nums ${onOpen ? 'text-accent' : 'text-text-3'}`}>{number}</span>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] content-center items-center gap-x-3">
        {/* Arriba el título; abajo el autor y el BPM; el tono ocupa las dos líneas a la derecha. */}
        <div className="contents">
          <span className="col-start-1 min-w-0 font-hymn text-lg leading-snug font-bold [overflow-wrap:anywhere]">
            {onOpen
              ? <button type="button" onClick={onOpen} className="cursor-pointer border-0 bg-transparent p-0 text-left font-[inherit] text-text after:absolute after:inset-0">{song.title}</button>
              : song.title}
          </span>
          {song.key && <span className="col-start-2 row-span-2 row-start-1 text-sm font-bold text-text-2">{song.key}</span>}
        </div>
        {(song.author || song.bpm != null) && (
          <div className="col-start-1 flex flex-wrap gap-x-3 text-[0.8125rem] text-text-2">
            {song.author && <span>{song.author}</span>}
            {song.bpm != null && <span className="tabular-nums">{song.bpm} BPM</span>}
          </div>
        )}
      </div>
    </li>
  )
}

const serviceId = (service: PublicService) => `${service.date}.${service.slot}`
const songEntries = (service: PublicService): HymnEntry[] =>
  (service.setlist ?? []).filter((entry) => entry.kind === 'SONG').map((song, index) => ({ id: `${serviceId(service)}.${index + 1}`, number: index + 1, song }))

function ServiceCard({ service, congregation, onOpen }: { service: PublicService; congregation: boolean; onOpen: (id: string) => void }) {
  const showSetlist = service.setlist !== undefined
  // Los cantos se numeran de corrido en todo el setlist; los momentos no llevan número.
  const entries = new Map(songEntries(service).map((entry) => [entry.song, entry]))
  const row = (song: PublicSong, key: number) => {
    const { id, number } = entries.get(song)!
    return <SongRow key={key} song={song} number={number} onOpen={song.lyrics?.length ? () => onOpen(id) : undefined} />
  }
  const preaching = service.preaching
  return (
    <li id={serviceId(service)} className="grid scroll-mt-3 gap-3 pt-3">
      <div>
        <h3 className="m-0 font-hymn text-2xl leading-tight font-bold first-letter:uppercase">{formatLongDay(service.date)}</h3>
        <p className="m-0 text-[0.8125rem] text-text-2">
          {[service.time ? format12h(from24h(service.time)) : null, slotText[service.slot] || null].filter(Boolean).join(' · ')}
        </p>
      </div>
      {service.director && <p className="m-0 text-[0.9375rem]"><span className="text-text-2">Dirige: </span><b>{service.director}</b></p>}
      {showSetlist && (service.setlist!.length === 0
        ? <p className="m-0 text-[0.9375rem] text-text-2">El setlist aún no está listo.</p>
        : (
          <ol aria-label="Setlist" className="m-0 grid list-none p-0">
            {groupBlocks(service.setlist!, (entry) => entry.kind === 'MOMENT', (entry) => entry.kind === 'SONG' && entry.inMoment === true).map(({ head, songs }, index) => (head.kind === 'SONG'
              ? row(head, index)
              : (
                <li key={index} className="grid">
                  {/* Un momento sin número; si lleva cantos, los encierra en su bloque. */}
                  <span className="pt-4 pb-1 font-hymn text-[0.9375rem] text-accent italic">{songs.length ? `${head.name} · ${songCount(songs.length)}` : head.name}</span>
                  {songs.length > 0 && (
                    <ol aria-label={`Cantos de ${head.name}`} className="m-0 grid list-none p-0">
                      {songs.map((song, inner) => song.kind === 'SONG' && row(song, inner))}
                    </ol>
                  )}
                </li>
              )))}
          </ol>
        ))}
      {preaching !== undefined && (
        <section aria-label="Predicación" className="grid gap-1.5 border-t border-line pt-3">
          {preaching === null || (!preaching.topic && !preaching.preacher && !preaching.passages?.length && !preaching.notes)
            ? <p className="m-0 text-[0.9375rem] text-text-2">{congregation ? 'Predicador por confirmar.' : 'Sin predicación asignada.'}</p>
            : (
              <>
                {preaching.preacher && <p className="m-0 text-[0.9375rem]"><span className="text-text-2">Predica: </span><b>{preaching.preacher}</b></p>}
                {preaching.topic && <p className="m-0 font-semibold">{preaching.topic}</p>}
                {!!preaching.passages?.length && (
                  <ul aria-label="Citas" className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                    {preaching.passages.map((passage) => <li key={passage} className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[0.8125rem]">{passage}</li>)}
                  </ul>
                )}
                {preaching.notes && <div><h4 className="m-0 mb-1 text-[0.8125rem] font-semibold text-text-2">Puntos a considerar</h4><Notes notes={preaching.notes} /></div>}
              </>
            )}
        </section>
      )}
    </li>
  )
}

function Closed({ date, reason }: { date: string; reason: string | null }) {
  return (
    <li className="flex items-center gap-3 rounded-lg border border-dashed border-line-strong bg-surface-2 p-4">
      <Icon name="ban" />
      <span><b className="block first-letter:uppercase">{formatLongDay(date)}</b><span className="block text-[0.9375rem] text-text-2">No hay culto{reason ? ` · ${reason}` : ''}</span></span>
    </li>
  )
}

/** Vista de solo lectura de un enlace del ministerio. Cualquier fallo de acceso se ve igual: el enlace no está disponible. */
export function PublicLinkPage() {
  const { token = '' } = useParams()
  // Si el enlace no responde (sin conexión, vencido) y la persona lo guardó, se muestra su copia.
  const view = useQuery({
    queryKey: ['public-link', token], retry: false,
    queryFn: async ({ signal }) => {
      try {
        const fresh = await fetchPublicLink(token, signal)
        if (readSaved(token)) writeSaved(token, fresh)
        return { view: fresh, copy: false }
      } catch (caught) {
        const saved = readSaved(token)
        if (saved) return { view: saved, copy: true }
        throw caught
      }
    },
  })
  const data = view.data?.view
  const copy = view.data?.copy ?? false
  const [kept, setKept] = useState(() => readSaved(token) !== null)
  const [keepFailed, setKeepFailed] = useState(false)
  // El canto abierto vive en la dirección: el botón «atrás» del teléfono regresa al índice.
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const fromIndex = (useLocation().state as { fromIndex?: boolean } | null)?.fromIndex === true
  const openSong = (id: string) => setParams({ canto: id }, { state: { fromIndex: true } })
  const turnTo = (id: string) => setParams({ canto: id }, { replace: true, state: { fromIndex } })
  const toIndex = () => { if (fromIndex) void navigate(-1); else setParams({}, { replace: true }) }
  useDiscreet(data ? `${heading(data.version)} · ${data.church}` : 'Servicios compartidos')
  const status = view.error instanceof PublicLinkError ? view.error.status : 0

  const rows = data
    ? [...data.services.map((service) => ({ date: service.date, slot: service.slot, node: <ServiceCard key={serviceId(service)} service={service} congregation={data.version === 'CONGREGATION'} onOpen={openSong} /> })),
      ...data.closedDates.map((item) => ({ date: item.date, slot: 'SINGLE' as const, node: <Closed key={`closed-${item.date}`} date={item.date} reason={item.reason} /> }))]
      .sort((a, b) => a.date.localeCompare(b.date) || compareSlots(a.slot, b.slot))
    : []
  const dates = data ? [...data.services].sort((a, b) => a.date.localeCompare(b.date) || compareSlots(a.slot, b.slot)) : []
  const wanted = params.get('canto')
  for (const service of dates) {
    const songs = songEntries(service).filter((entry) => entry.song.lyrics?.length)
    const at = songs.findIndex((entry) => entry.id === wanted)
    if (at >= 0) return <HymnSong entry={songs[at]!} previous={songs[at - 1]} next={songs[at + 1]} onGo={turnTo} onIndex={toIndex} />
  }
  return (
    <main className="mx-auto min-h-dvh max-w-[480px] md:max-w-[720px] px-4 pt-6 pb-10">
      {view.isPending && <p role="status" className="text-text-2">Cargando…</p>}
      {view.isError && status === 429 && (
        <div className="grid gap-3">
          <Notice tone="warn" icon="alert" role="alert" title="Demasiadas consultas">Espera un minuto e inténtalo de nuevo.</Notice>
          <Button variant="secondary" onClick={() => void view.refetch()}>Reintentar</Button>
        </div>
      )}
      {view.isError && status !== 429 && (status === 404 || status === 0 ? (
        <Notice icon="lock" title="Este enlace no está disponible">Puede haber vencido o haber sido revocado. Pide uno nuevo a quien te lo compartió.</Notice>
      ) : (
        <div className="grid gap-3">
          <Notice tone="warn" icon="alert" role="alert" title="No se pudo cargar">Revisa tu conexión e inténtalo de nuevo.</Notice>
          <Button variant="secondary" onClick={() => void view.refetch()}>Reintentar</Button>
        </div>
      ))}
      {data && (
        <div className="grid gap-4">
          <header>
            <p className="m-0 text-sm font-semibold text-text-2">{data.church}</p>
            <h1 className="m-0 font-hymn text-[2rem] leading-tight font-bold">{heading(data.version)}</h1>
            <p className="m-0 mt-1 text-[0.8125rem] text-text-3">Solo lectura · disponible hasta el {formatFull(data.activeUntil)}</p>
          </header>
          {copy && <Notice icon="info" title="Copia guardada en este dispositivo">No se pudo consultar el enlace; esto es lo último que guardaste.</Notice>}
          {!copy && (kept
            ? <Button variant="quiet" onClick={() => { clearSaved(token); setKept(false) }}><Icon name="check" />Guardado en este dispositivo · Quitar</Button>
            : <Button variant="quiet" onClick={() => { const ok = writeSaved(token, data); setKept(ok); setKeepFailed(!ok) }}>Guardar para leer sin conexión</Button>)}
          {keepFailed && <Notice tone="warn" icon="alert" role="alert">No se pudo guardar: el dispositivo no tiene espacio o bloqueó el almacenamiento.</Notice>}
          {dates.length > 1 && (
            <nav aria-label="Fechas" className="flex gap-2 overflow-x-auto">
              {dates.map((service) => (
                <button key={serviceId(service)} type="button" onClick={() => document.getElementById(serviceId(service))?.scrollIntoView({ behavior: 'smooth' })}
                  className="min-h-touch flex-none cursor-pointer rounded-full border-0 bg-surface px-4 text-sm font-semibold text-text">
                  {[formatDay(service.date), slotText[service.slot]].filter(Boolean).join(' · ')}
                </button>
              ))}
            </nav>
          )}
          {rows.length === 0
            ? <Notice title="Sin servicios por ahora">Cuando haya fechas, aparecerán aquí.</Notice>
            : <ul className="m-0 grid list-none gap-3 p-0">{rows.map((row) => row.node)}</ul>}
        </div>
      )}
    </main>
  )
}
