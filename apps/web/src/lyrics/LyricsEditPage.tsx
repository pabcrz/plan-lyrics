import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Link, useLocation, useParams } from 'react-router'
import { Button, Field, Icon, Notice, Sheet, showToast, Switch, TextField, Toast, inputClass } from '../ui'
import { useLeaveGuard } from '../calendar/leave-guard'
import { useGoBack } from '../calendar/go-back'
import { ApiError } from '../calendar/api'
import { PasteSheet, UnknownChords } from './PasteSong'
import { SongOrder } from './SongOrder'
import { canTranspose, KeyPicker, TransposeSheet } from './KeyPicker'
import { transposeLyrics } from './transpose'
import { parseLines } from './chords'
import { ChordLine, linesOf } from './ChordParts'
import { plainToLines } from './plain-text'
import { SongSections } from './SongSections'
import { LyricsHeader, LyricsLoadFailure } from './LyricsPage'
import { useChordSuffixes, useLyrics, useReloadLyrics, useSaveLyrics, useSectionTypes } from './lyrics-api'
import {
  blankSection, changed, copyLabel, entryFor, hasText, limits, navState, newKey, sectionName, sectionNames, toBody, toDraft, toDraftOrder, verseOf,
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

export function EditHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="flex min-h-14 items-center gap-1 border-b border-line px-2">
      <Button variant="quiet" icon aria-label="Volver" onClick={onBack}><Icon name="right" className="-scale-x-100" /></Button>
      <h1 className="m-0 font-display text-xl font-extrabold">{title}</h1>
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

  if (lyrics?.canEdit) return <Editor key={query.dataUpdatedAt} songId={songId} lyrics={lyrics} title={nav.title ?? lyrics.title} back={nav.back} serviceKey={nav.key} serviceOrder={nav.order} />
  return (
    <div className="mx-auto min-h-dvh max-w-[480px] sm:max-w-[720px]">
      <EditHeader title="Editar letra" onBack={() => goBack(viewPath, { title: nav.title, back: nav.back, key: nav.key, order: nav.order })} />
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

/** Se explica una vez por dispositivo cómo se escriben los acordes. */
const CHORD_HINT = 'plan-lyrics.chord-hint'

const PREVIEW_HIDDEN = 'plan-lyrics.preview-hidden'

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
  const goBack = useGoBack()
  const save = useSaveLyrics(songId)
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
  const [previewing, setPreviewing] = useState(false)
  const [knowsChords, setKnowsChords] = useState(() => { try { return localStorage.getItem(CHORD_HINT) === '1' } catch { return false } })
  // Plegarla vale para todas las secciones y se recuerda: en el teléfono ocupa casi tanto como el cuadro de texto.
  const [previewShown, setPreviewShown] = useState(() => { try { return localStorage.getItem(PREVIEW_HIDDEN) !== '1' } catch { return true } })
  function togglePreview() {
    setPreviewShown(!previewShown)
    try { localStorage.setItem(PREVIEW_HIDDEN, previewShown ? '1' : '0') } catch { /* sin espacio: vale hasta salir */ }
  }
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
  // Las tarjetas siguen el orden del canto; las que no están en él van al final.
  const place = (key: string) => { const at = order.findIndex((entry) => entry.section === key); return at < 0 ? order.length : at }
  const arranged = sections.map((section, index) => ({ section, index })).sort((a, b) => place(a.section.key) - place(b.section.key))

  /** Abre una sección y la sube a la vista: al plegarse la anterior, la página se mueve. */
  function show(key: string) {
    flushSync(() => setOpenKey(key))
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
    const copy: DraftSection = { ...source, key: newKey(), ref: undefined, label: copyLabel(source, sections) }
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
      const failed = await song.save()
      if (failed) {
        setFailure(lyricsDirty ? `${failed} No se guardó nada; tus cambios siguen aquí.` : failed)
        setSending(false)
        return
      }
    }
    if (song && !lyricsDirty) return song.done()
    try {
      const body = toBody(lyrics.version, sections, order, published, accepted, baseKey === lyrics.key ? undefined : baseKey)
      // Lo escrito está en el tono anterior; transportar mueve solo los acordes, al tono elegido.
      await save(transpose ? { ...body, sections: transposeLyrics({ key: lyrics.key, sections: body.sections as Section[] }, baseKey!)!.sections } : body)
      if (song) song.done()
      else {
        showToast('Letra guardada')
        goBack(viewPath, { title, back, key: serviceKey, order: serviceOrder })
      }
    } catch (caught) {
      const partial = songSaved ? 'Se guardaron el título y el autor, pero no la letra.' : ''
      if (caught instanceof ApiError && caught.status === 409) {
        setConflict(true)
        setFailure(partial)
      } else setFailure(`${partial} ${saveFailureText(caught)}`.trim())
      setSending(false)
    }
  }

  // Vuelve a donde se abrió (normalmente «Editar canción»), sin apilar la letra otra vez.
  const leave = () => goBack(viewPath, { title, back, key: serviceKey, order: serviceOrder })
  // En su propia pantalla, la navegación principal y cerrar la pestaña también preguntan; en el panel lo hace la biblioteca.
  const ask = useCallback((go: () => void) => setLeaving(() => go), [])
  useLeaveGuard(dirty && !song ? ask : null)

  return (
    <div className={song ? 'mx-auto flex min-h-full max-w-[720px] flex-col' : 'mx-auto flex min-h-dvh max-w-[480px] sm:max-w-[720px] flex-col'}>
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
          {/* Arriba y no al final: es lo que decide si la congregación ve la letra, y debe encontrarse sin recorrer las secciones. */}
          <div className="grid gap-3 rounded-lg border border-line bg-surface p-4">
            <Switch checked={effective} onCheckedChange={setPublished} disabled={sections.length === 0} label="Publicable"
              description={sections.length === 0 ? 'Agrega al menos una sección para poder publicarla.' : 'Si está activa, la congregación ve esta letra en la lista de cantos, el cancionero y los enlaces compartidos.'} />
          </div>
          <Button variant="secondary" block onClick={() => setPasting(true)}>Pegar canto completo</Button>
          {sections.length > 0 && <Button variant="secondary" block onClick={() => setPreviewing(true)}>Vista previa del canto</Button>}
          {/* En su propia pantalla la tonalidad se edita en «Editar canción»; en el panel de escritorio, aquí. */}
          {song && <KeyPicker key={lyrics.version} value={baseKey} onChange={setBaseKey} />}
          {sections.length > 0 && <SongOrder sections={sections} order={order} onChange={(next, said) => { setOrder(next); setAnnouncement(said); setFailure('') }} />}
          {arranged.map(({ section, index }) => {
            const name = names[index]!
            const open = section.key === openKey
            const error = invalid.has(section.key) && !hasText(section)
            return (
              <div key={section.key} data-section role="group" aria-label={name} ref={(node) => { if (node) cards.current.set(section.key, node); else cards.current.delete(section.key) }}
                className={`scroll-mt-3 rounded-lg border bg-surface ${error ? 'border-cancel-fg' : open ? 'border-accent' : 'border-line'}`}>
                <button type="button" aria-expanded={open} onClick={() => (open ? setOpenKey('') : show(section.key))}
                  className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-lg border-0 bg-transparent px-4 py-2 text-left">
                  <span className="min-w-0 flex-1">
                    <b className="block font-display text-base leading-tight font-extrabold text-accent">{name}</b>
                    {!open && <span className="block truncate text-[0.8125rem] text-text-2">{shown[index]!.text.split('\n').find((line) => line.trim()) ?? 'Sin texto'}</span>}
                  </span>
                  <Icon name="down" className={open ? 'rotate-180 text-text-3' : 'text-text-3'} />
                </button>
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
                  {open && hasText(section) && (
                    <div className="rounded-md bg-surface-2">
                      <button type="button" aria-expanded={previewShown} onClick={togglePreview}
                        className="flex min-h-touch w-full cursor-pointer items-center justify-between rounded-md border-0 bg-transparent px-3 text-left text-[0.8125rem] text-text-2">
                        Así se verá
                        <Icon name="down" className={previewShown ? 'rotate-180' : undefined} />
                      </button>
                      {previewShown && (
                        <section aria-label={`Vista previa de ${name}`} className="grid gap-1 px-3 pb-3">
                          {linesOf(shown[index]!).map((line, at) => <ChordLine key={at} line={line} />)}
                        </section>
                      )}
                    </div>
                  )}
                  <div className="-mx-2 flex justify-between">
                    <Button variant="quiet" aria-label={`Duplicar ${name}`} disabled={sections.length >= limits.maxSections} onClick={() => duplicate(index)}>Duplicar</Button>
                    <Button variant="quiet" aria-label={`Quitar ${name}`} onClick={() => remove(index)}>Quitar</Button>
                  </div>
                </div>
              </div>
            )
          })}
          {sections.length === 0 && <p className="m-0 rounded-lg border border-dashed border-line-strong bg-surface p-4 text-[0.9375rem]">Esta letra no tiene secciones. Agrega la primera.</p>}
          <Button variant="secondary" block disabled={sections.length >= limits.maxSections} onClick={add}><Icon name="plus" width={18} height={18} />Agregar sección</Button>
          {sections.length >= limits.maxSections && <p className="m-0 text-[0.8125rem] text-text-3">Una letra admite hasta {limits.maxSections} secciones.</p>}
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
        <Button block loading={sending} disabled={!dirty || conflict} onClick={() => requestSave()}>Guardar</Button>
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
      <Sheet open={previewing} onClose={() => setPreviewing(false)} title="Vista previa">
        <div className="grid gap-3">
          <SongSections lyrics={{ sections: shown, order: drafted.order }} prefs={{ full: false, chords: true }} label="Canto" />
          <Button variant="quiet" block onClick={() => setPreviewing(false)}>Seguir editando</Button>
        </div>
      </Sheet>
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
