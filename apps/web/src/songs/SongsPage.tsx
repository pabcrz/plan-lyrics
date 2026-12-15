import { useCallback, useEffect, useState } from 'react'
import { Link, Outlet, useLocation, useMatch, useNavigate, useParams, useSearchParams } from 'react-router'
import { Button, Icon, Notice, Sheet, inputClass } from '../ui'
import { cx } from '../ui/cx'
import { AppShell } from '../calendar/AppShell'
import { ChurchGate } from '../calendar/ChurchGate'
import { useLeaveGuard } from '../calendar/leave-guard'
import type { Church } from '../calendar/model'
import { formatSavedAt } from '../calendar/dates'
import { useOnline } from '../pwa'
import { LibraryStorageUnavailable, useDownloadLibrary, useOfflineLibrary } from './offline-library'
import { lyricsPath, useAddToChurch, useLibrary, useLibraryAccess, type LibraryOrder, type LibraryScope } from './songs-api'
import { SelectionBar } from './SelectionBar'
import { SongRowBody } from './SongRow'

/** Lo que el panel le dice a la lista: si tiene cambios sin guardar. */
export type PanelContext = { setDirty: (dirty: boolean) => void }

const SCOPES: ReadonlyArray<{ value: LibraryScope; label: string }> = [{ value: 'church', label: 'Mi iglesia' }, { value: 'general', label: 'General' }]
const ORDERS: ReadonlyArray<{ value: LibraryOrder; label: string }> = [{ value: 'title', label: 'A–Z' }, { value: 'most', label: 'Más usadas' }, { value: 'least', label: 'Menos usadas' }]
const DESKTOP = '(min-width: 1024px)'

/** Escritorio ≥1024 px (la misma frontera que `lg:` de Tailwind); sin `matchMedia` (pruebas) cuenta como móvil. */
export function useDesktop() {
  const [desktop, setDesktop] = useState(() => window.matchMedia?.(DESKTOP).matches ?? false)
  useEffect(() => {
    const query = window.matchMedia?.(DESKTOP)
    if (!query) return
    const update = () => setDesktop(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return desktop
}

/** Copia de toda la biblioteca en el dispositivo, para abrir un canto sorpresa sin red. Solo se descarga a petición. */
function LibraryCopy() {
  const online = useOnline()
  const saved = useOfflineLibrary().data
  const download = useDownloadLibrary()
  const { error } = download
  const count = saved?.songs.length ?? 0
  const status = download.isPending ? 'Descargando…'
    : error instanceof LibraryStorageUnavailable ? 'Este navegador no puede guardar la biblioteca.'
    : error ? 'No se pudo guardar la biblioteca; se conserva la copia anterior.'
    : saved ? `Biblioteca guardada · ${formatSavedAt(saved.savedAt)} · ${count} ${count === 1 ? 'canto' : 'cantos'}` : ''
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Button variant="quiet" disabled={!online} loading={download.isPending} onClick={() => download.mutate()}>
        <Icon name="download" width={16} height={16} />{saved ? 'Actualizar biblioteca' : 'Descargar biblioteca'}
      </Button>
      <p role="status" className="m-0 text-[0.8125rem] text-text-2">{status}</p>
    </div>
  )
}

export function SongsPage() {
  return <ChurchGate>{(church) => <Library church={church} />}</ChurchGate>
}

/**
 * Biblioteca compartida. Móvil: la lista, o el panel de una canción (nueva o edición) como pantalla aparte. Escritorio: lista a la
 * izquierda y el panel a la derecha, con la navegación principal arriba. El panel es la ruta hija (`<Outlet />`).
 */
function Library({ church }: { church: Church }) {
  const navigate = useNavigate()
  const desktop = useDesktop()
  const editing = useParams().songId
  const panel = !useMatch({ path: '/canciones', end: true })
  // La búsqueda vive en la dirección (?q=): al regresar de una canción sigue escrita, y otro «atrás» la limpia
  // porque empezar a buscar agrega una entrada al historial (las letras siguientes la reemplazan).
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const { search } = useLocation()
  const [text, setText] = useState(query)
  const [term, setTerm] = useState(query.trim())
  // Si la dirección cambia por «atrás», el campo la sigue (ajuste durante el render, sin efecto).
  const [seen, setSeen] = useState(query)
  if (seen !== query) { setSeen(query); setText(query) }
  // Qué lista se ve también vive en la dirección (?lista=general); sin ella, la de esta iglesia.
  const scope: LibraryScope = params.get('lista') === 'general' ? 'general' : 'church'
  // Dentro de General, «Faltan en Mi iglesia» deja solo lo que la iglesia aún no tiene (?faltan=1).
  const missing = scope === 'general' && params.get('faltan') === '1'
  const withParams = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) next.delete(key)
      else next.set(key, value)
    }
    return next
  }
  const type = (value: string) => {
    setText(value)
    setParams(withParams({ q: value || null }), { replace: query !== '' || value === '' })
  }
  useEffect(() => {
    const timer = setTimeout(() => setTerm(text.trim()), 200)
    return () => clearTimeout(timer)
  }, [text])
  const [order, setOrder] = useState<LibraryOrder>('title')
  const [inverted, setInverted] = useState(false)
  const songs = useLibrary(term, order, inverted, missing ? 'missing' : scope)
  const access = useLibraryAccess()
  const canCreate = Boolean(access.data?.canCreate)
  // Selección múltiple (solo en General): los cantos marcados se agregan a Mi iglesia de una vez.
  const addToChurch = useAddToChurch()
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [adding, setAdding] = useState(false)
  const [outcome, setOutcome] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null)
  const stopSelecting = () => { setSelecting(false); setSelected([]) }
  const toggle = (id: string) => setSelected((current) => (current.includes(id) ? current.filter((other) => other !== id) : [...current, id]))
  async function addSelected() {
    setAdding(true)
    try {
      await addToChurch(chosen)
      setOutcome({ tone: 'ok', text: chosen.length === 1 ? 'Se agregó 1 canto a Mi iglesia.' : `Se agregaron ${chosen.length} cantos a Mi iglesia.` })
      stopSelecting()
    } catch {
      setOutcome({ tone: 'warn', text: 'No se pudo agregar. Inténtalo de nuevo.' })
    }
    setAdding(false)
  }
  const rows = songs.rows
  // Solo cuentan los marcados que siguen en pantalla: tras otra búsqueda, los que ya no se ven no se mandan.
  const chosen = selected.filter((id) => rows.some((song) => song.id === id))
  // El panel avisa si tiene cambios sin guardar; antes de cambiar de canción o empezar una nueva se pregunta.
  const [dirty, setDirty] = useState(false)
  const [pending, setPending] = useState<(() => void) | null>(null)
  const ask = useCallback((go: () => void) => setPending(() => go), [setPending])
  useLeaveGuard(dirty ? ask : null)
  const guarded = (go: () => void) => (dirty ? ask(go) : go())
  const add = () => guarded(() => void navigate({ pathname: '/canciones/nueva', search }, { state: { title: text.trim() } }))
  const edit = (song: { id: string }) => {
    if (editing !== song.id) guarded(() => void navigate({ pathname: `/canciones/${encodeURIComponent(song.id)}/editar`, search }, { state: { song } }))
  }

  return (
    <AppShell church={church} current="songs" wide focus={panel} action={canCreate ? { label: 'Nueva canción', onAction: add } : undefined}>
        <div className="flex flex-1 lg:h-dvh lg:min-h-0 lg:flex-none">
          <main className={cx('flex-1 auto-rows-max content-start gap-3 p-4 lg:max-w-[400px] lg:flex-none lg:basis-[400px] lg:relative lg:overflow-y-auto lg:border-r lg:border-line', panel ? 'hidden lg:grid' : 'grid')}>
            <div className="flex items-center gap-3">
              <h1 className="m-0 flex-1 font-display text-[2rem] leading-tight font-extrabold">Canciones</h1>
              {canCreate && <Button variant="primary" onClick={add} className="max-lg:hidden"><Icon name="plus" />Nueva</Button>}
            </div>
            <div className="relative">
              <Icon name="search" className="pointer-events-none absolute top-3.5 left-3 text-text-3" />
              <input type="search" autoComplete="off" placeholder="Buscar por título o autor" aria-label="Buscar canciones"
                value={text} onChange={(event) => type(event.target.value)} className={`${inputClass} rounded-full! border-transparent! pl-10`} />
            </div>
            <div role="group" aria-label="Lista de canciones" className="flex items-center gap-1 sm:gap-1.5">
              {SCOPES.map((item) => (
                <button key={item.value} type="button" aria-pressed={scope === item.value} onClick={() => { stopSelecting(); setOutcome(null); setParams(withParams({ lista: item.value === 'general' ? 'general' : null, faltan: null }), { replace: true }) }}
                  className={cx('min-h-11 cursor-pointer rounded-full border px-3.5 text-sm font-medium whitespace-nowrap', scope === item.value ? 'border-accent bg-accent text-on-accent' : 'border-transparent bg-surface text-text hover:bg-surface-2')}>
                  {item.label}
                </button>
              ))}
            </div>
            {scope === 'general' && (
              <button type="button" aria-pressed={missing} onClick={() => setParams(withParams({ faltan: missing ? null : '1' }), { replace: true })}
                className={cx('min-h-11 w-fit cursor-pointer rounded-full border px-3.5 text-sm font-medium whitespace-nowrap', missing ? 'border-accent bg-accent text-on-accent' : 'border-transparent bg-surface text-text hover:bg-surface-2')}>
                Faltan en Mi iglesia
              </button>
            )}
            <div role="group" aria-label="Ordenar canciones" className="flex flex-wrap items-center gap-1 sm:gap-1.5">
              {ORDERS.map((item) => (
                <button key={item.value} type="button" aria-pressed={order === item.value} onClick={() => setOrder(item.value)}
                  className={cx('min-h-11 cursor-pointer rounded-full border px-2.5 sm:px-3.5 text-sm font-medium whitespace-nowrap', order === item.value ? 'border-accent bg-accent text-on-accent' : 'border-transparent bg-surface text-text hover:bg-surface-2')}>
                  {item.label}
                </button>
              ))}
              <button type="button" aria-pressed={inverted} aria-label="Invertir orden" title="Invertir orden" onClick={() => setInverted(!inverted)}
                className={cx('ml-auto grid size-11 flex-none cursor-pointer place-items-center rounded-full border', inverted ? 'border-accent bg-accent-soft text-accent-soft-text' : 'border-transparent bg-surface text-text hover:bg-surface-2')}>
                <Icon name="down" width={18} height={18} className={cx('transition-transform duration-(--t-base) motion-reduce:transition-none', inverted && 'rotate-180')} />
              </button>
            </div>
            {access.isSuccess && <LibraryCopy />}
            {songs.isPending && <p role="status">Cargando canciones…</p>}
            {songs.isError && !songs.data && (
              <>
                <Notice tone="warn" icon="alert" role="alert" title="No se pudo cargar la biblioteca">Revisa tu conexión e inténtalo de nuevo.</Notice>
                <Button variant="secondary" onClick={() => void songs.refetch()}>Reintentar</Button>
              </>
            )}
            {/* El conteo y, para quien edita la biblioteca, el enlace a los tipos de sección (en el encabezado no cabe junto a «Nueva»). */}
            {((songs.data && rows.length > 0) || canCreate) && (
              <div className="flex items-center gap-2">
                <p aria-live="polite" className="m-0 flex-1 text-[0.8125rem] text-text-2">
                  {songs.data && rows.length > 0 && <>{rows.length} {rows.length === 1 && !songs.hasNextPage ? 'canción' : 'canciones'}{songs.hasNextPage ? ' o más' : ''}</>}
                </p>
                {church.canEdit && scope === 'general' && !selecting && rows.length > 0 && <Button variant="quiet" onClick={() => { setOutcome(null); setSelecting(true) }}>Seleccionar</Button>}
                {canCreate && (
                  <Link to="/canciones/tipos" className="inline-flex min-h-touch items-center gap-1.5 rounded-md px-2 text-sm font-semibold whitespace-nowrap text-accent no-underline hover:bg-accent-soft">
                    <Icon name="settings" width={18} height={18} />Tipos de sección
                  </Link>
                )}
              </div>
            )}
            {outcome && <Notice tone={outcome.tone === 'ok' ? 'info' : 'warn'} icon={outcome.tone === 'ok' ? 'check' : 'alert'} role={outcome.tone === 'ok' ? 'status' : 'alert'}>{outcome.text}</Notice>}
            {rows.length > 0 && (
              <ul className="m-0 list-none overflow-hidden rounded-lg bg-surface p-0">
                {rows.map((song) => (
                  <li key={song.id} className={cx('flex items-center border-b border-line last:border-b-0', editing === song.id && 'bg-accent-soft')}>
                    {/* Escritorio con permiso: elegir abre el panel que edita la canción y su letra; en móvil abre la letra. */}
                    <button type="button" role={selecting ? 'checkbox' : undefined} aria-checked={selecting ? chosen.includes(song.id) : undefined} disabled={selecting && song.inChurch === true}
                      aria-current={editing === song.id ? 'true' : undefined} onClick={() => (selecting ? toggle(song.id) : desktop && canCreate ? edit(song) : void navigate(lyricsPath(song.id)))}
                      className="flex min-h-16 min-w-0 flex-1 cursor-pointer items-center gap-3 border-0 bg-transparent px-4 py-3 text-left hover:bg-surface-2">
                      <SongRowBody song={song} count={order !== 'title'} showChurch={scope === 'general' && !missing} />
                      {!canCreate && <Icon name="right" className="text-text-3" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {selecting && <SelectionBar count={chosen.length} busy={adding} onCancel={stopSelecting} onAdd={() => void addSelected()} onSelectAll={() => setSelected(rows.filter((song) => !song.inChurch).map((song) => song.id))} />}
            {songs.hasNextPage && <Button variant="secondary" block loading={songs.isFetchingNextPage} onClick={() => void songs.fetchNextPage()}>Cargar más</Button>}
            {songs.data && rows.length === 0 && (
              <div className="grid justify-items-center gap-2 py-6 text-center">
                <h2 className="m-0 text-lg font-bold">{term ? 'Sin resultados' : scope === 'church' ? 'Mi iglesia aún no tiene cantos' : missing ? 'Ya tienes todo General en Mi iglesia' : 'Aún no hay canciones'}</h2>
                <p className="m-0 text-text-2">{term ? 'Prueba con otro título o autor.' : scope === 'church' ? 'Aquí aparecen los cantos que tu iglesia usa. Agrégalos desde «General» o ponlos en un setlist.' : missing ? 'Cuando General reciba cantos nuevos, aparecerán aquí.' : canCreate ? 'Agrega la primera con «Nueva».' : 'La biblioteca la edita quien tenga ese acceso.'}</p>
                {term && canCreate && <Button variant="secondary" onClick={add}>Agregar «{term}»</Button>}
              </div>
            )}
          </main>
          <section aria-label="Canción" className={cx('min-w-0 flex-1 lg:relative lg:overflow-y-auto', panel ? 'block' : 'hidden lg:grid lg:place-items-center')}>
            {panel ? <Outlet context={{ setDirty } satisfies PanelContext} /> : (
              <div className="grid justify-items-center gap-2 p-6 text-center text-text-2">
                <span className="grid size-14 place-items-center rounded-full bg-accent-soft text-accent-soft-text"><Icon name="music" /></span>
                <h2 className="m-0 font-display text-xl font-extrabold text-text">Elige una canción</h2>
                <p className="m-0">{canCreate ? 'O toca «Nueva» para agregar una a la biblioteca.' : 'Se abre su letra.'}</p>
              </div>
            )}
          </section>
        </div>
        <Sheet open={pending !== null} onClose={() => setPending(null)} title="¿Cambiar sin guardar?">
          <div className="grid gap-3">
            <p className="m-0 text-[0.9375rem] text-text-2">Tienes cambios sin guardar en esta canción. Si cambias, se pierden.</p>
            <Button variant="danger" block onClick={() => { const go = pending; setPending(null); setDirty(false); go?.() }}>Descartar cambios</Button>
            <Button variant="quiet" block onClick={() => setPending(null)}>Seguir editando</Button>
          </div>
        </Sheet>
    </AppShell>
  )
}
