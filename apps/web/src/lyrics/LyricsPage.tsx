import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { Button, Icon, Notice, Sheet, showToast } from '../ui'
import { useGoBack } from '../calendar/go-back'
import { EditHeader, saveFailureText } from './LyricsEditPage'
import { useTransposeSong } from './lyrics-api'
import { ApiError } from '../calendar/api'
import { useShownLyrics } from './shown-lyrics'
import { KeyControl, NoteControl } from './KeyControl'
import { useSongPreferences } from './song-preferences'
import { navState, type Lyrics } from './lyrics-model'
import { SongSections, ViewControls } from './SongSections'
import { useViewPrefs, withOrder } from './view-prefs'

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
          {meta.bpm != null && <span className="text-[0.8125rem] tabular-nums">{meta.bpm} BPM</span>}
        </p>
      )}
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
function KeyBar({ base, now, serviceKey, offset, onOffset, note, onKeep }: {
  base: string | null; now: string | null; serviceKey?: string; offset: number; onOffset: (value: number) => void; note?: string; onKeep?: () => void
}) {
  const step = (by: 1 | -1, label: string, icon: 'plus' | 'minus') => (
    <button type="button" aria-label={label} disabled={Math.abs(offset + by) > 11} onClick={() => onOffset(offset + by)}
      className="grid size-14 cursor-pointer place-items-center rounded-full border-0 bg-accent text-on-accent hover:bg-accent-hover active:translate-y-px disabled:cursor-not-allowed disabled:opacity-40">
      <Icon name={icon} />
    </button>
  )
  return (
    <div role="group" aria-label="Tonalidad" className="mx-4 mb-3 grid gap-1 rounded-lg bg-surface p-3">
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3">
        {step(-1, 'Medio tono abajo', 'minus')}
        <div className="grid justify-items-center leading-tight">
          <span className="text-[0.8125rem] text-text-2">Ahora <b className="block text-center font-display text-3xl leading-none font-extrabold text-text">{now ?? '–'}</b></span>
          <span className="text-[0.8125rem] text-text-3">
            Base {base ?? 'sin definir'}
            <output aria-label="Transposición manual" className={offset === 0 ? 'sr-only' : 'ml-2 font-semibold text-accent'}>{offset > 0 ? `+${offset}` : offset}</output>
          </span>
        </div>
        {step(1, 'Medio tono arriba', 'plus')}
      </div>
      {onKeep && <Button variant="secondary" onClick={onKeep}>Guardar como tono base</Button>}
      {offset !== 0 && <Button variant="quiet" onClick={() => onOffset(0)}>{serviceKey ? 'Volver al tono del servicio' : 'Volver al tono base'}</Button>}
      {(offset !== 0 || note || serviceKey) && (
        <p className="m-0 text-center text-[0.8125rem] text-text-3">
          {offset !== 0 ? 'Solo en tu pantalla; no se guarda.' : note ?? 'Tono de este servicio.'}
        </p>
      )}
    </div>
  )
}

/** Letra de una canción por secciones, con sus acordes si los tiene; la ve cualquier integrante de una iglesia. */
export function LyricsPage() {
  const { songId = '' } = useParams()
  const navigate = useNavigate()
  const goBack = useGoBack()
  const { title, back = '/canciones', key: serviceKey, order } = navState(useLocation().state)
  const [offset, setOffset] = useState(0)
  const [prefs, setPrefs] = useViewPrefs()
  const mine = useSongPreferences().get(songId)
  const { query, stored, lyrics, service, hasChords, unusable } = useShownLyrics(songId, serviceKey, offset, mine?.key ?? undefined)
  const ordered = lyrics && withOrder(lyrics, order)
  // Quien edita puede dejar como base el tono al que movió la letra: ahí sí se reescriben los acordes, para todos.
  const transposeSong = useTransposeSong(songId)
  const [keeping, setKeeping] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState('')
  const movable = stored?.canEdit && stored.key && offset !== 0 && lyrics?.key && lyrics.key !== stored.key ? lyrics.key : null
  async function keep(toKey: string) {
    setSending(true)
    setFailure('')
    try {
      await transposeSong(toKey)
      setOffset(0)
      showToast(`Tono base guardado en ${toKey}`)
    } catch (caught) {
      setFailure(saveFailureText(caught))
    }
    setKeeping(null)
    setSending(false)
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-[480px] sm:max-w-[720px] flex-col">
      {/* Atrás regresa a donde se abrió la letra, sin apilar otra pantalla. */}
      <EditHeader title="Letra" onBack={() => goBack(back)} />
      <main className="flex-1 pb-4">
        {query.isPending && <p role="status" className="m-0 p-4 text-text-2">Cargando la letra…</p>}
        {query.isError && !stored && <div className="grid gap-4 p-4"><LyricsLoadFailure error={query.error} onRetry={() => void query.refetch()} /></div>}
        {lyrics && stored && (
          <>
            <LyricsHeader title={title ?? lyrics.title} lyrics={lyrics} meta={{ author: lyrics.author, baseKey: stored.key, bpm: lyrics.bpm }} />
            <div className="mx-4 mb-3 grid gap-2">
              <KeyControl songId={songId} baseKey={stored.key} serviceKey={serviceKey} />
              <NoteControl songId={songId} />
            </div>
            {hasChords && prefs.chords && <KeyBar base={stored.key} now={lyrics.key} serviceKey={service ? serviceKey : undefined} offset={offset} onOffset={setOffset} note={unusable} onKeep={movable ? () => setKeeping(movable) : undefined} />}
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
                <div className="mx-4 mb-3"><ViewControls prefs={prefs} onChange={setPrefs} hasChords={hasChords} /></div>
                <div className="px-4"><SongSections lyrics={ordered!} prefs={prefs} label="Secciones de la letra" /></div>
              </>
            )}
          </>
        )}
      </main>
      <Sheet open={keeping !== null} onClose={() => setKeeping(null)} title="¿Cambiar el tono base?">
        <div className="grid gap-3">
          <p className="m-0 text-[0.9375rem] text-text-2">{`Los acordes se reescriben de ${stored?.key} a ${keeping} para todos.`}</p>
          <Button block loading={sending} onClick={() => void keep(keeping!)}>{`Guardar en ${keeping}`}</Button>
          <Button variant="quiet" block onClick={() => setKeeping(null)}>Cancelar</Button>
        </div>
      </Sheet>
      {stored && (
        <div className="sticky bottom-0 grid gap-1 border-t border-line bg-surface px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
          {stored.canEdit
            ? <Button block onClick={() => void navigate(`/canciones/${encodeURIComponent(songId)}/editar`)}>Editar canción</Button>
            : <p className="m-0 text-center text-sm text-text-2">Solo quien edita la biblioteca puede cambiar la letra y los acordes.</p>}
        </div>
      )}
    </div>
  )
}
