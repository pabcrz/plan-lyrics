import { ToVersion } from './SongVersion'
import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { Button, Icon, Notice, Sheet, showToast } from '../ui'
import { useGoBack } from '../calendar/go-back'
import { EditHeader, saveFailureText } from './LyricsEditPage'
import { useTransposeSong } from './lyrics-api'
import { ApiError } from '../calendar/api'
import { playingKeys, useShownLyrics } from './shown-lyrics'
import { useChurchFromNotice } from '../calendar/church-from-notice'
import { KeyControl, NoteControl } from './KeyControl'
import { useSongPreferences } from './song-preferences'
import { navState, type Lyrics } from './lyrics-model'
import { FloatingMetronome } from '../setlist/MetronomePanel'
import { referenceOrigin, useSaveEntryKey } from '../setlist/setlist-api'
import { SongSections, ViewControls } from './SongSections'
import { useViewPrefs, withOrder } from './view-prefs'
import { semitonesBetween } from './chords'

/** Si «Tono y vista» está abierto: la persona lo deja como prefiere en su dispositivo; de inicio va plegado. */
const TOOLS_KEY = 'plan-lyrics.lyrics-tools'

/** Cabecera común de la vista y la edición: estado de publicación y título de la canción. */
export function LyricsHeader({ title, lyrics, meta }: { title?: string; lyrics?: Pick<Lyrics, 'published'>; meta?: { author?: string; baseKey?: string | null; bpm?: number | null } }) {
  const shown = meta && (meta.author || meta.baseKey || meta.bpm != null)
  return (
    <div className="px-4 pt-3 pb-4">
      {lyrics && (
        lyrics.published
          ? <span className="inline-flex min-h-7 items-center gap-1.5 rounded-full border border-pub-bd bg-pub-bg py-0 pr-3 pl-2 text-[0.8125rem] font-medium text-pub-fg"><Icon name="check" width={14} height={14} />Publicada</span>
          : <span className="inline-flex min-h-7 items-center gap-1.5 rounded-full border border-dashed border-line-strong bg-draft-bg py-0 pr-3 pl-2 text-[0.8125rem] font-medium text-draft-fg"><Icon name="dash" width={14} height={14} />Sin publicar</span>
      )}
      <h1 className="mt-3 mb-1.5 font-display text-[1.75rem] leading-tight font-extrabold [overflow-wrap:anywhere]">{title ?? 'Letra de la canción'}</h1>
      {/* Autor, tono base y BPM, solo lo que la canción tiene; el tono base se ve aunque no haya acordes. */}
      {shown && (
        <p data-testid="song-meta" className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.9375rem] text-text-2">
          {meta.author && <span>{meta.author}</span>}
          {meta.baseKey && <span className="grid h-9 w-11 place-items-center rounded-md bg-accent-soft font-display text-base font-extrabold text-accent-soft-text">{meta.baseKey}</span>}
          {meta.bpm != null && <span className="grid h-9 place-items-center rounded-md bg-surface-2 px-2.5 font-display text-base font-extrabold tabular-nums">{meta.bpm} BPM</span>}
        </p>
      )}
    </div>
  )
}

/** Los enlaces de referencia para ensayar, abribles de un toque: el del servicio (si lo hay) reemplaza a los de la canción. */
function ReferenceLinks({ links }: { links: string[] }) {
  const found = links.flatMap((url) => { const origin = referenceOrigin(url); return origin ? [{ url, origin }] : [] })
  if (found.length === 0) return null
  return (
    <div className="mx-4 mb-3 flex gap-2">
      {found.map(({ url, origin }) => (
        <a key={url} href={url} target="_blank" rel="noopener noreferrer" aria-label={`Escuchar en ${origin}`}
          className="inline-flex min-h-touch min-w-0 flex-1 items-center justify-center gap-2 rounded-lg bg-accent-soft px-3 font-semibold text-accent-soft-text no-underline hover:underline">
          <Icon name="link" width={16} height={16} className="flex-none" /><span className="truncate">{origin}</span>
        </a>
      ))}
    </div>
  )
}

/** Mensaje de un fallo al cargar la letra; el servidor decide siempre quién la ve. */
export function LyricsLoadFailure({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const status = error instanceof ApiError ? error.status : 0
  if (status === 403) return <Notice tone="warn" icon="lock" title="Tu cuenta no tiene acceso a las letras">Las letras son de la biblioteca compartida y las ve quien pertenece a una iglesia. Pide acceso a quien la administra.</Notice>
  if (status === 404) return <Notice title="No encontramos esta canción">Ya no existe en la biblioteca o el enlace no es válido.</Notice>
  return (
    <>
      <Notice tone="warn" icon="alert" role="alert" title="No se pudo cargar la letra">Revisa tu conexión e inténtalo de nuevo.</Notice>
      <Button variant="secondary" onClick={onRetry}>Reintentar</Button>
    </>
  )
}

/** Una sola fila para mover el tono: bajar, el tono que se ve y subir. Cada toque es medio tono y nada se guarda. */
function KeyBar({ base, now, serviceKey, offset, onOffset, note, onlyYours, onKeep, keepLabel }: {
  base: string | null; now: string | null; serviceKey?: string; offset: number; onOffset: (value: number) => void; note?: string; onlyYours?: boolean; onKeep?: () => void; keepLabel: string
}) {
  const step = (by: 1 | -1, label: string, icon: 'plus' | 'minus') => (
    <button type="button" aria-label={label} disabled={Math.abs(offset + by) > 11} onClick={() => onOffset(offset + by)}
      className="grid size-14 cursor-pointer place-items-center rounded-full border-0 bg-accent text-on-accent hover:bg-accent-hover active:translate-y-px disabled:cursor-not-allowed disabled:opacity-40">
      <Icon name={icon} />
    </button>
  )
  // Lo que se muestra junto a «Base» es la distancia al tono base (de −6 a +6), no lo que se movió desde el tono del servicio:
  // en el tono base no hay nada que mostrar. Sin tono base o de otro modo, vale lo movido a mano.
  const distance = base && now ? semitonesBetween(base, now) : null
  const shift = distance === null ? offset : distance > 6 ? distance - 12 : distance
  return (
    <div role="group" aria-label="Tonalidad" className="mx-4 mb-3 grid gap-1 rounded-lg bg-surface p-3">
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3">
        {step(-1, 'Medio tono abajo', 'minus')}
        <div className="grid justify-items-center leading-tight">
          <span className="text-[0.8125rem] text-text-2">Ahora <b className="block text-center font-display text-3xl leading-none font-extrabold text-text">{now ?? '–'}</b></span>
          <span className="text-[0.8125rem] text-text-3">
            Base {base ?? 'sin definir'}
            <output aria-label="Transposición manual" className={shift === 0 ? 'sr-only' : 'ml-2 font-semibold text-accent'}>{shift > 0 ? `+${shift}` : shift}</output>
          </span>
        </div>
        {step(1, 'Medio tono arriba', 'plus')}
      </div>
      {onKeep && <Button variant="secondary" onClick={onKeep}>{keepLabel}</Button>}
      {offset !== 0 && <Button variant="quiet" onClick={() => onOffset(0)}>{serviceKey ? 'Volver al tono del servicio' : 'Volver al tono base'}</Button>}
      {(offset !== 0 || note || serviceKey) && (
        <p className="m-0 text-center text-[0.8125rem] text-text-3">
          {offset !== 0 ? (onlyYours ? 'Solo en tu pantalla. No se puede guardar porque tocas en un tono distinto del que suena.' : 'Solo en tu pantalla; no se guarda.') : note ?? 'Tono de este servicio.'}
        </p>
      )}
    </div>
  )
}

/** Letra de una canción por secciones, con sus acordes si los tiene; la ve cualquier integrante de una iglesia. */
export function LyricsPage() {
  useChurchFromNotice()
  const { songId = '' } = useParams()
  const navigate = useNavigate()
  const goBack = useGoBack()
  const { title, back = '/canciones', key: openedKey, order, link, serviceId, entryId, canEditService } = navState(useLocation().state)
  // El tono del servicio guardado desde aquí vale de inmediato, sin esperar a volver al servicio.
  const [savedKey, setSavedKey] = useState<string>()
  const serviceKey = savedKey ?? openedKey
  const saveEntryKey = useSaveEntryKey()
  const [offset, setOffset] = useState(0)
  // Para ensayar manda la letra: el tono, la nota y la vista están a un toque, plegados.
  const [tools, setTools] = useState(() => localStorage.getItem(TOOLS_KEY) === 'open')
  const toggleTools = () => { localStorage.setItem(TOOLS_KEY, tools ? 'closed' : 'open'); setTools(!tools) }
  const [prefs, setPrefs] = useViewPrefs()
  const mine = useSongPreferences().get(songId)
  const { query, stored, lyrics, service, hasChords, unusable } = useShownLyrics(songId, serviceKey, offset, mine?.key ?? undefined)
  const { sounds, plays, capo } = playingKeys(stored?.key, serviceKey, mine?.key)
  const ordered = lyrics && withOrder(lyrics, order)
  // Quien edita puede dejar como base el tono al que movió la letra: ahí sí se reescriben los acordes, para todos.
  const transposeSong = useTransposeSong(songId)
  const [keeping, setKeeping] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState('')
  // Lo movido se puede dejar en el tono base (quien edita la biblioteca) y, desde un servicio, solo en ese servicio (quien edita el servicio).
  // Si tocas en un tono distinto del que suena, lo que mueves es cómo lo tocas tú, no cómo suena: eso no se guarda ni en el servicio ni en la base.
  const shownKey = offset !== 0 && plays === sounds ? lyrics?.key ?? null : null
  const canBase = Boolean(shownKey && stored?.canEdit && stored.key && shownKey !== stored.key)
  const canService = Boolean(shownKey && serviceId && entryId && canEditService && shownKey !== (serviceKey ?? stored?.key))
  const movable = canBase || canService ? shownKey : null
  const onlyYours = offset !== 0 && plays !== sounds && Boolean(stored?.canEdit || canEditService)
  async function keepForService(toKey: string) {
    setSending(true)
    setFailure('')
    try {
      await saveEntryKey(serviceId!, entryId!, toKey)
      setSavedKey(toKey)
      setOffset(0)
      showToast(`Tono de este servicio guardado en ${toKey}`)
    } catch (caught) {
      setFailure(saveFailureText(caught))
    }
    setKeeping(null)
    setSending(false)
  }
  async function keep(toKey: string) {
    setSending(true)
    setFailure('')
    try {
      const saved = await transposeSong(toKey)
      setOffset(0)
      showToast(`Tono base guardado en ${toKey}`)
      if (saved.songId) void navigate(`/canciones/${encodeURIComponent(saved.songId)}/letra`, { replace: true })
    } catch (caught) {
      setFailure(saveFailureText(caught))
    }
    setKeeping(null)
    setSending(false)
  }

  if (stored?.replacedBy) return <ToVersion id={stored.replacedBy} screen="letra" />

  return (
    <div className="mx-auto flex min-h-dvh max-w-[480px] sm:max-w-[720px] flex-col">
      {/* Atrás regresa a donde se abrió la letra, sin apilar otra pantalla. */}
      <EditHeader title="Letra" onBack={() => goBack(back)}
        action={stored?.canEdit ? <Button variant="quiet" aria-label="Editar canción" onClick={() => void navigate(`/canciones/${encodeURIComponent(songId)}/editar`)}>Editar</Button> : undefined} />
      <main className="flex-1 pb-24">
        {query.isPending && <p role="status" className="m-0 p-4 text-text-2">Cargando la letra…</p>}
        {query.isError && !stored && <div className="grid gap-4 p-4"><LyricsLoadFailure error={query.error} onRetry={() => void query.refetch()} /></div>}
        {lyrics && stored && (
          <>
            <LyricsHeader title={title ?? lyrics.title} lyrics={lyrics} meta={{ author: lyrics.author, baseKey: stored.key, bpm: lyrics.bpm }} />
            <ReferenceLinks links={link ? [link] : lyrics.links ?? []} />
            <div className="mx-4 mb-3">
              <button type="button" aria-expanded={tools} onClick={toggleTools}
                className="flex min-h-touch w-full cursor-pointer items-center gap-2 rounded-lg border-0 bg-surface px-4 text-left font-semibold text-text">
                <span className="flex-1">Tono y vista</span>
                {/* Más allá del séptimo traste no es un capo práctico: solo se dice el tono. */}
                {sounds && <span className="text-[0.9375rem] font-semibold text-accent-soft-text">{`Suena en ${sounds}${capo > 0 && capo <= 7 ? ` · Capo ${capo}` : ''}`}</span>}
                <Icon name="down" className={tools ? 'flex-none rotate-180 text-text-3' : 'flex-none text-text-3'} />
              </button>
            </div>
            {tools && (
              <div className="mx-4 mb-3 grid gap-2">
                <KeyControl songId={songId} baseKey={stored.key} serviceKey={serviceKey} />
                <NoteControl songId={songId} />
              </div>
            )}
            {tools && hasChords && prefs.chords && <KeyBar base={stored.key} now={lyrics.key} serviceKey={service ? serviceKey : undefined} offset={offset} onOffset={setOffset} note={unusable} onlyYours={onlyYours} onKeep={movable ? () => setKeeping(movable) : undefined} keepLabel={canService ? 'Guardar este tono' : 'Guardar como tono base'} />}
            {failure && <div className="mx-4 mb-3"><Notice tone="warn" icon="alert" role="alert">{failure}</Notice></div>}
            {lyrics.sections.length === 0 ? (
              <div className="mx-4 mb-4 grid justify-items-center gap-2 rounded-lg bg-surface px-4 py-8 text-center">
                <span className="mb-1 grid size-14 place-items-center rounded-full bg-accent-soft text-accent-soft-text"><Icon name="music" width={26} height={26} /></span>
                <h2 className="m-0 font-display text-xl font-extrabold">Esta canción aún no tiene letra</h2>
                <p className="m-0 text-sm text-text-2">{lyrics.canEdit ? 'Escríbela por secciones: intro, estrofas, coro, puente y cierre.' : 'Quien edita la biblioteca todavía no la ha escrito.'}</p>
              </div>
            ) : (
              <>
                {!lyrics.published && <p className="m-0 px-4 pb-3 text-[0.8125rem] text-text-3">Solo la ve el equipo; la congregación no la ve en los enlaces compartidos.</p>}
                {ordered !== lyrics && <p className="m-0 px-4 pb-3 text-[0.8125rem] font-medium text-accent">Orden propio de este servicio.</p>}
                {tools && <div className="mx-4 mb-3"><ViewControls prefs={prefs} onChange={setPrefs} hasChords={hasChords} /></div>}
                <div className="px-4"><SongSections lyrics={ordered!} prefs={prefs} label="Secciones de la letra" /></div>
              </>
            )}
          </>
        )}
      </main>
      {/* Con otro BPM (se editó el canto) empieza de nuevo: el metrónomo solo toma el tempo al cambiar de canción. */}
      {lyrics && <FloatingMetronome key={lyrics.bpm} song={{ id: songId, title: lyrics.title ?? title ?? '', bpm: lyrics.bpm }} className="bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] lg:bottom-6" />}
      <Sheet open={keeping !== null} onClose={() => setKeeping(null)} title={canService ? `¿Dónde guardar ${keeping}?` : '¿Cambiar el tono base?'}>
        <div className="grid gap-3">
          {canService && (
            <>
              <p className="m-0 text-[0.9375rem] text-text-2">Solo este servicio cambia el tono de esta canción aquí; la canción y sus acordes quedan como están.</p>
              <Button block loading={sending} onClick={() => void keepForService(keeping!)}>Solo este servicio</Button>
            </>
          )}
          {canBase && (
            <>
              <p className="m-0 text-[0.9375rem] text-text-2">{`Tono base: los acordes se reescriben de ${stored?.key} a ${keeping} para todos, en todos los servicios.`}</p>
              <Button block variant={canService ? 'secondary' : 'primary'} loading={sending} onClick={() => void keep(keeping!)}>{`Guardar en ${keeping}`}</Button>
            </>
          )}
          <Button variant="quiet" block onClick={() => setKeeping(null)}>Cancelar</Button>
        </div>
      </Sheet>
    </div>
  )
}
