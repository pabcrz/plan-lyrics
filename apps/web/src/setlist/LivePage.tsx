import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useParams } from 'react-router'
import { Button, Icon, Notice, Sheet, Switch, TextSize, useCloseRequest } from '../ui'
import { cx } from '../ui/cx'
import { useSwipe } from '../ui/use-swipe'
import { ChurchGate, PageHeader } from '../calendar/ChurchGate'
import { longDayTitle, specialName } from '../calendar/service-title'
import { useShownLyrics } from '../lyrics/shown-lyrics'
import { KeyControl, NoteControl } from '../lyrics/KeyControl'
import { useSongPreferences } from '../lyrics/song-preferences'
import { semitonesBetween } from '../lyrics/chords'
import { sameMode } from '../lyrics/transpose'
import { SongSections } from '../lyrics/SongSections'
import { useViewPrefs, withOrder, type ViewPrefs } from '../lyrics/view-prefs'
import { seedLyrics, useOfflineLibrary } from '../songs/offline-library'
import { AddMySong } from './AddMySong'
import { MetronomePanel, useMetronome } from './MetronomePanel'
import { keepPlace, useOpenSong, useWakeLock } from './live-screen'
import { useMyOrder } from './my-order'
import { moveItem, useDragReorder, type Rect } from './reorder'
import { entryBlocks, entryLabel, songCount, useSetlist, type Entry, type Setlist } from './setlist-api'

export function LivePage() {
  return <ChurchGate>{() => <Screen />}</ChurchGate>
}

/** Modo en vivo: un canto por pantalla, con el setlist a un toque. Lo ve quien ve el setlist. */
function Screen() {
  const { serviceId = '' } = useParams()
  const query = useSetlist(serviceId)
  useWakeLock()
  // Modo lectura: sin barras, solo la letra. Se entra y se sale tocando la letra.
  const [reading, setReading] = useState(false)
  const service = query.data?.service
  // Sin tema ni personas: es la pantalla de quienes tocan.
  const title = service ? specialName(service.title) || longDayTitle(service.date) : 'Modo en vivo'
  return (
    <div className="mx-auto flex min-h-dvh max-w-[480px] sm:max-w-[720px] flex-col">
      {!reading && <PageHeader title={title} backLabel="Volver al setlist" back={`/servicios/${encodeURIComponent(serviceId)}`} />}
      <main className="flex flex-1 flex-col">
        {query.isPending && <p role="status" className="m-0 p-4 text-text-2">Cargando el servicio…</p>}
        {query.isError && !query.data && (
          <div className="grid gap-4 p-4">
            <Notice tone="warn" icon="alert" role="alert" title="No se pudo cargar el servicio">Revisa tu conexión e inténtalo de nuevo.</Notice>
            <Button variant="secondary" onClick={() => void query.refetch()}>Reintentar</Button>
          </div>
        )}
        {query.data && <Songs key={serviceId} setlist={query.data} reading={reading} onReading={setReading} />}
      </main>
    </div>
  )
}

function Songs({ setlist, reading: wantsReading, onReading }: { setlist: Setlist; reading: boolean; onReading: (reading: boolean) => void }) {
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
  const [sheet, setSheet] = useState<'songs' | null>(null)
  const [settings, setSettings] = useState(false)
  const [said, setSaid] = useState('')
  const client = useQueryClient()
  // Sin red, la letra de lo agregado sale de la biblioteca descargada.
  useEffect(() => { for (const song of order.added) seedLyrics(client, library, song.songId) })
  const songs = entryBlocks(entries).flatMap(({ head, songs }) => (head.song ? [head] : songs))
  const [currentId, open] = useOpenSong(id, songs.map((entry) => entry.id))
  const at = songs.findIndex((entry) => entry.id === currentId)
  const current = songs[at]
  const next = songs[at + 1]
  const previous = songs[at - 1]
  // El metrónomo es temporal y de mano: no suena solo, y al cambiar de canto se detiene y vuelve al tempo de la biblioteca.
  const metronome = useMetronome(current?.song?.bpm)
  const [metro, setMetro] = useState(false)
  const toggleMetro = () => { if (metro) metronome.reset(); setMetro(!metro) }
  const swipe = useSwipe(next && (() => open(next.id)), previous && (() => open(previous.id)))
  // Sin cantos no hay letra que leer: se muestra el setlist con sus controles.
  const reading = wantsReading && Boolean(current)
  // Si el último canto se quita en modo lectura, el encabezado vuelve: sin él no habría cómo salir con el dedo.
  useEffect(() => { if (wantsReading && !current) onReading(false) }, [wantsReading, current, onReading])
  useEffect(() => {
    if (!reading) return
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onReading(false) }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [reading, onReading])
  /** Tocar la letra oculta o muestra los controles; un botón, un enlace o seleccionar texto no cuentan como toque. */
  function tapLyrics(event: React.MouseEvent) {
    if (!current || (event.target as HTMLElement).closest('button, a, input, select, textarea, [role="dialog"], [role="switch"]')) return
    if (window.getSelection()?.toString()) return
    onReading(!reading)
  }

  function move(from: number, to: number) {
    order.set(moveItem(order.ids, from, to))
    setSaid(`${entryLabel(entries[from]!)}, posición ${to + 1} de ${entries.length}`)
  }

  // Solo lo agregado por la persona se puede quitar desde aquí.
  const removal = (entry: Entry) => (mine.has(entry.id) ? () => order.removeAdded(entry.id) : undefined)

  if (entries.length === 0) return <p className="m-0 p-4">El setlist está vacío.</p>

  const change = (next: Partial<ViewPrefs>) => keepPlace(() => setPrefs(next))
  const round = 'grid size-12 flex-none cursor-pointer place-items-center rounded-full border-0 bg-accent text-on-accent disabled:cursor-default disabled:opacity-35'
  const row = (entry: Entry) => (
    <button key={entry.id} data-row type="button" aria-current={entry.id === currentId || undefined} onClick={() => { setSheet(null); open(entry.id) }}
      className={cx('min-h-14 w-full cursor-pointer rounded-lg border-0 px-4 text-left font-display text-lg font-extrabold', entry.id === currentId ? 'bg-accent-soft text-accent-soft-text' : 'bg-surface-2 text-text')}>
      {songs.indexOf(entry) + 1}. {entry.song!.title}
    </button>
  )
  // El setlist completo: elegir un canto, cambiar mi orden o agregar uno.
  const setlistPanel = (
    <div className="grid gap-3">
      {order.own && (
        <div className="flex flex-wrap items-center gap-x-3">
          <span className="rounded-full bg-accent-soft px-3 py-0.5 text-sm font-semibold text-accent-soft-text">Tu orden</span>
          <Button variant="quiet" onClick={() => order.set(null)}>Volver al orden del servicio</Button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="quiet" aria-expanded={moving} onClick={() => setMoving(!moving)}>{moving ? 'Listo' : 'Cambiar mi orden'}</Button>
        <Button variant="quiet" onClick={() => { setSheet(null); setAdding(true) }}><Icon name="plus" width={16} height={16} />Agregar canto</Button>
      </div>
      <p role="status" className="sr-only">{said}</p>
      {moving ? (
        <div className="grid gap-2">
          <p className="m-0 text-[0.8125rem] text-text-3">Solo cambia en este dispositivo; el orden del servicio queda igual.</p>
          <MyOrder entries={entries} onMove={move} />
        </div>
      ) : (
        <div className="grid gap-2">
          {entryBlocks(entries).map(({ head, songs }) => {
            if (head.song) return row(head)
            // Un momento con cantos encabeza su bloque: «Ofrenda · 2 cantos».
            const title = songs.length ? `${head.moment} · ${songCount(songs.length)}` : head.moment
            const heading = <div key={head.id} className="flex items-center gap-3 px-1 pt-3 after:h-0.5 after:flex-1 after:rounded-full after:bg-line"><h3 data-row className="m-0 font-display text-base font-extrabold text-text-2">{title}</h3></div>
            if (!songs.length) return heading
            return (
              <section key={head.id} aria-label={title ?? undefined} className="grid gap-2">
                {heading}
                {songs.map(row)}
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
  return (
    <>
      {/* El aire de abajo evita que el botón de ajustes tape el final de la letra. */}
      {/* El toque es un atajo de puntero; con teclado se sale con Escape y se entra desde Ajustes. */}
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
      <div className={cx('grid flex-1 content-start gap-2 px-3 pt-2', reading ? 'pb-6' : 'pb-20')} onClick={tapLyrics} {...swipe}>
        {order.outdated && (
          <Notice tone="warn" icon="alert" role="status">
            <span className="block">El orden del servicio cambió.</span>
            <Button variant="secondary" onClick={() => order.set(null)}>Usar el del servicio</Button>
          </Notice>
        )}
        {/* Todos quedan montados: así cada letra se carga y se puede tocar sin red. Sin cantos, se muestra el setlist. */}
        {current ? songs.map((entry) => <LiveSong key={entry.id} entry={entry} prefs={prefs} open={entry.id === currentId} reading={reading} onRemove={removal(entry)} />) : setlistPanel}
      </div>
      <AddMySong open={adding} onClose={() => { setAdding(false); setSheet('songs') }} onAdd={(song) => { seedLyrics(client, library, song.songId); order.add(song) }} />
      {current && !reading && (
        <nav aria-label="Controles en vivo" className="sticky bottom-0 z-10 rounded-t-lg bg-nav px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))] shadow-3">
          <SettingsPopup open={settings} onOpenChange={setSettings}>
            {/* El tono va primero; sin acordes a la vista no hay qué transponer. */}
            {prefs.chords && <Tone key={current.id} entry={current} />}
            <Switch label="Acordes" checked={prefs.chords} onCheckedChange={(chords) => change({ chords })} />
            <Switch label="Letra extendida" description="La canción completa, con cada repetición." checked={prefs.full} onCheckedChange={(full) => change({ full })} />
            <div className="flex items-center justify-between gap-3 text-[0.9375rem] font-semibold">Tamaño de la letra<TextSize around={keepPlace} className="w-32" /></div>
            <NoteControl key={`nota-${current.id}`} songId={current.song!.id} />
            <Button variant="quiet" block onClick={() => { setSettings(false); onReading(true) }}>Ocultar controles · o toca la letra</Button>
          </SettingsPopup>
          {metro && metronome.bpm !== null && <div className="pb-2"><MetronomePanel metronome={metronome} label={current.song!.title} /></div>}
          <div className="flex items-center gap-2">
            <button type="button" aria-label="Canto anterior" disabled={at === 0} onClick={() => open(songs[at - 1]!.id)} className={round}><Icon name="right" className="-scale-x-100" /></button>
            <button type="button" aria-label={`Ir a un canto, ahora ${current.song!.title}`} onClick={() => setSheet('songs')} className="min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-center text-text">
              <span className="block text-xs text-text-2">Canto {at + 1} de {songs.length} · Ver lista</span>
              {/* El tono va pegado al título y el conjunto queda centrado entre los dos botones. */}
              <span className="flex items-center justify-center gap-2">
                <span className="truncate font-display text-lg leading-tight font-extrabold">{current.song!.title}</span>
                <KeyBadge entry={current} />
              </span>
            </button>
            <button type="button" aria-label={metronome.bpm === null ? 'Metrónomo, sin BPM' : 'Metrónomo'} aria-expanded={metronome.bpm === null ? undefined : metro} disabled={metronome.bpm === null} onClick={toggleMetro}
              className="grid size-11 flex-none cursor-pointer place-items-center rounded-full border border-line-strong bg-surface text-text disabled:cursor-default disabled:opacity-35"><Icon name="clock" width={20} height={20} /></button>
            <button type="button" aria-label="Canto siguiente" disabled={at === songs.length - 1} onClick={() => open(songs[at + 1]!.id)} className={round}><Icon name="right" /></button>
          </div>
        </nav>
      )}
      {reading && metronome.running && (
        <button type="button" onClick={metronome.stop} className="fixed right-4 bottom-4 z-20 min-h-touch-lg cursor-pointer rounded-full border-0 bg-accent px-5 font-bold text-on-accent shadow-3">Detener metrónomo</button>
      )}
      <Sheet open={sheet === 'songs'} onClose={() => { setSheet(null); setMoving(false) }} title="Ir a un canto">
        {setlistPanel}
      </Sheet>
    </>
  )
}

/** Mi orden: se cambia arrastrando cada fila desde su asa (o con las flechas del teclado). */
function MyOrder({ entries, onMove }: { entries: Entry[]; onMove: (from: number, to: number) => void }) {
  const list = useRef<HTMLOListElement>(null)
  const focusAfter = useRef<string | null>(null)
  const { drag, gripProps, rowStyle } = useDragReorder({
    count: entries.length,
    rowRects: () => Array.from(list.current!.children, (row): Rect => {
      const box = row.getBoundingClientRect()
      return { top: box.top + window.scrollY, height: box.height }
    }),
    scroller: () => list.current?.closest<HTMLElement>('[role="dialog"]') ?? null,
    onMove(from, to) {
      focusAfter.current = entries[from]!.id
      onMove(from, to)
    },
  })
  // La fila movida cambia de lugar en el DOM: el foco vuelve a su asa.
  useEffect(() => {
    if (!focusAfter.current) return
    list.current?.querySelector<HTMLElement>(`[data-grip="${CSS.escape(focusAfter.current)}"]`)?.focus()
    focusAfter.current = null
  })
  return (
    <ol ref={list} aria-label="Mi orden" className="m-0 grid list-none gap-2 p-0">
      {entries.map((entry, index) => (
        <li key={entry.id} style={rowStyle(index)}
          className={cx('relative flex min-h-14 items-center gap-2 rounded-lg py-1 pr-1 pl-4 transition-transform duration-(--t-fast) ease-out', drag?.from === index ? 'z-10 bg-accent-soft shadow-2' : 'bg-surface-2')}>
          <span className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{index + 1}. {entryLabel(entry)}</span>
          <button type="button" data-grip={entry.id} {...gripProps(index)}
            aria-label={`Mover ${entryLabel(entry)}. Posición ${index + 1} de ${entries.length}. Usa las flechas arriba y abajo.`}
            className="grid size-12 flex-none cursor-grab touch-none place-items-center rounded-md border-0 bg-transparent text-text-2">
            <Icon name="grip" />
          </button>
        </li>
      ))}
    </ol>
  )
}

/** Botón flotante «Ajustes»: despliega sus opciones sobre la letra, que se sigue viendo mientras se ajusta. */
function SettingsPopup({ open, onOpenChange, children }: { open: boolean; onOpenChange: (open: boolean) => void; children: React.ReactNode }) {
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const close = () => { onOpenChange(false); button.current?.focus() }
  useCloseRequest(open, close)
  useEffect(() => {
    if (!open) return
    panel.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onOpenChange(false)
      button.current?.focus()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, onOpenChange])
  return (
    <>
      {open && <div data-testid="settings-backdrop" role="presentation" className="fixed inset-0 z-10" onClick={close} />}
      <div className="absolute right-3 bottom-full z-20 mb-3 flex flex-col items-end gap-2">
        {open && (
          <div ref={panel} role="dialog" aria-label="Ajustes" tabIndex={-1}
            className="grid max-h-[65dvh] w-[min(21rem,calc(100vw-1.5rem))] divide-y divide-line overflow-y-auto overscroll-contain rounded-lg bg-surface px-4 py-1 shadow-3 outline-none [&>*]:py-3">
            {children}
          </div>
        )}
        <button ref={button} type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => onOpenChange(!open)}
          className="min-h-touch cursor-pointer rounded-full border-0 bg-accent-soft px-5 font-display text-base font-extrabold text-accent-soft-text shadow-3">Ajustes</button>
      </div>
    </>
  )
}

function Tone({ entry }: { entry: Entry }) {
  const song = entry.song!
  const { stored } = useShownLyrics(song.id, entry.key ?? undefined)
  if (!stored) return <p className="m-0 text-sm text-text-2">La letra todavía no está disponible.</p>
  return <KeyControl songId={song.id} baseKey={stored.key} serviceKey={entry.key} expanded />
}

/** Lo que se lee de un canto en vivo: su letra, el tono en que se toca y dónde va el capo. */
function useLiveSong(entry: Entry) {
  const song = entry.song!
  const mine = useSongPreferences().get(song.id)
  const shown = useShownLyrics(song.id, entry.key ?? undefined, 0, mine?.key ?? undefined)
  const { stored, preferred } = shown
  const key = (preferred ? mine?.key : entry.key) ?? stored?.key
  // Quien toca en otro tono (guitarra con capo) necesita saber en cuál debe sonar.
  const sounds = entry.key && stored?.key && sameMode(stored.key, entry.key) ? entry.key : stored?.key
  const capo = preferred && sounds ? (semitonesBetween(mine!.key!, sounds)! + 12) % 12 : 0
  return { ...shown, mine, key, sounds, capo }
}

/** El tono del canto, junto a los controles: así no ocupa una tarjeta arriba de la letra. */
function KeyBadge({ entry }: { entry: Entry }) {
  const { key } = useLiveSong(entry)
  return key ? <b aria-label={`Tono ${key}`} className="grid h-7 min-w-9 flex-none place-items-center rounded-md bg-accent-soft px-1 font-display text-sm font-extrabold text-accent-soft-text"><span aria-hidden>{key}</span></b> : null
}

/** Un canto del servicio: sus secciones en el orden de este servicio. Solo se ve el abierto; el título y el tono están en la barra de abajo. */
function LiveSong({ entry, prefs, open, reading, onRemove }: {
  entry: Entry; prefs: ViewPrefs; open: boolean; reading: boolean; onRemove?: () => void
}) {
  const song = entry.song!
  const { query, stored, lyrics, online, unusable, hasChords, mine, sounds, capo } = useLiveSong(entry)
  return (
    <article aria-label={song.title} data-open={open || undefined} hidden={!open} className="grid gap-2 [&[hidden]]:hidden">
      {/* En modo lectura las barras no están: el título aparece aquí, con su tono. */}
      {reading
        ? (
          <div className="flex items-center gap-2 px-1">
            <h2 className="m-0 min-w-0 truncate font-display text-xl leading-tight font-extrabold">{song.title}</h2>
            <KeyBadge entry={entry} />
          </div>
        )
        : <h2 className="sr-only">{song.title}</h2>}
      {/* Más allá del séptimo traste no es un capo práctico: solo se dice el tono. */}
      {capo > 0 && <p className="m-0 px-1 text-[0.8125rem] font-semibold text-text-2">{`Suena en ${sounds}${capo <= 7 ? ` · Capo ${capo}` : ''}`}</p>}
      {onRemove && (
        <div className="flex items-center gap-3">
          <span className="rounded-full bg-surface px-3 py-0.5 text-[0.8125rem] font-medium text-text-2">Agregado por ti</span>
          <Button variant="quiet" aria-label={`Quitar ${song.title}`} onClick={onRemove}>Quitar</Button>
        </div>
      )}
      <div className="grid gap-2">
        {mine?.note && <p className="m-0 text-sm text-text-2">{`Nota: ${mine.note}`}</p>}
        {!stored && (query.isError
          ? <Notice tone="warn" icon="alert" role="alert">No se pudo cargar la letra.</Notice>
          : <p role="status" className="m-0 text-sm text-text-2">{online ? 'Cargando la letra…' : 'Sin conexión: esta letra no está guardada en el dispositivo.'}</p>)}
        {prefs.chords && hasChords && unusable && <p className="m-0 text-[0.8125rem] text-text-3">{unusable}</p>}
        {lyrics && (lyrics.sections.length === 0
          ? <p className="m-0 text-sm text-text-2">Este canto todavía no tiene letra.</p>
          : <SongSections lyrics={withOrder(lyrics, entry.order)} prefs={prefs} label={`Secciones de ${song.title}`} dense />)}
      </div>
    </article>
  )
}
