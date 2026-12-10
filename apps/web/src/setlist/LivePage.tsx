import { useEffect, useRef, useState } from 'react'
import { useIsFetching, useQueryClient } from '@tanstack/react-query'
import { useParams } from 'react-router'
import { Button, Icon, Notice, Sheet, TextSize } from '../ui'
import { cx } from '../ui/cx'
import { ChurchGate, PageHeader } from '../calendar/ChurchGate'
import { key as lyricsKey } from '../lyrics/lyrics-api'
import { useShownLyrics } from '../lyrics/shown-lyrics'
import { KeyControl } from '../lyrics/KeyControl'
import { useSongPreferences } from '../lyrics/song-preferences'
import { SongSections } from '../lyrics/SongSections'
import { useViewPrefs, withOrder, type ViewPrefs } from '../lyrics/view-prefs'
import { useOnline } from '../pwa'
import { seedLyrics, useOfflineLibrary } from '../songs/offline-library'
import { AddMySong } from './AddMySong'
import { keepPlace, useOpenSong, useWakeLock } from './live-screen'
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
    <div className="mx-auto flex min-h-dvh max-w-[480px] sm:max-w-[720px] flex-col">
      <PageHeader title={query.data?.service.title ?? 'Modo en vivo'} backLabel="Volver al setlist" back={`/servicios/${encodeURIComponent(serviceId)}`} />
      <main className="flex flex-1 flex-col">
        {query.isPending && <p role="status" className="m-0 p-4 text-text-2">Cargando el servicio…</p>}
        {query.isError && !query.data && (
          <div className="grid gap-4 p-4">
            <Notice tone="warn" icon="alert" role="alert" title="No se pudo cargar el servicio">Revisa tu conexión e inténtalo de nuevo.</Notice>
            <Button variant="secondary" onClick={() => void query.refetch()}>Reintentar</Button>
          </div>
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
  const [sheet, setSheet] = useState<'songs' | 'tone' | null>(null)
  const [said, setSaid] = useState('')
  const list = useRef<HTMLDivElement>(null)
  // Se vuelve a la posición cuando las letras ya ocupan su lugar; sin red, con lo que haya.
  useIsFetching({ queryKey: ['lyrics'] })
  const client = useQueryClient()
  const online = useOnline()
  // Sin red, la letra de lo agregado sale de la biblioteca descargada.
  useEffect(() => { for (const song of order.added) seedLyrics(client, library, song.songId) })
  const loaded = entries.every((entry) => !entry.song || (client.getQueryState(lyricsKey(entry.song.id))?.status ?? 'pending') !== 'pending')
  const songs = entryBlocks(entries).flatMap(({ head, songs }) => (head.song ? [head] : songs))
  const [currentId, open] = useOpenSong(id, songs.map((entry) => entry.id), list, loaded || !online)
  const at = songs.findIndex((entry) => entry.id === currentId)
  const current = songs[at]

  function move(from: number, to: number) {
    order.set(moveItem(order.ids, from, to))
    setSaid(`${entryLabel(entries[from]!)}, posición ${to + 1} de ${entries.length}`)
  }

  // Solo lo agregado por la persona se puede quitar desde aquí.
  const removal = (entry: Entry) => (mine.has(entry.id) ? () => order.removeAdded(entry.id) : undefined)

  if (entries.length === 0) return <p className="m-0 p-4">El setlist está vacío.</p>

  const song = (entry: Entry) => (
    <LiveSong key={entry.id} entry={entry} prefs={prefs} open={entry.id === currentId} onOpen={() => open(entry.id)}
      next={songs[songs.indexOf(entry) + 1]} onNext={open} onRemove={removal(entry)} />
  )
  const change = (next: Partial<ViewPrefs>) => keepPlace(() => setPrefs(next))
  const tool = 'min-h-touch flex-1 cursor-pointer rounded-full border-0 px-2 text-sm font-bold'
  const pressed = (on: boolean) => cx(tool, on ? 'bg-accent-soft text-accent-soft-text' : 'bg-surface-2 text-text')
  const round = 'grid size-12 flex-none cursor-pointer place-items-center rounded-full border-0 bg-accent text-on-accent disabled:cursor-default disabled:opacity-35'
  return (
    <>
      {/* El aire de abajo deja que hasta el último canto pueda quedar arriba. */}
      <div className="grid flex-1 content-start gap-4 p-4 pb-[60vh]">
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
      <div ref={list} className="grid gap-3">
        {entryBlocks(entries).map(({ head, songs }) => {
          if (head.song) return song(head)
          // Un momento con cantos encabeza su bloque: «Ofrenda · 2 cantos».
          const title = songs.length ? `${head.moment} · ${songCount(songs.length)}` : head.moment
          const heading = <div key={head.id} data-entry={head.id} className="flex items-center gap-3 px-1 pt-3 after:h-0.5 after:flex-1 after:rounded-full after:bg-line"><h2 className="m-0 font-display text-base font-extrabold text-text-2">{title}</h2></div>
          if (!songs.length) return heading
          return (
            <section key={head.id} aria-label={title ?? undefined} className="grid gap-3">
              {heading}
              {songs.map(song)}
            </section>
          )
        })}
      </div>
      </div>
      {current && (
        <nav aria-label="Controles en vivo" className="sticky bottom-0 z-10 grid gap-1.5 rounded-t-lg bg-nav px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))] shadow-3">
          <div className="flex items-center gap-2">
            <button type="button" aria-label="Canto anterior" disabled={at === 0} onClick={() => open(songs[at - 1]!.id)} className={round}><Icon name="right" className="-scale-x-100" /></button>
            <button type="button" aria-label={`Ir a un canto, ahora ${current.song!.title}`} onClick={() => setSheet('songs')} className="min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-text">
              <span className="block text-xs text-text-2">Canto {at + 1} de {songs.length}</span>
              <span className="block truncate font-display text-lg leading-tight font-extrabold">{current.song!.title}</span>
            </button>
            <button type="button" aria-label="Canto siguiente" disabled={at === songs.length - 1} onClick={() => open(songs[at + 1]!.id)} className={round}><Icon name="right" /></button>
          </div>
          <div className="flex gap-1.5">
            <button type="button" aria-pressed={prefs.chords} onClick={() => change({ chords: !prefs.chords })} className={pressed(prefs.chords)}>Acordes</button>
            <button type="button" aria-pressed={prefs.full} onClick={() => change({ full: !prefs.full })} className={pressed(prefs.full)}>Extendida</button>
            <TextSize around={keepPlace} className="flex-1" />
            <button type="button" onClick={() => setSheet('tone')} className={pressed(false)}>Tono</button>
          </div>
        </nav>
      )}
      <Sheet open={sheet === 'songs'} onClose={() => setSheet(null)} title="Ir a un canto">
        <ol className="m-0 grid list-none gap-2 p-0">
          {songs.map((entry, index) => (
            <li key={entry.id}>
              <button type="button" aria-current={entry.id === currentId || undefined} onClick={() => { setSheet(null); open(entry.id) }}
                className={cx('min-h-14 w-full cursor-pointer rounded-lg border-0 px-4 text-left font-display text-lg font-extrabold', entry.id === currentId ? 'bg-accent-soft text-accent-soft-text' : 'bg-surface-2 text-text')}>
                {index + 1}. {entry.song!.title}
              </button>
            </li>
          ))}
        </ol>
      </Sheet>
      <Sheet open={sheet === 'tone'} onClose={() => setSheet(null)} title={current?.song!.title ?? 'Tono'}>
        {current && <Tone entry={current} />}
      </Sheet>
    </>
  )
}

function Tone({ entry }: { entry: Entry }) {
  const song = entry.song!
  const { stored } = useShownLyrics(song.id, entry.key ?? undefined)
  if (!stored) return <p className="m-0 text-sm text-text-2">La letra todavía no está disponible.</p>
  return <KeyControl songId={song.id} baseKey={stored.key} serviceKey={entry.key} expanded />
}

/** Un canto del servicio: título, tono y, si está abierto, sus secciones en el orden de este servicio. */
function LiveSong({ entry, prefs, open, onOpen, next, onNext, onRemove }: {
  entry: Entry; prefs: ViewPrefs; open: boolean; onOpen: () => void; next?: Entry; onNext: (id: string) => void; onRemove?: () => void
}) {
  const song = entry.song!
  const mine = useSongPreferences().get(song.id)
  const { query, stored, lyrics, online, unusable, hasChords, preferred } = useShownLyrics(song.id, entry.key ?? undefined, 0, mine?.key ?? undefined)
  const key = (preferred ? mine?.key : entry.key) ?? stored?.key
  return (
    <article aria-label={song.title} data-entry={entry.id} data-open={open || undefined} className="grid scroll-mt-0 gap-3">
      {/* Abierto es solo una línea que se queda arriba: la barra de abajo ya dice en qué canto va. */}
      <div className={cx('flex items-center gap-3', open ? 'sticky top-0 z-[5] -mx-4 border-b border-line bg-bg px-5' : 'rounded-lg bg-surface py-1 pr-3 pl-4')}>
        <h2 className="m-0 min-w-0 flex-1">
          <button type="button" aria-expanded={open} onClick={onOpen}
            className={cx('min-h-touch w-full cursor-pointer border-0 bg-transparent p-0 text-left font-display leading-tight font-extrabold text-text [overflow-wrap:anywhere]', open ? 'text-base' : 'text-xl')}>
            {song.title}
          </button>
        </h2>
        {key && <b className={cx('font-display text-base font-extrabold', open ? 'text-accent' : 'grid h-9 w-11 flex-none place-items-center rounded-md bg-accent-soft text-accent-soft-text')}>{key}</b>}
      </div>
      {onRemove && (
        <div className="flex items-center gap-3">
          <span className="rounded-full bg-surface px-3 py-0.5 text-[0.8125rem] font-medium text-text-2">Agregado por ti</span>
          <Button variant="quiet" aria-label={`Quitar ${song.title}`} onClick={onRemove}>Quitar</Button>
        </div>
      )}
      {/* Cerrado solo se esconde: la letra se sigue cargando y queda lista para tocar sin red. */}
      <div hidden={!open} className="grid gap-3 [&[hidden]]:hidden">
        {mine?.note && <p className="m-0 text-sm text-text-2">{`Nota: ${mine.note}`}</p>}
        {!stored && (query.isError
          ? <Notice tone="warn" icon="alert" role="alert">No se pudo cargar la letra.</Notice>
          : <p role="status" className="m-0 text-sm text-text-2">{online ? 'Cargando la letra…' : 'Sin conexión: esta letra no está guardada en el dispositivo.'}</p>)}
        {prefs.chords && hasChords && unusable && <p className="m-0 text-[0.8125rem] text-text-3">{unusable}</p>}
        {lyrics && (lyrics.sections.length === 0
          ? <p className="m-0 text-sm text-text-2">Este canto todavía no tiene letra.</p>
          : <SongSections lyrics={withOrder(lyrics, entry.order)} prefs={prefs} label={`Secciones de ${song.title}`} />)}
        {next && (
          <button type="button" onClick={() => onNext(next.id)} className="min-h-14 cursor-pointer rounded-lg border-0 bg-accent-soft px-4 font-bold text-accent-soft-text">
            Sigue: {next.song!.title}
          </button>
        )}
      </div>
    </article>
  )
}
