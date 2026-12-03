import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { Button, Icon, Notice, Segmented, Toast } from '../ui'
import { PageHeader } from '../calendar/ChurchGate'
import { ApiError } from '../calendar/api'
import { useShownLyrics } from './shown-lyrics'
import { navState, type Lyrics } from './lyrics-model'
import { DuplicateSheet } from './DuplicateSheet'
import { SongSections, ViewControls } from './SongSections'
import { useViewPrefs, withOrder } from './view-prefs'

/** Cabecera común de la vista y la edición: estado de publicación y título de la canción. */
export function LyricsHeader({ title, lyrics }: { title?: string; lyrics?: Pick<Lyrics, 'published'> }) {
  return (
    <div className="relative px-4 pt-2 pb-4">
      <div aria-hidden="true" className="pointer-events-none absolute top-2 right-0 h-[25px] w-[100px] bg-[repeating-linear-gradient(to_bottom,var(--line-strong)_0_1px,transparent_1px_6px)] mask-[linear-gradient(to_right,transparent,#000)]" />
      {lyrics && (
        lyrics.published
          ? <span className="inline-flex min-h-7 items-center gap-1.5 rounded-full border border-pub-bd bg-pub-bg py-0 pr-3 pl-2 text-[0.8125rem] font-medium text-pub-fg"><Icon name="check" width={14} height={14} />Publicada</span>
          : <span className="inline-flex min-h-7 items-center gap-1.5 rounded-full border border-dashed border-line-strong bg-draft-bg py-0 pr-3 pl-2 text-[0.8125rem] font-medium text-draft-fg"><Icon name="dash" width={14} height={14} />Sin publicar</span>
      )}
      <h1 className="mt-3 mb-1.5 font-display text-[1.625rem] leading-[1.1] font-bold tracking-tight [overflow-wrap:anywhere]">{title ?? 'Letra de la canción'}</h1>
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

/** Tonalidad base y actual, y el control para mover los acordes solo en pantalla (nada se guarda). */
function KeyBar({ base, now, serviceKey, offset, onOffset, note }: {
  base: string | null; now: string | null; serviceKey?: string; offset: number; onOffset: (value: number) => void; note?: string
}) {
  // Cada toque mueve un semitono o un tono (dos semitonos); el desplazamiento siempre se cuenta en semitonos.
  const [step, setStep] = useState<'1' | '2'>('1')
  const by = Number(step)
  const unit = by === 1 ? 'Medio tono' : 'Un tono'
  return (
    <div role="group" aria-label="Tonalidad" className="mx-4 mb-3 grid gap-3 rounded-lg border border-line bg-surface px-4 py-3">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2 text-sm text-text-2">
        <span>Base <b className="font-mono text-[0.9375rem] font-medium text-text">{base ?? 'sin definir'}</b></span>
        {now && <span>Ahora <b className="rounded-sm bg-accent-soft px-2 py-0.5 font-mono text-[0.9375rem] font-medium text-accent-soft-text">{now}</b></span>}
      </div>
      <p className="m-0 text-[0.8125rem] text-text-3">
        {offset !== 0 ? 'Transposición manual solo en pantalla; no se guarda.' : note ?? (serviceKey ? 'Tono de este servicio. La letra guardada no cambia.' : 'Tono base de la canción.')}
      </p>
      <div role="group" aria-label="Transponer solo en pantalla" className="grid gap-1.5">
        <span className="text-sm font-semibold" aria-hidden="true">Transponer solo en pantalla</span>
        <Segmented label="Paso" value={step} onChange={setStep} options={[{ value: '1', label: 'Semitono' }, { value: '2', label: 'Tono' }]} />
        <div className="grid min-h-touch-lg grid-cols-[44px_1fr_44px] items-center rounded-md border border-line-strong bg-surface">
          <button type="button" aria-label={`${unit} abajo`} disabled={offset - by < -11} onClick={() => onOffset(offset - by)}
            className="grid min-h-touch-lg cursor-pointer place-items-center rounded-md border-0 bg-transparent hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"><Icon name="minus" /></button>
          <output aria-label="Transposición manual" className="text-center font-mono text-[0.9375rem] font-semibold">{offset > 0 ? `+${offset}` : offset}</output>
          <button type="button" aria-label={`${unit} arriba`} disabled={offset + by > 11} onClick={() => onOffset(offset + by)}
            className="grid min-h-touch-lg cursor-pointer place-items-center rounded-md border-0 bg-transparent hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"><Icon name="plus" /></button>
        </div>
        {offset !== 0 && <Button variant="quiet" onClick={() => onOffset(0)}>{serviceKey ? 'Volver al tono del servicio' : 'Volver al tono base'}</Button>}
      </div>
    </div>
  )
}

/** Letra de una canción por secciones, con sus acordes si los tiene; la ve cualquier integrante de una iglesia. */
export function LyricsPage() {
  const { songId = '' } = useParams()
  const navigate = useNavigate()
  const { title, back = '/canciones', saved, key: serviceKey, order } = navState(useLocation().state)
  const [toast, setToast] = useState(saved === true)
  const [offset, setOffset] = useState(0)
  const [duplicating, setDuplicating] = useState(false)
  const [prefs, setPrefs] = useViewPrefs()
  const { query, stored, lyrics, service, hasChords, unavailable, failed, waiting, unusable } = useShownLyrics(songId, serviceKey, offset)
  const ordered = lyrics && withOrder(lyrics, order)
  const editState = { title, back, key: serviceKey, order }
  const go = (suffix: string) => void navigate(`/canciones/${encodeURIComponent(songId)}/letra/${suffix}`, { state: editState })

  return (
    <div className="mx-auto flex min-h-dvh max-w-[480px] lg:max-w-[720px] flex-col">
      <PageHeader title="Letra" backLabel="Volver" back={back} />
      <main className="flex-1 pb-4">
        {query.isPending && <p role="status" className="m-0 p-4 text-text-2">Cargando la letra…</p>}
        {query.isError && !stored && <div className="grid gap-4 p-4"><LyricsLoadFailure error={query.error} onRetry={() => void query.refetch()} /></div>}
        {lyrics && stored && (
          <>
            <LyricsHeader title={title ?? lyrics.title} lyrics={lyrics} />
            {hasChords && prefs.chords && <KeyBar base={stored.key} now={lyrics.key} serviceKey={service ? serviceKey : undefined} offset={offset} onOffset={setOffset} note={unusable} />}
            {failed && <div className="px-4 pb-3"><Notice tone="warn" icon="alert" role="alert" title="No se pudo transponer">Se muestran los acordes como están guardados. Inténtalo de nuevo.</Notice></div>}
            {unavailable && <div className="px-4 pb-3"><Notice icon="info">Sin conexión no se pueden mover los acordes; se muestran como están guardados.</Notice></div>}
            {waiting && <p role="status" className="m-0 px-4 pb-3 text-sm text-text-2">Calculando los acordes…</p>}
            {lyrics.sections.length === 0 ? (
              <div className="mx-4 mb-4 grid justify-items-center gap-2 rounded-lg border border-line bg-surface px-4 py-8 text-center">
                <span className="mb-1 grid size-14 place-items-center rounded-full bg-accent-soft text-accent-soft-text"><Icon name="music" width={26} height={26} /></span>
                <h2 className="m-0 font-display text-lg font-bold">Esta canción aún no tiene letra</h2>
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
      {toast && (
        <div className="fixed inset-x-0 bottom-24 z-40 mx-auto max-w-[480px] lg:max-w-[720px] px-4">
          <Toast message="Letra guardada" onDismiss={() => setToast(false)} />
        </div>
      )}
      {duplicating && stored && (
        <DuplicateSheet songId={songId} title={title ?? stored.title ?? ''} onClose={() => setDuplicating(false)}
          onCreated={(song) => { setDuplicating(false); setOffset(0); void navigate(`/canciones/${encodeURIComponent(song.id)}/letra`, { state: { title: song.title, back: '/canciones' } }) }} />
      )}
      {stored && (
        <div className="sticky bottom-0 grid gap-1 border-t border-line bg-surface px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
          {stored.canEdit ? (
            stored.sections.length === 0
              ? <Button block onClick={() => go('editar')}>Escribir letra</Button>
              : <Button block onClick={() => go('editar')}>Editar letra y acordes</Button>
          ) : (
            <p className="m-0 text-center text-sm text-text-2">Solo quien edita la biblioteca puede cambiar la letra y los acordes.</p>
          )}
          {stored.canEdit && <Button variant="quiet" block onClick={() => void navigate(`/canciones/${encodeURIComponent(songId)}/editar`)}>Editar título y autor</Button>}
          {stored.canEdit && stored.sections.length > 0 && <Button variant="quiet" block onClick={() => setDuplicating(true)}>Duplicar como arreglo nuevo</Button>}
        </div>
      )}
    </div>
  )
}
