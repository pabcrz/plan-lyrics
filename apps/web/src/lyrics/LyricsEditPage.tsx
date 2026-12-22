import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { Button, Field, Icon, Notice, Segmented, Sheet, showToast, Switch, TextField, Toast, inputClass } from '../ui'
import { cx } from '../ui/cx'
import { useLeaveGuard } from '../calendar/leave-guard'
import { waitingText } from '../calendar/since-opened'
import { useGoBack } from '../calendar/go-back'
import { ApiError } from '../calendar/api'
import { PasteSheet, UnknownChords } from './PasteSong'
import { RepeatStepper } from './RepeatStepper'
import { useDragReorder, type Rect } from '../setlist/reorder'
import { canTranspose, KeyPicker, TransposeSheet } from './KeyPicker'
import { transposeLyrics } from './transpose'
import { parseLines } from './chords'
import { plainToLines } from './plain-text'
import { SongSections } from './SongSections'
import { CopyNotice, ToVersion } from './SongVersion'
import { LyricsHeader, LyricsLoadFailure } from './LyricsPage'
import { useChordSuffixes, useLyrics, useReloadLyrics, useSaveLyrics, useSectionTypes } from './lyrics-api'
import {
  blankSection, changed, copyLabel, entryFor, hasText, limits, moveItem, navState, newKey, sectionName, sectionNames, toBody, toDraft, toDraftOrder, verseOf,
  type DraftEntry, type DraftSection, type RefEntry, type Lyrics, type Section,
} from './lyrics-model'

/** Texto de un fallo al guardar; el servidor decide siempre permisos, versión y validez. */
export function saveFailureText(error: unknown) {
  const status = error instanceof ApiError ? error.status : 0
  if (status === 403) return 'No tienes permiso para editar letras.'
  if (status === 404) return 'Esta canción ya no existe en la biblioteca.'
  if (status === 400) return 'La letra no es válida. Revisa los textos e inténtalo de nuevo.'
  return 'No se pudo guardar la letra. Inténtalo de nuevo.'
}

export function EditHeader({ title, onBack, action }: { title: string; onBack: () => void; action?: ReactNode }) {
  return (
    <div className="flex min-h-14 items-center gap-1 border-b border-line px-2">
      <Button variant="quiet" icon aria-label="Volver" onClick={onBack}><Icon name="right" className="-scale-x-100" /></Button>
      <h1 className="m-0 flex-1 font-display text-xl font-extrabold">{title}</h1>
      {action}
    </div>
  )
}

/** Edición de la letra de una canción; solo para quien edita la biblioteca (la API lo exige además). */
export function LyricsEditPage() {
  const { songId = '' } = useParams()
  const goBack = useGoBack()
  const nav = navState(useLocation().state)
  const query = useLyrics(songId, true)
  const viewPath = `/canciones/${encodeURIComponent(songId)}/letra`
  const lyrics = query.data

  if (lyrics?.replacedBy) return <ToVersion id={lyrics.replacedBy} screen="letra/editar" />
  if (lyrics?.canEdit) return <Editor key={query.dataUpdatedAt} songId={songId} lyrics={lyrics} title={nav.title ?? lyrics.title} back={nav.back} serviceKey={nav.key} serviceOrder={nav.order} />
  return (
    <div className="mx-auto min-h-dvh max-w-[480px] sm:max-w-[720px]">
      <EditHeader title="Editar letra" onBack={() => goBack(viewPath, { title: nav.title, back: nav.back, key: nav.key, order: nav.order })} />
      <main className="grid gap-4 p-4">
        {query.isPending && <p role="status" className="m-0 text-text-2">{waitingText(query.isPaused, 'Cargando la letra…')}</p>}
        {query.isError && <LyricsLoadFailure error={query.error} onRetry={() => void query.refetch()} />}
        {lyrics && !lyrics.canEdit && (
          <>
            <Notice tone="warn" icon="lock" title="Solo quien edita la biblioteca puede editar letras">Puedes leerla, pero no cambiarla.</Notice>
            <Link to={viewPath} state={{ title: nav.title, back: nav.back, key: nav.key }} className="inline-flex min-h-touch items-center font-semibold text-accent underline">Ver la letra</Link>
          </>
        )}
      </main>
    </div>
  )
}

/** El elemento que se desplaza con el contenido de `node`: el panel de escritorio, o `null` si es la ventana. */
function scrollParent(node: HTMLElement | null) {
  for (let parent = node?.parentElement; parent; parent = parent.parentElement) if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent
  return null
}

/** Se explica una vez por dispositivo cómo se escriben los acordes. */
const CHORD_HINT = 'plan-lyrics.chord-hint'


type Undo = { message: string; restore: () => void }

/** Título y autor editados junto con la letra (panel de escritorio); quien la pasa los guarda y los conserva si la letra se recarga. */
export type SongPart = {
  fields: ReactNode
  footer: ReactNode
  dirty: boolean
  /** Revisa los campos y muestra sus errores; falso si falta algo. */
  validate: () => boolean
  /** Guarda título y autor; devuelve el texto del fallo o el canto guardado, que puede ser la versión recién creada. */
  save: () => Promise<{ failure: string } | { songId: string }>
  /** Todo quedó guardado. */
  done: () => void
  /** Avisa si hay cambios sin guardar, para que la lista pregunte antes de cambiar de canción. */
  onDirty?: (dirty: boolean) => void
}

/** El editor de la letra: en su propia pantalla o, con `song`, en el panel de escritorio junto con título y autor y un solo «Guardar». */
export function Editor({ songId, lyrics, title, back, serviceKey, serviceOrder, song }: { songId: string; lyrics: Lyrics; title?: string; back?: string; serviceKey?: string; serviceOrder?: RefEntry[]; song?: SongPart }) {
  const goBack = useGoBack()
  const save = useSaveLyrics(songId)
  const navigate = useNavigate()
  // El canto al que se manda la letra: cambia si guardar los datos creó la versión de la iglesia.
  const target = useRef(songId)
  const [replaced, setReplaced] = useState<string>()
  const reload = useReloadLyrics(songId)
  const [loaded] = useState(() => { const drafts = toDraft(lyrics.sections); return { sections: drafts, order: toDraftOrder(lyrics, drafts) } })
  const [sections, setSections] = useState<DraftSection[]>(loaded.sections)
  const [order, setOrder] = useState<DraftEntry[]>(loaded.order)
  // Una letra sin secciones (nueva, o vaciada) empieza publicable: al agregar la primera sección ya queda publicada, y se apaga aquí.
  const startsPublished = lyrics.sections.length === 0 || lyrics.published
  const [published, setPublished] = useState(startsPublished)
  const [baseKey, setBaseKey] = useState(lyrics.key)
  const [pasting, setPasting] = useState(false)
  const [asking, setAsking] = useState(false)
  const accepted = useChordSuffixes()
  const catalog = useSectionTypes().data
  const [invalid, setInvalid] = useState<ReadonlySet<string>>(new Set())
  // Pendiente de confirmar una letra publicada, con lo que se eligió hacer con los acordes.
  const [confirming, setConfirming] = useState<{ transpose: boolean } | null>(null)
  // A dónde se iba al pedir salir con cambios sin guardar.
  const [leaving, setLeaving] = useState<(() => void) | null>(null)
  const [sending, setSending] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [failure, setFailure] = useState('')
  const [notice, setNotice] = useState<Undo | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const texts = useRef(new Map<string, HTMLTextAreaElement>())
  const cards = useRef(new Map<string, HTMLDivElement>())
  // Las secciones van plegadas y se edita una a la vez: en el teléfono el canto entero cabe de un vistazo.
  const [openKey, setOpenKey] = useState(() => loaded.order[0]?.section ?? loaded.sections[0]?.key ?? '')
  // Con poco ancho (teléfono, tablet vertical) las dos partes del editor son pestañas; con ancho, la letra y el orden van lado a lado.
  const [tab, setTab] = useState<'letra' | 'vista'>('letra')
  const narrowHidden = (own: typeof tab) => (tab === own ? undefined : '@max-3xl:hidden')
  const [knowsChords, setKnowsChords] = useState(() => { try { return localStorage.getItem(CHORD_HINT) === '1' } catch { return false } })
  function learnChords() {
    setKnowsChords(true)
    try { localStorage.setItem(CHORD_HINT, '1') } catch { /* sin espacio: vale hasta salir */ }
  }
  const effective = published && sections.length > 0
  const lyricsDirty = changed(lyrics, sections, order, published) || baseKey !== lyrics.key
  const dirty = lyricsDirty || Boolean(song?.dirty)
  const onDirty = song?.onDirty
  useEffect(() => { onDirty?.(dirty) }, [onDirty, dirty])
  useEffect(() => () => onDirty?.(false), [onDirty])
  const viewPath = `/canciones/${encodeURIComponent(songId)}/letra`

  const names = sectionNames(sections)
  // Lo que se vería al guardar: la vista previa sale de lo mismo que se manda.
  const drafted = toBody(lyrics.version, sections, order, false, accepted)
  const shown: Section[] = drafted.sections.map((section, index) => ({ ...section, typeName: sections[index]!.typeName, text: section.chordPro ? parseLines(section.chordPro).map((line) => line.text).join('\n') : section.text ?? '' }))
  const nameOf = (key: string) => names[sections.findIndex((section) => section.key === key)] ?? ''
  // La primera entrada de cada sección es su tarjeta; las demás son filas de repetición. Las que no están en el orden van al final.
  const firstEntry = new Map<string, string>()
  for (const entry of order) if (!firstEntry.has(entry.section)) firstEntry.set(entry.section, entry.id)
  const outside = sections.map((section, index) => ({ section, index })).filter(({ section }) => !firstEntry.has(section.key))
  const rows = useRef(new Map<string, HTMLLIElement>())
  const grips = useRef(new Map<string, HTMLButtonElement>())
  const focusAfter = useRef<string | null>(null)
  const { drag, gripProps, rowStyle } = useDragReorder({
    count: order.length,
    // En el panel de escritorio quien se desplaza es el panel, no la ventana: sin esto, arrastrar hasta el borde no avanzaría.
    scroller: () => scrollParent(rows.current.values().next().value ?? null),
    rowRects: () => order.map((entry): Rect => {
      const box = rows.current.get(entry.id)?.getBoundingClientRect()
      return { top: (box?.top ?? 0) + window.scrollY, height: box?.height ?? 0 }
    }),
    onMove(from, to) {
      focusAfter.current = order[from]!.id
      setOrder(moveItem(order, from, to))
      setAnnouncement(`${nameOf(order[from]!.section)}, posición ${to + 1} de ${order.length}`)
    },
  })
  // Tras mover una entrada, el foco vuelve a su asa (el elemento puede haberse recolocado en el DOM).
  useEffect(() => {
    const target = focusAfter.current
    if (!target) return
    focusAfter.current = null
    grips.current.get(target)?.focus()
  }, [order])
  const setTimes = (at: number, value: number) => {
    setOrder(order.map((entry, index) => (index === at ? { ...entry, times: value } : entry)))
    setAnnouncement(`${nameOf(order[at]!.section)}: ${value} veces`)
    setFailure('')
  }
  /** Agrega al final del orden otra entrada de la misma sección: se escribe una vez y se canta donde haga falta. */
  const repeat = (section: DraftSection, said: string) => {
    setOrder([...order, entryFor(section)])
    setAnnouncement(said)
    setFailure('')
  }
  const grip = (entry: DraftEntry, at: number) => order.length > 1 && (
    <button type="button" ref={(node) => { if (node) grips.current.set(entry.id, node); else grips.current.delete(entry.id) }} {...gripProps(at)}
      aria-label={`Mover entrada ${at + 1}. Posición ${at + 1} de ${order.length}. Usa las flechas arriba y abajo.`}
      className="grid size-touch flex-none cursor-grab touch-none place-items-center rounded-md border-0 bg-transparent text-text-3 hover:bg-surface-2 hover:text-text">
      <Icon name="grip" />
    </button>
  )

  /** Abre una sección y la sube a la vista: al plegarse la anterior, la página se mueve. */
  function show(key: string) {
    flushSync(() => { setOpenKey(key); setTab('letra') })
    cards.current.get(key)?.scrollIntoView?.({ block: 'start' })
  }

  const patch = (key: string, change: Partial<DraftSection>) => {
    setSections((current) => current.map((section) => (section.key === key ? { ...section, ...change } : section)))
    setFailure('')
  }

  /** Quitar una sección la saca también del orden; «Deshacer» devuelve las dos cosas. */
  function remove(index: number) {
    const previous = { sections, order }
    setSections(sections.filter((_, at) => at !== index))
    setOrder(order.filter((entry) => entry.section !== sections[index]!.key))
    setNotice({ message: 'Sección quitada', restore: () => { setSections(previous.sections); setOrder(previous.order) } })
  }

  function add() {
    const added = blankSection(verseOf(catalog))
    setSections([...sections, added])
    setOrder([...order, entryFor(added)])
    setOpenKey(added.key)
    setAnnouncement(`Sección ${sections.length + 1} agregada`)
  }

  /** Una copia independiente, justo después, para cambiar un acorde o la letra sin tocar la original. */
  function duplicate(index: number) {
    const source = sections[index]!
    const copy: DraftSection = { ...source, key: newKey(), ref: undefined, ownText: undefined, reviewChords: undefined, reviewed: undefined, label: copyLabel(source, sections) }
    setSections([...sections.slice(0, index + 1), copy, ...sections.slice(index + 1)])
    setOrder([...order, entryFor(copy)])
    setOpenKey(copy.key)
    setAnnouncement(`${sectionName(copy)} agregada al final del orden`)
  }

  function requestSave(transpose?: boolean) {
    setAsking(false)
    if (song && !song.validate()) return
    if (!lyricsDirty) return void send()
    const empty = sections.filter((section) => !hasText(section))
    setInvalid(new Set(empty.map((section) => section.key)))
    if (empty.length > 0) {
      show(empty[0].key)
      texts.current.get(empty[0].key)?.focus()
      return
    }
    if (transpose === undefined && canTranspose(lyrics, lyrics.key, baseKey)) return setAsking(true)
    // Una letra que ya estaba publicada y sigue publicada cambia al instante lo que ve la congregación.
    if (lyrics.published && effective) setConfirming({ transpose: Boolean(transpose) })
    else void send(transpose)
  }

  async function send(transpose = false) {
    setConfirming(null)
    setSending(true)
    setFailure('')
    // Primero la canción: si falla, la letra no se manda y todo sigue en pantalla.
    const songSaved = Boolean(song?.dirty)
    if (song?.dirty) {
      const result = await song.save()
      if ('failure' in result) {
        setFailure(lyricsDirty ? `${result.failure} No se guardó nada; tus cambios siguen aquí.` : result.failure)
        setSending(false)
        return
      }
      target.current = result.songId
    }
    if (song && !lyricsDirty) return song.done()
    try {
      const body = toBody(lyrics.version, sections, order, published, accepted, baseKey === lyrics.key ? undefined : baseKey)
      // Lo escrito está en el tono anterior; transportar mueve solo los acordes, al tono elegido.
      await save(transpose ? { ...body, sections: transposeLyrics({ key: lyrics.key, sections: body.sections as Section[] }, baseKey!)!.sections } : body, target.current)
      if (song) song.done()
      else {
        showToast('Letra guardada')
        goBack(viewPath, { title, back, key: serviceKey, order: serviceOrder })
      }
    } catch (caught) {
      const partial = songSaved ? 'Se guardaron el título y el autor, pero no la letra.' : ''
      if (caught instanceof ApiError && caught.code === 'Song replaced') {
        setReplaced(caught.songId)
        setFailure(partial)
      } else if (caught instanceof ApiError && caught.status === 409) {
        setConflict(true)
        setFailure(partial)
      } else setFailure(`${partial} ${saveFailureText(caught)}`.trim())
      setSending(false)
    }
  }

  // Vuelve a donde se abrió (normalmente «Editar canción»), sin apilar la letra otra vez.
  const leave = () => goBack(viewPath, { title, back, key: serviceKey, order: serviceOrder })
  // En su propia pantalla, la navegación principal y cerrar la pestaña también preguntan; en el panel lo hace la biblioteca.
  const ask = useCallback((go: () => void) => setLeaving(() => go), [setLeaving])
  useLeaveGuard(dirty && !song ? ask : null)

  /** La tarjeta de una sección. Con `entry`, arriba lleva su asa y cuántas veces se canta; sin ella la sección está fuera del orden. */
  function card(section: DraftSection, index: number, entry?: DraftEntry, at = -1) {
    const name = names[index]!
    const open = section.key === openKey
    const error = invalid.has(section.key) && !hasText(section)
    const toReview = section.reviewChords && !section.reviewed
    return (
      <div key={section.key} data-section role="group" aria-label={name} ref={(node) => { if (node) cards.current.set(section.key, node); else cards.current.delete(section.key) }}
        className={`scroll-mt-3 rounded-lg border bg-surface ${error ? 'border-cancel-fg' : open ? 'border-accent' : 'border-line'}`}>
        <div className="flex items-center gap-1 pr-2 pl-1">
          {entry ? grip(entry, at) : <span aria-hidden className="w-2 flex-none" />}
          <button type="button" aria-expanded={open} onClick={() => (open ? setOpenKey('') : show(section.key))}
            className="flex min-h-14 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent px-2 py-2 text-left">
            <span className="min-w-0 flex-1">
              <b className="block font-display text-base leading-tight font-extrabold text-accent">{name}</b>
              {section.ownText && <span className="mr-2 inline-block rounded-full bg-accent-soft px-2 text-[0.8125rem] font-semibold text-accent-soft-text">Texto propio</span>}
              {toReview && <span className="inline-block rounded-full border border-cancel-fg px-2 text-[0.8125rem] font-semibold text-cancel-fg">Revisa los acordes</span>}
              {!entry && <span className="block text-[0.8125rem] text-text-2">Fuera del orden, no se mostrará</span>}
              {entry && !open && <span className="block truncate text-[0.8125rem] text-text-2">{shown[index]!.text.split('\n').find((line) => line.trim()) ?? 'Sin texto'}</span>}
            </span>
            <Icon name="down" className={open ? 'flex-none rotate-180 text-text-3' : 'flex-none text-text-3'} />
          </button>
          {entry && <RepeatStepper index={at} times={entry.times} onChange={(value) => setTimes(at, value)} />}
        </div>
        <div hidden={!open} className={open ? 'grid gap-3 px-4 pb-3' : undefined}>
          <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
            <Field label="Tipo">
              {(control) => (
                <select {...control} value={section.type} className={`${inputClass} bg-surface`}
                  onChange={(event) => { const type = catalog?.find((item) => item.id === event.target.value); if (type) patch(section.key, { type: type.id, typeName: type.name }) }}>
                  {/* Mientras el catálogo carga, el tipo actual es la única opción. */}
                  {(catalog ?? [{ id: section.type, name: section.typeName }]).map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}
                </select>
              )}
            </Field>
            <TextField label="Número" value={section.label} maxLength={limits.maxLabel} autoComplete="off"
              placeholder="Por ejemplo, 2" onChange={(event) => patch(section.key, { label: event.target.value })} />
          </div>
          {toReview && (
            <Notice tone="warn" icon="alert">
              <span className="block">El original cambió y movió o quitó acordes de esta sección.</span>
              <Button variant="quiet" className="-ml-3" onClick={() => patch(section.key, { reviewed: true })}>Ya los revisé</Button>
            </Notice>
          )}
          {open && !knowsChords && (
            <Notice tone="info" icon="info">
              <span className="block">Los acordes van en la línea de arriba de la letra.</span>
              <Button variant="quiet" className="-ml-3" onClick={learnChords}>Entendido</Button>
            </Notice>
          )}
          {/* Sin ajuste de línea (wrap="off") cada línea de la letra es una del cuadro: crece de 3 a 10 y después se desplaza. */}
          <Field label="Texto" help={`${shown[index]!.text.length}/${limits.maxText}`} error={error ? 'Escribe el texto de la sección o quítala.' : undefined}>
            {(control) => (
              <textarea {...control} ref={(node) => { if (node) texts.current.set(section.key, node); else texts.current.delete(section.key) }} value={section.text}
                rows={Math.min(10, Math.max(3, section.text.split('\n').length + 1))}
                onChange={(event) => { patch(section.key, { text: event.target.value }); if (invalid.has(section.key)) setInvalid(new Set([...invalid].filter((key) => key !== section.key))) }}
                wrap="off" spellCheck={false} autoCapitalize="off" className={`${inputClass} resize-y overflow-x-auto py-3 font-mono text-sm leading-normal whitespace-pre`} />
            )}
          </Field>
          <UnknownChords chords={plainToLines(section.text, accepted).unknown} />
          <div className="-mx-2 flex justify-between">
            <Button variant="quiet" aria-label={`Duplicar ${name}`} disabled={sections.length >= limits.maxSections} onClick={() => duplicate(index)}>Duplicar</Button>
            {entry
              ? <Button variant="quiet" aria-label={`Repetir ${name}`} disabled={order.length >= limits.maxOrder} onClick={() => repeat(section, `${name} repetida al final del orden`)}>Repetir</Button>
              : <Button variant="quiet" aria-label={`Agregar ${name} al orden`} disabled={order.length >= limits.maxOrder} onClick={() => repeat(section, `${name} agregada al orden`)}>Agregar al orden</Button>}
            <Button variant="quiet" aria-label={`Quitar ${name}`} onClick={() => remove(index)}>Quitar</Button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className={song ? 'mx-auto flex min-h-full max-w-[1120px] flex-col' : 'mx-auto flex min-h-dvh max-w-[480px] flex-col sm:max-w-[720px] lg:max-w-[1120px]'}>
      {song ? song.fields : <EditHeader title="Editar letra" onBack={() => (dirty ? ask(leave) : leave())} />}
      <main className="@container flex-1 pb-4">
        <LyricsHeader title={title} lyrics={lyrics} />
        <p role="status" className="sr-only">{announcement}</p>
        <div className="grid gap-3 px-4 pb-3 empty:hidden">
          {conflict && (
            <Notice tone="warn" icon="alert" role="alert" title="La letra cambió mientras la editabas">
              Otra persona guardó una versión nueva y la tuya no se guardó. Tus cambios siguen aquí hasta que recargues.
              <span className="mt-2 block"><Button variant="secondary" onClick={() => void reload()}>Recargar la letra</Button></span>
            </Notice>
          )}
          {replaced && (
            <Notice tone="warn" icon="alert" role="alert" title="Tu iglesia ya tiene su versión de este canto">
              Lo que escribiste aquí no se guardó.
              <span className="mt-2 block"><Button variant="secondary" onClick={() => void navigate(`/canciones/${encodeURIComponent(replaced)}/letra`, { replace: true })}>Abrir la versión</Button></span>
            </Notice>
          )}
          {lyrics.makesCopy && <CopyNotice />}
          {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}
        </div>

        {/* Con ancho suficiente (según el contenedor, pantalla o panel): la letra a la izquierda y, fijo a la derecha, lo que decide cómo se canta. */}
        <div className="px-4 pb-3 @3xl:hidden">
          <Segmented label="Partes del editor" value={tab} onChange={setTab}
            options={[{ value: 'letra', label: 'Letra' }, { value: 'vista', label: 'Vista previa' }]} />
        </div>

        <div className="grid gap-3 px-4 @3xl:grid-cols-[minmax(0,1fr)_25rem] @3xl:items-start @3xl:gap-6">
          {/* Con poco ancho es la pestaña «Vista previa»; con ancho queda fija a la derecha. Lo que decide si la congregación ve la letra se encuentra sin recorrer las secciones. */}
          <div className={cx('grid content-start gap-3 @3xl:sticky @3xl:top-3 @3xl:col-start-2 @3xl:row-start-1 @3xl:max-h-[calc(100dvh-9rem)] @3xl:overflow-y-auto', tab !== 'vista' && '@max-3xl:hidden')}>
            <div className="grid gap-2 rounded-lg border border-line bg-surface p-4">
              {lyrics.published && !conflict && (
                <p className="m-0 text-[0.8125rem] text-text-2"><b className="text-text">Esta letra ya está publicada</b> Lo que guardes se verá enseguida en los enlaces compartidos.</p>
              )}
              <Switch checked={effective} onCheckedChange={setPublished} disabled={sections.length === 0} label="Publicable"
                description={sections.length === 0 ? 'Agrega al menos una sección para poder publicarla.' : 'La congregación ve esta letra en la lista de cantos, el cancionero y los enlaces.'} />
            </div>
            <div className="flex gap-2 @3xl:flex-col">
              <Button variant="secondary" className="flex-1" onClick={() => setPasting(true)}>Pegar canto completo</Button>
            </div>
            {/* En su propia pantalla la tonalidad se edita en «Editar canción»; en el panel de escritorio, aquí. */}
            {song && <KeyPicker key={lyrics.version} value={baseKey} onChange={setBaseKey} />}
            {/* Lo que se vería al guardar, en el orden del canto: se ve sin cambiar de pestaña ni de pantalla. */}
            {sections.length > 0 && (
              <section aria-label="Así se verá el canto" className="grid gap-2">
                <h2 className="m-0 px-1 text-lg font-bold">Así se verá</h2>
                <SongSections lyrics={{ sections: shown, order: drafted.order }} prefs={{ full: false, chords: true }} label="Canto" />
              </section>
            )}
          </div>
          <div className={cx('grid grid-cols-[minmax(0,1fr)] content-start gap-3 @3xl:col-start-1 @3xl:row-start-1', narrowHidden('letra'))}>
          <ol aria-label="Orden del canto" className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-3 p-0">
            {order.map((entry, at) => {
              const index = sections.findIndex((section) => section.key === entry.section)
              if (index < 0) return null
              const name = names[index]!
              return (
                <li key={entry.id} ref={(node) => { if (node) rows.current.set(entry.id, node); else rows.current.delete(entry.id) }}
                  aria-label={firstEntry.get(entry.section) === entry.id ? undefined : `${name}, otra vez`} style={rowStyle(at)}
                  className={cx('relative rounded-lg transition-transform duration-(--t-fast) ease-out', drag?.from === at && 'z-10 shadow-2')}>
                  {firstEntry.get(entry.section) === entry.id ? card(sections[index]!, index, entry, at) : (
                    <div className="flex items-center gap-1 rounded-lg bg-surface-2 py-1 pr-2 pl-1">
                      {grip(entry, at)}
                      <span className="min-w-0 flex-1 pl-2 text-[0.9375rem] font-semibold [overflow-wrap:anywhere]">{name} <span className="font-normal text-text-2">otra vez</span></span>
                      <RepeatStepper index={at} times={entry.times} onChange={(value) => setTimes(at, value)} />
                      <Button variant="quiet" icon aria-label={`Quitar entrada ${at + 1}`} onClick={() => { setOrder(order.filter((_, position) => position !== at)); setAnnouncement(`${name}: una repetición menos`) }}><Icon name="x" /></Button>
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
          {outside.map(({ section, index }) => card(section, index))}
          {sections.length === 0 && <p className="m-0 rounded-lg border border-dashed border-line-strong bg-surface p-4 text-[0.9375rem]">Esta letra no tiene secciones. Agrega la primera.</p>}
          <Button variant="secondary" block disabled={sections.length >= limits.maxSections} onClick={add}><Icon name="plus" width={18} height={18} />Agregar sección</Button>
          {sections.length >= limits.maxSections && <p className="m-0 text-[0.8125rem] text-text-3">Una letra admite hasta {limits.maxSections} secciones.</p>}
          {song?.footer}
          </div>
        </div>
      </main>
      <div className="sticky bottom-0 z-40 grid gap-1 border-t border-line bg-surface px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
        {/* «Deshacer» va sobre la barra de guardar, del ancho de la pantalla o del panel donde está el editor. */}
        {notice && (
          <div className="absolute inset-x-4 bottom-[calc(100%+0.75rem)]">
            <Toast message={notice.message} onUndo={notice.restore} onDismiss={() => setNotice(null)} />
          </div>
        )}
        <Button block loading={sending} disabled={!dirty || conflict || Boolean(replaced)} onClick={() => requestSave()}>Guardar</Button>
        {lyricsDirty && <Button variant="quiet" block onClick={() => { setSections(loaded.sections); setOrder(loaded.order); setBaseKey(lyrics.key); setPublished(startsPublished); setInvalid(new Set()); setFailure(''); setConflict(false) }}>Descartar cambios</Button>}
      </div>
      {pasting && (
        <PasteSheet current={sections.length} onClose={() => setPasting(false)} onUse={(pasted, pastedOrder) => {
          const previous = { sections, order }
          setSections(pasted)
          setOrder(pastedOrder)
          setOpenKey(pastedOrder[0]?.section ?? '')
          setPasting(false)
          setNotice({ message: 'Canto pegado', restore: () => { setSections(previous.sections); setOrder(previous.order) } })
        }} />
      )}
      <TransposeSheet open={asking} from={lyrics.key} to={baseKey} onClose={() => setAsking(false)} onChoose={requestSave} />
      <Sheet open={confirming !== null} onClose={() => setConfirming(null)} title="¿Guardar una letra publicada?">
        <div className="grid gap-3">
          <p className="m-0 text-[0.9375rem] text-text-2">Esta letra ya está publicada. Al guardar, el cambio se verá de inmediato en todos los enlaces compartidos con la congregación.</p>
          <p className="m-0 text-[0.8125rem] text-text-3">Si aún no está lista, desactiva «Publicable» y guárdala sin que se vea.</p>
          <Button block onClick={() => void send(confirming?.transpose)}>Guardar y mantener publicada</Button>
          <Button variant="quiet" block onClick={() => setConfirming(null)}>Seguir editando</Button>
        </div>
      </Sheet>
      <Sheet open={leaving !== null} onClose={() => setLeaving(null)} title="¿Salir sin guardar?">
        <div className="grid gap-3">
          <p className="m-0 text-[0.9375rem] text-text-2">Tienes cambios sin guardar en esta letra. Si sales, se pierden.</p>
          <Button variant="danger" block onClick={() => { const go = leaving; setLeaving(null); go?.() }}>Salir sin guardar</Button>
          <Button variant="quiet" block onClick={() => setLeaving(null)}>Seguir editando</Button>
        </div>
      </Sheet>
    </div>
  )
}
