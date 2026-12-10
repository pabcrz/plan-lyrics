import { useEffect, useRef, useState } from 'react'
import { useIsFetching, useQueryClient } from '@tanstack/react-query'
import { useParams } from 'react-router'
import { Button, Icon, Notice } from '../ui'
import { ChurchGate, PageHeader } from '../calendar/ChurchGate'
import { key as lyricsKey } from '../lyrics/lyrics-api'
import { useShownLyrics } from '../lyrics/shown-lyrics'
import { KeyControl } from '../lyrics/KeyControl'
import { useSongPreferences } from '../lyrics/song-preferences'
import { SongSections, ViewControls } from '../lyrics/SongSections'
import { useViewPrefs, withOrder, type ViewPrefs } from '../lyrics/view-prefs'
import { useOnline } from '../pwa'
import { seedLyrics, useOfflineLibrary } from '../songs/offline-library'
import { AddMySong } from './AddMySong'
import { useKeptPosition, useWakeLock } from './live-screen'
import { useMyOrder } from './my-order'
import { moveItem } from './reorder'
import { entryBlocks, entryLabel, songCount, useSetlist, type Entry, type Setlist } from './setlist-api'

export function LivePage() {
  return <ChurchGate>{() => <Screen />}</ChurchGate>
}

/** Modo en vivo: todo el servicio de corrido, para tocarlo sin entrar y salir de cada canto. Lo ve quien ve el setlist. */
function Screen() {
  const { serviceId = '' } = useParams()
  const query = useSetlist(serviceId)
  useWakeLock()
  return (
    <div className="mx-auto flex min-h-dvh max-w-[480px] lg:max-w-[720px] flex-col">
      <PageHeader title={query.data?.service.title ?? 'Modo en vivo'} backLabel="Volver al setlist" back={`/servicios/${encodeURIComponent(serviceId)}`} />
      <main className="grid flex-1 content-start gap-4 p-4">
        {query.isPending && <p role="status" className="m-0 text-text-2">Cargando el servicio…</p>}
        {query.isError && !query.data && (
          <>
            <Notice tone="warn" icon="alert" role="alert" title="No se pudo cargar el servicio">Revisa tu conexión e inténtalo de nuevo.</Notice>
            <Button variant="secondary" onClick={() => void query.refetch()}>Reintentar</Button>
          </>
        )}
        {query.data && <Songs key={serviceId} setlist={query.data} />}
      </main>
    </div>
  )
}

function Songs({ setlist }: { setlist: Setlist }) {
  const { id } = setlist.service
  const byId = new Map(setlist.entries.map((entry) => [entry.id, entry]))
  const order = useMyOrder(id, [...byId.keys()], setlist.entries.flatMap((entry) => (entry.song ? [entry.song.id] : [])))
  // Mis cantos agregados se muestran como uno más del servicio, sin tono ni orden propio.
  const mine = new Map(order.added.map((song): [string, Entry] => [song.id, { id: song.id, kind: 'SONG', song: { id: song.songId, title: song.title, author: song.author }, moment: null, momentId: null, key: null, link: null, order: null }]))
  const entries = order.ids.flatMap((entryId) => byId.get(entryId) ?? mine.get(entryId) ?? [])
  const [adding, setAdding] = useState(false)
  const library = useOfflineLibrary().data
  const [prefs, setPrefs] = useViewPrefs()
  const [moving, setMoving] = useState(false)
  const [said, setSaid] = useState('')
  const list = useRef<HTMLDivElement>(null)
  // Se vuelve a la posición cuando las letras ya ocupan su lugar; sin red, con lo que haya.
  useIsFetching({ queryKey: ['lyrics'] })
  const client = useQueryClient()
  const online = useOnline()
  // Sin red, la letra de lo agregado sale de la biblioteca descargada.
  useEffect(() => { for (const song of order.added) seedLyrics(client, library, song.songId) })
  const loaded = entries.every((entry) => !entry.song || (client.getQueryState(lyricsKey(entry.song.id))?.status ?? 'pending') !== 'pending')
  useKeptPosition(id, list, loaded || !online)

  function move(from: number, to: number) {
    order.set(moveItem(order.ids, from, to))
    setSaid(`${entryLabel(entries[from]!)}, posición ${to + 1} de ${entries.length}`)
  }

  // Solo lo agregado por la persona se puede quitar desde aquí.
  const removal = (entry: Entry) => (mine.has(entry.id) ? () => order.removeAdded(entry.id) : undefined)

  if (entries.length === 0) return <p className="m-0">El setlist está vacío.</p>
  return (
    <>
      <ViewControls prefs={prefs} onChange={setPrefs} hasChords />
      {order.own && (
        <div className="flex flex-wrap items-center gap-x-3">
          <span className="rounded-full bg-accent-soft px-3 py-0.5 text-sm font-semibold text-accent-soft-text">Tu orden</span>
          <Button variant="quiet" onClick={() => order.set(null)}>Volver al orden del servicio</Button>
        </div>
      )}
      {order.outdated && (
        <Notice tone="warn" icon="alert" role="status">
          <span className="block">El orden del servicio cambió.</span>
          <Button variant="secondary" onClick={() => order.set(null)}>Usar el del servicio</Button>
        </Notice>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="quiet" aria-expanded={moving} onClick={() => setMoving(!moving)}>{moving ? 'Listo' : 'Cambiar mi orden'}</Button>
        <Button variant="quiet" onClick={() => setAdding(true)}><Icon name="plus" width={16} height={16} />Agregar canto</Button>
      </div>
      <AddMySong open={adding} onClose={() => setAdding(false)} onAdd={(song) => { seedLyrics(client, library, song.songId); order.add(song) }} />
      <p role="status" className="sr-only">{said}</p>
      {moving && (
        <div className="grid gap-2">
          <p className="m-0 text-[0.8125rem] text-text-3">Solo cambia en este dispositivo; el orden del servicio queda igual.</p>
          <ol aria-label="Mi orden" className="m-0 list-none rounded-lg bg-surface p-0">
            {entries.map((entry, index) => (
              <li key={entry.id} className="flex items-center gap-1 border-b border-line py-1 pr-1 pl-3 last:border-b-0">
                <span className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{index + 1}. {entryLabel(entry)}</span>
                <Button variant="quiet" icon aria-label={`Subir ${entryLabel(entry)}`} disabled={index === 0} onClick={() => move(index, index - 1)}><Icon name="down" className="rotate-180" /></Button>
                <Button variant="quiet" icon aria-label={`Bajar ${entryLabel(entry)}`} disabled={index === entries.length - 1} onClick={() => move(index, index + 1)}><Icon name="down" /></Button>
              </li>
            ))}
          </ol>
        </div>
      )}
      <div ref={list} className="grid gap-6">
        {entryBlocks(entries).map(({ head, songs }) => {
          if (head.song) return <LiveSong key={head.id} entry={head} prefs={prefs} onRemove={removal(head)} />
          // Un momento con cantos encabeza su bloque: «Ofrenda · 2 cantos».
          const title = songs.length ? `${head.moment} · ${songCount(songs.length)}` : head.moment
          const heading = <div key={head.id} data-entry={head.id} className="rounded-full bg-accent px-5 py-2 text-center text-on-accent"><h2 className="m-0 font-display text-lg font-extrabold">{title}</h2></div>
          if (!songs.length) return heading
          return (
            <section key={head.id} aria-label={title ?? undefined} className="grid gap-6">
              {heading}
              {songs.map((entry) => <LiveSong key={entry.id} entry={entry} prefs={prefs} onRemove={removal(entry)} />)}
            </section>
          )
        })}
      </div>
    </>
  )
}

/** Un canto del servicio: título, tono y sus secciones en el orden de este servicio. */
function LiveSong({ entry, prefs, onRemove }: { entry: Entry; prefs: ViewPrefs; onRemove?: () => void }) {
  const song = entry.song!
  const mine = useSongPreferences().get(song.id)
  const { query, stored, lyrics, online, unusable, hasChords, preferred } = useShownLyrics(song.id, entry.key ?? undefined, 0, mine?.key ?? undefined)
  const key = (preferred ? mine?.key : entry.key) ?? stored?.key
  return (
    <article aria-label={song.title} data-entry={entry.id} className="grid scroll-mt-2 gap-3">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="m-0 font-display text-2xl leading-tight font-extrabold [overflow-wrap:anywhere]">{song.title}</h2>
        {key && <span className="ml-auto flex items-center gap-2 text-sm text-text-2">Tono <b className="grid h-9 w-11 place-items-center rounded-md bg-accent-soft font-display text-base font-extrabold text-accent-soft-text">{key}</b></span>}
        {onRemove && <>
          <span className="rounded-full bg-surface px-3 py-0.5 text-[0.8125rem] font-medium text-text-2">Agregado por ti</span>
          <Button variant="quiet" aria-label={`Quitar ${song.title}`} onClick={onRemove}>Quitar</Button>
        </>}
      </div>
      {stored && <KeyControl songId={song.id} baseKey={stored.key} serviceKey={entry.key} />}
      {!stored && (query.isError
        ? <Notice tone="warn" icon="alert" role="alert">No se pudo cargar la letra.</Notice>
        : <p role="status" className="m-0 text-sm text-text-2">{online ? 'Cargando la letra…' : 'Sin conexión: esta letra no está guardada en el dispositivo.'}</p>)}
      {prefs.chords && hasChords && unusable && <p className="m-0 text-[0.8125rem] text-text-3">{unusable}</p>}
      {lyrics && (lyrics.sections.length === 0
        ? <p className="m-0 text-sm text-text-2">Este canto todavía no tiene letra.</p>
        : <SongSections lyrics={withOrder(lyrics, entry.order)} prefs={prefs} label={`Secciones de ${song.title}`} />)}
    </article>
  )
}
