import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { Button, Field, Icon, Notice, Segmented, Sheet, Switch, TextField, Toast, inputClass } from '../ui'
import { useLeaveGuard } from '../calendar/leave-guard'
import { ApiError } from '../calendar/api'
import { PasteSheet, UnknownChords } from './PasteSong'
import { SongOrder } from './SongOrder'
import { keysOfMode, parseKey } from './chords'
import { plainToLines } from './plain-text'
import { LyricsHeader, LyricsLoadFailure } from './LyricsPage'
import { useChordSuffixes, useLyrics, useReloadLyrics, useSaveLyrics, useSectionTypes } from './lyrics-api'
import {
  blankSection, changed, copyLabel, entryFor, hasText, limits, navState, newKey, sectionName, toBody, toDraft, toDraftOrder, verseOf,
  type DraftEntry, type DraftSection, type RefEntry, type Lyrics,
} from './lyrics-model'

/** Texto de un fallo al guardar; el servidor decide siempre permisos, versión y validez. */
export function saveFailureText(error: unknown) {
  const status = error instanceof ApiError ? error.status : 0
  if (status === 403) return 'No tienes permiso para editar letras.'
  if (status === 404) return 'Esta canción ya no existe en la biblioteca.'
  if (status === 400) return 'La letra no es válida. Revisa los textos e inténtalo de nuevo.'
  return 'No se pudo guardar la letra. Inténtalo de nuevo.'
}

export function EditHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="flex min-h-14 items-center gap-1 border-b border-line px-2">
      <Button variant="quiet" icon aria-label="Volver a la letra" onClick={onBack}><Icon name="right" className="-scale-x-100" /></Button>
      <h1 className="m-0 font-display text-lg font-bold">{title}</h1>
    </div>
  )
}

/** Edición de la letra de una canción; solo para quien edita la biblioteca (la API lo exige además). */
export function LyricsEditPage() {
  const { songId = '' } = useParams()
  const navigate = useNavigate()
  const nav = navState(useLocation().state)
  const query = useLyrics(songId, true)
  const viewPath = `/canciones/${encodeURIComponent(songId)}/letra`
  const lyrics = query.data

  if (lyrics?.canEdit) return <Editor key={query.dataUpdatedAt} songId={songId} lyrics={lyrics} title={nav.title ?? lyrics.title} back={nav.back} serviceKey={nav.key} serviceOrder={nav.order} />
  return (
    <div className="mx-auto min-h-dvh max-w-[480px] lg:max-w-[720px]">
      <EditHeader title="Editar letra" onBack={() => void navigate(viewPath, { state: { title: nav.title, back: nav.back, key: nav.key, order: nav.order } })} />
      <main className="grid gap-4 p-4">
        {query.isPending && <p role="status" className="m-0 text-text-2">Cargando la letra…</p>}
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

type Undo = { message: string; restore: () => void }

/** Título y autor editados junto con la letra (panel de escritorio); quien la pasa los guarda y los conserva si la letra se recarga. */
export type SongPart = {
  fields: ReactNode
  footer: ReactNode
  dirty: boolean
  /** Revisa los campos y muestra sus errores; falso si falta algo. */
  validate: () => boolean
  /** Guarda título y autor; devuelve el texto del fallo, o nada si se guardó. */
  save: () => Promise<string | undefined>
  /** Todo quedó guardado. */
  done: () => void
  /** Avisa si hay cambios sin guardar, para que la lista pregunte antes de cambiar de canción. */
  onDirty?: (dirty: boolean) => void
}

/** El editor de la letra: en su propia pantalla o, con `song`, en el panel de escritorio junto con título y autor y un solo «Guardar». */
export function Editor({ songId, lyrics, title, back, serviceKey, serviceOrder, song }: { songId: string; lyrics: Lyrics; title?: string; back?: string; serviceKey?: string; serviceOrder?: RefEntry[]; song?: SongPart }) {
  const navigate = useNavigate()
  const save = useSaveLyrics(songId)
  const reload = useReloadLyrics(songId)
  const [loaded] = useState(() => { const drafts = toDraft(lyrics.sections); return { sections: drafts, order: toDraftOrder(lyrics, drafts) } })
  const [sections, setSections] = useState<DraftSection[]>(loaded.sections)
  const [order, setOrder] = useState<DraftEntry[]>(loaded.order)
  const [published, setPublished] = useState(lyrics.published)
  const [baseKey, setBaseKey] = useState(lyrics.key)
  const [minor, setMinor] = useState(parseKey(lyrics.key ?? '')?.minor ?? false)
  const [pasting, setPasting] = useState(false)
  const accepted = useChordSuffixes()
  const catalog = useSectionTypes().data
  const [invalid, setInvalid] = useState<ReadonlySet<string>>(new Set())
  const [confirming, setConfirming] = useState(false)
  // A dónde se iba al pedir salir con cambios sin guardar.
  const [leaving, setLeaving] = useState<(() => void) | null>(null)
  const [sending, setSending] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [failure, setFailure] = useState('')
  const [notice, setNotice] = useState<Undo | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const texts = useRef(new Map<string, HTMLTextAreaElement>())
  const effective = published && sections.length > 0
  const lyricsDirty = changed(lyrics, sections, order, published) || baseKey !== lyrics.key
  const dirty = lyricsDirty || Boolean(song?.dirty)
  const onDirty = song?.onDirty
  useEffect(() => { onDirty?.(dirty) }, [onDirty, dirty])
  useEffect(() => () => onDirty?.(false), [onDirty])
  const viewPath = `/canciones/${encodeURIComponent(songId)}/letra`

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
    setAnnouncement(`Sección ${sections.length + 1} agregada`)
  }

  /** Una copia independiente, justo después, para cambiar un acorde o la letra sin tocar la original. */
  function duplicate(index: number) {
    const source = sections[index]!
    const copy: DraftSection = { ...source, key: newKey(), ref: undefined, label: copyLabel(source, sections) }
    setSections([...sections.slice(0, index + 1), copy, ...sections.slice(index + 1)])
    setOrder([...order, entryFor(copy)])
    setAnnouncement(`${sectionName(copy)} agregada al final del orden`)
  }

  function requestSave() {
    if (song && !song.validate()) return
    if (!lyricsDirty) return void send()
    const empty = sections.filter((section) => !hasText(section))
    setInvalid(new Set(empty.map((section) => section.key)))
    if (empty.length > 0) {
      texts.current.get(empty[0].key)?.focus()
      return
    }
    // Una letra que ya estaba publicada y sigue publicada cambia al instante lo que ve la congregación.
    if (lyrics.published && effective) setConfirming(true)
    else void send()
  }

  async function send() {
    setConfirming(false)
    setSending(true)
    setFailure('')
    // Primero la canción: si falla, la letra no se manda y todo sigue en pantalla.
    const songSaved = Boolean(song?.dirty)
    if (song?.dirty) {
      const failed = await song.save()
      if (failed) {
        setFailure(lyricsDirty ? `${failed} No se guardó nada; tus cambios siguen aquí.` : failed)
        setSending(false)
        return
      }
    }
    if (song && !lyricsDirty) return song.done()
    try {
      await save(toBody(lyrics.version, sections, order, published, accepted, baseKey === lyrics.key ? undefined : baseKey))
      if (song) song.done()
      else void navigate(viewPath, { replace: true, state: { title, back, key: serviceKey, order: serviceOrder, saved: true } })
    } catch (caught) {
      const partial = songSaved ? 'Se guardaron el título y el autor, pero no la letra.' : ''
      if (caught instanceof ApiError && caught.status === 409) {
        setConflict(true)
        setFailure(partial)
      } else setFailure(`${partial} ${saveFailureText(caught)}`.trim())
      setSending(false)
    }
  }

  const leave = () => void navigate(viewPath, { state: { title, back, key: serviceKey, order: serviceOrder } })
  // En su propia pantalla, la navegación principal y cerrar la pestaña también preguntan; en el panel lo hace la biblioteca.
  const ask = useCallback((go: () => void) => setLeaving(() => go), [])
  useLeaveGuard(dirty && !song ? ask : null)

  return (
    <div className={song ? 'mx-auto flex min-h-full max-w-[720px] flex-col' : 'mx-auto flex min-h-dvh max-w-[480px] lg:max-w-[720px] flex-col'}>
      {song ? song.fields : <EditHeader title="Editar letra" onBack={() => (dirty ? ask(leave) : leave())} />}
      <main className="flex-1 pb-4">
        <LyricsHeader title={title} lyrics={lyrics} />
        <p role="status" className="sr-only">{announcement}</p>
        <div className="grid gap-3 px-4 pb-3 empty:hidden">
          {conflict && (
            <Notice tone="warn" icon="alert" role="alert" title="La letra cambió mientras la editabas">
              Otra persona guardó una versión nueva y la tuya no se guardó. Tus cambios siguen aquí hasta que recargues.
              <span className="mt-2 block"><Button variant="secondary" onClick={() => void reload()}>Recargar la letra</Button></span>
            </Notice>
          )}
          {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}
          {lyrics.published && !conflict && <Notice tone="warn" icon="alert" title="Esta letra ya está publicada">Lo que guardes se verá enseguida en los enlaces compartidos con la congregación.</Notice>}
        </div>

        <div className="grid gap-3 px-4">
          <Button variant="secondary" block onClick={() => setPasting(true)}>Pegar canto completo</Button>
          <details className="group rounded-lg border border-line bg-surface">
            <summary className="flex min-h-touch-lg cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
              <span className="flex-1">Tonalidad base de la canción</span>
              <b className="font-mono text-[0.9375rem] font-medium">{baseKey ?? 'sin definir'}</b>
              <Icon name="down" className="text-text-3 transition-transform group-open:rotate-180" />
            </summary>
            <div role="group" aria-label="Tonalidad base de la canción" className="grid gap-2 px-4 pb-4">
            <Segmented label="Modo" value={minor ? 'minor' : 'major'} onChange={(value) => setMinor(value === 'minor')} options={[{ value: 'major', label: 'Mayor' }, { value: 'minor', label: 'Menor' }]} />
            <div className="grid grid-cols-4 gap-1.5">
              {keysOfMode(minor).map((name) => (
                <button key={name} type="button" aria-pressed={baseKey === name} onClick={() => setBaseKey(baseKey === name ? null : name)}
                  className={`min-h-touch cursor-pointer rounded-md border font-mono text-[0.9375rem] font-semibold ${baseKey === name ? 'border-accent bg-accent text-on-accent' : 'border-line-strong bg-surface'}`}>{name}</button>
              ))}
            </div>
            <p className="m-0 text-[0.8125rem] text-text-3">Toca de nuevo la tonalidad elegida para quitarla. Es un dato interno: la congregación nunca la ve.</p>
            </div>
          </details>
          {sections.length > 0 && <SongOrder sections={sections} order={order} onChange={(next, said) => { setOrder(next); setAnnouncement(said); setFailure('') }} />}
          {sections.map((section, index) => {
            const number = index + 1
            const name = `Sección ${number} de ${sections.length}`
            const error = invalid.has(section.key) && !hasText(section)
            return (
              <div key={section.key} role="group" aria-label={name} className="grid gap-3 rounded-lg border border-line bg-surface px-4 pt-2 pb-4">
                <div className="-mx-2 flex items-center gap-0.5">
                  <b className="flex-1 pl-2 font-mono text-[0.8125rem] font-medium text-text-3" aria-hidden="true">{name}</b>
                  <Button variant="quiet" aria-label={`Duplicar sección ${number}`} disabled={sections.length >= limits.maxSections} onClick={() => duplicate(index)}>Duplicar</Button>
                  <Button variant="quiet" icon aria-label={`Quitar sección ${number}`} onClick={() => remove(index)}><Icon name="x" /></Button>
                </div>
                <Field label="Tipo">
                  {(control) => (
                    <select {...control} value={section.type} className={`${inputClass} bg-surface`}
                      onChange={(event) => { const type = catalog?.find((item) => item.id === event.target.value); if (type) patch(section.key, { type: type.id, typeName: type.name }) }}>
                      {/* Mientras el catálogo carga, el tipo actual es la única opción. */}
                      {(catalog ?? [{ id: section.type, name: section.typeName }]).map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}
                    </select>
                  )}
                </Field>
                <TextField label={<>Número <span className="font-normal text-text-3">(opcional)</span></>} value={section.label} maxLength={limits.maxLabel} autoComplete="off"
                  placeholder="Por ejemplo, 2" onChange={(event) => patch(section.key, { label: event.target.value })} />
                {/* Sin ajuste de línea (wrap="off") cada línea de la letra es una del cuadro: crece de 3 a 10 y después se desplaza. */}
                <Field label="Texto" help={`Los acordes van en la línea de arriba de la letra. ${plainToLines(section.text, accepted).lines.map((line) => line.text).join('\n').length} de ${limits.maxText} caracteres de letra`} error={error ? 'Escribe el texto de la sección o quítala.' : undefined}>
                  {(control) => (
                    <textarea {...control} ref={(node) => { if (node) texts.current.set(section.key, node); else texts.current.delete(section.key) }} value={section.text}
                      rows={Math.min(10, Math.max(3, section.text.split('\n').length + 1))}
                      onChange={(event) => { patch(section.key, { text: event.target.value }); if (invalid.has(section.key)) setInvalid(new Set([...invalid].filter((key) => key !== section.key))) }}
                      wrap="off" spellCheck={false} autoCapitalize="off" className={`${inputClass} resize-y overflow-x-auto py-3 font-mono text-sm leading-normal whitespace-pre`} />
                  )}
                </Field>
                <UnknownChords chords={plainToLines(section.text, accepted).unknown} />
              </div>
            )
          })}
          {sections.length === 0 && <p className="m-0 rounded-lg border border-dashed border-line-strong bg-surface p-4 text-[0.9375rem]">Esta letra no tiene secciones. Agrega la primera.</p>}
          <Button variant="secondary" block disabled={sections.length >= limits.maxSections} onClick={add}><Icon name="plus" width={18} height={18} />Agregar sección</Button>
          {sections.length >= limits.maxSections && <p className="m-0 text-[0.8125rem] text-text-3">Una letra admite hasta {limits.maxSections} secciones.</p>}
          <div className="grid gap-3 rounded-lg border border-line bg-surface p-4">
            <Switch checked={effective} onCheckedChange={setPublished} disabled={sections.length === 0} label="Publicable"
              description={sections.length === 0 ? 'Agrega al menos una sección para poder publicarla.' : 'Si está activa, la congregación ve esta letra en los enlaces compartidos.'} />
          </div>
          {song?.footer}
        </div>
      </main>
      <div className="sticky bottom-0 z-40 grid gap-1 border-t border-line bg-surface px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
        {/* «Deshacer» va sobre la barra de guardar, del ancho de la pantalla o del panel donde está el editor. */}
        {notice && (
          <div className="absolute inset-x-4 bottom-[calc(100%+0.75rem)]">
            <Toast message={notice.message} onUndo={notice.restore} onDismiss={() => setNotice(null)} />
          </div>
        )}
        <Button block loading={sending} disabled={!dirty || conflict} onClick={requestSave}>Guardar</Button>
        {lyricsDirty && <Button variant="quiet" block onClick={() => { setSections(loaded.sections); setOrder(loaded.order); setBaseKey(lyrics.key); setMinor(parseKey(lyrics.key ?? '')?.minor ?? false); setPublished(lyrics.published); setInvalid(new Set()); setFailure(''); setConflict(false) }}>Descartar cambios</Button>}
      </div>
      {pasting && (
        <PasteSheet current={sections.length} onClose={() => setPasting(false)} onUse={(pasted, pastedOrder) => {
          const previous = { sections, order }
          setSections(pasted)
          setOrder(pastedOrder)
          setPasting(false)
          setNotice({ message: 'Canto pegado', restore: () => { setSections(previous.sections); setOrder(previous.order) } })
        }} />
      )}
      <Sheet open={confirming} onClose={() => setConfirming(false)} title="¿Guardar una letra publicada?">
        <div className="grid gap-3">
          <p className="m-0 text-[0.9375rem] text-text-2">Esta letra ya está publicada. Al guardar, el cambio se verá de inmediato en todos los enlaces compartidos con la congregación.</p>
          <p className="m-0 text-[0.8125rem] text-text-3">Si aún no está lista, desactiva «Publicable» y guárdala sin que se vea.</p>
          <Button block onClick={() => void send()}>Guardar y mantener publicada</Button>
          <Button variant="quiet" block onClick={() => setConfirming(false)}>Seguir editando</Button>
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
