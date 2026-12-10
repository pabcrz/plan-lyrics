import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Button, Icon, Notice, TextSize, format12h, from24h } from '../ui'
import { formatLongDay } from '../calendar/dates'
import { compareSlots } from '../calendar/model'
import { Notes } from '../calendar/PreachingSection'
import { groupBlocks, songCount } from '../setlist/setlist-api'
import { fetchPublicLink, PublicLinkError, type PublicSection, type PublicService, type PublicSong, type PublicView } from './share-api'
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

/** La letra publicada de una canción, plegada para que el setlist siga leyéndose de un vistazo. */
function Lyrics({ sections }: { sections: PublicSection[] }) {
  return (
    <details className="col-span-2 mt-1">
      <summary className="min-h-touch cursor-pointer py-3 text-[0.8125rem] font-semibold text-accent">Ver letra</summary>
      <div className="grid gap-3 pb-2">
        {sections.map((section, index) => (
          <div key={index}>
            <p className="m-0 font-display text-base font-extrabold text-accent">
              {section.name}{section.repeat > 1 && <span className="ml-1.5 font-medium">×{section.repeat}</span>}
            </p>
            <p className="m-0 text-lyrics leading-[1.65] whitespace-pre-line [overflow-wrap:anywhere]">{section.text}</p>
          </div>
        ))}
      </div>
    </details>
  )
}

function SongRow({ song, number }: { song: PublicSong; number: number }) {
  return (
    <li className="grid grid-cols-[1.75rem_1fr] gap-2 border-t border-line py-2.5 text-[0.9375rem] first:border-t-0 first:pt-0 last:pb-0">
      <span className="text-[0.8125rem] leading-[1.4rem] text-text-3 tabular-nums">{number}</span>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] content-start items-center gap-x-2">
        {/* Arriba el título; abajo el autor y el BPM; el tono ocupa las dos líneas a la derecha. */}
        <div className="contents">
          <span className="col-start-1 min-w-0 leading-snug font-semibold [overflow-wrap:anywhere]">{song.title}</span>
          {/* Mismo ancho para todos los tonos: forman una columna que se lee de un vistazo. Lleva el acento de quien lo abre. */}
          {song.key && <span className="col-start-2 row-span-2 row-start-1 grid h-9 w-11 place-items-center rounded-md bg-accent-soft font-display text-base font-extrabold text-accent-soft-text">{song.key}</span>}
        </div>
        {(song.author || song.bpm != null) && (
          <div className="col-start-1 mt-0.5 flex flex-wrap gap-x-3 text-[0.8125rem] text-text-2">
            {song.author && <span>{song.author}</span>}
            {song.bpm != null && <span className="tabular-nums">{song.bpm} BPM</span>}
          </div>
        )}
        {song.lyrics && <Lyrics sections={song.lyrics} />}
      </div>
    </li>
  )
}

function ServiceCard({ service, congregation }: { service: PublicService; congregation: boolean }) {
  const showSetlist = service.setlist !== undefined
  // Los cantos se numeran de corrido en todo el setlist; los momentos no llevan número.
  const numbers = new Map((service.setlist ?? []).filter((entry) => entry.kind === 'SONG').map((entry, index) => [entry, index + 1]))
  const preaching = service.preaching
  return (
    <li className="grid gap-3 rounded-lg bg-surface p-5 shadow-2">
      <div>
        <h3 className="m-0 font-display text-xl leading-tight font-extrabold first-letter:uppercase">{formatLongDay(service.date)}</h3>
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
              ? <SongRow key={index} song={head} number={numbers.get(head)!} />
              : (
                <li key={index} className="grid gap-2 border-t border-line py-2.5 text-[0.9375rem] first:border-t-0 first:pt-0 last:pb-0">
                  {/* Un momento sin número; si lleva cantos, los encierra en su bloque. */}
                  <span className="inline-flex items-center gap-1.5 font-display text-lg font-extrabold"><Icon name="clock" width={16} height={16} className="text-accent" />{songs.length ? `${head.name} · ${songCount(songs.length)}` : head.name}</span>
                  {songs.length > 0 && (
                    <ol aria-label={`Cantos de ${head.name}`} className="m-0 grid list-none rounded-lg bg-surface-2 p-0 px-3 py-2.5">
                      {songs.map((song, inner) => song.kind === 'SONG' && <SongRow key={inner} song={song} number={numbers.get(song)!} />)}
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
  useDiscreet(data ? `${heading(data.version)} · ${data.church}` : 'Servicios compartidos')
  const status = view.error instanceof PublicLinkError ? view.error.status : 0

  const rows = data
    ? [...data.services.map((service) => ({ date: service.date, slot: service.slot, node: <ServiceCard key={`${service.date}-${service.slot}`} service={service} congregation={data.version === 'CONGREGATION'} /> })),
      ...data.closedDates.map((item) => ({ date: item.date, slot: 'SINGLE' as const, node: <Closed key={`closed-${item.date}`} date={item.date} reason={item.reason} /> }))]
      .sort((a, b) => a.date.localeCompare(b.date) || compareSlots(a.slot, b.slot))
    : []
  return (
    <main className="mx-auto min-h-dvh max-w-[480px] lg:max-w-[720px] px-4 pt-6 pb-10">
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
            <h1 className="m-0 font-display text-[2rem] leading-tight font-extrabold">{heading(data.version)}</h1>
            <p className="m-0 mt-1 text-[0.8125rem] text-text-3">Solo lectura · disponible hasta el {formatFull(data.activeUntil)}</p>
          </header>
          {copy && <Notice icon="info" title="Copia guardada en este dispositivo">No se pudo consultar el enlace; esto es lo último que guardaste.</Notice>}
          {!copy && (kept
            ? <Button variant="quiet" onClick={() => { clearSaved(token); setKept(false) }}><Icon name="check" />Guardado en este dispositivo · Quitar</Button>
            : <Button variant="quiet" onClick={() => { const ok = writeSaved(token, data); setKept(ok); setKeepFailed(!ok) }}>Guardar para leer sin conexión</Button>)}
          {keepFailed && <Notice tone="warn" icon="alert" role="alert">No se pudo guardar: el dispositivo no tiene espacio o bloqueó el almacenamiento.</Notice>}
          {/* Solo cuando el enlace trae letra que agrandar. */}
          {data.services.some((service) => service.setlist?.some((entry) => entry.kind === 'SONG' && entry.lyrics)) && (
            <div className="flex items-center justify-between gap-3 text-sm text-text-2">Tamaño de la letra<TextSize className="w-32" /></div>
          )}
          {rows.length === 0
            ? <Notice title="Sin servicios por ahora">Cuando haya fechas, aparecerán aquí.</Notice>
            : <ul className="m-0 grid list-none gap-3 p-0">{rows.map((row) => row.node)}</ul>}
        </div>
      )}
    </main>
  )
}
