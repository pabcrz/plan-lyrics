import { useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { Button, Field, Icon, Notice, Segmented, Sheet, TextField, inputClass } from '../ui'
import { ApiError } from '../calendar/api'
import { ChordLine, linesOf } from '../lyrics/ChordParts'
import { keysOfMode, parseKey } from '../lyrics/chords'
import { useLyrics, useTransposedLyrics } from '../lyrics/lyrics-api'
import { ServiceOrder } from './ServiceOrder'
import { entryLabel, entryLinks, referenceOrigin, useSongs, type Entry, type EntryPatch, type Song } from './setlist-api'
import { SongRowBody, rowLabel } from '../songs/SongRow'
import { useDestination } from '../songs/Destination'
import { BPM_ERROR, BpmField, readBpm, type NewSong } from '../songs/SongForm'

const MOMENTS = ['Ofrenda']

/** Hoja «Agregar al setlist»: una canción de la biblioteca o un momento del servicio. Con `moment`, solo un canto para ese momento. */
export function AddSheet({ serviceId, entries, canCreateSongs, moment, onClose, createSong, onAddSong, onAddMoment }: {
  serviceId: string
  entries: Entry[]
  canCreateSongs: boolean
  moment?: string
  onClose: () => void
  createSong: (song: NewSong) => Promise<Song>
  onAddSong: (song: Song) => Promise<boolean>
  onAddMoment: (name: string) => Promise<boolean>
}) {
  const [mode, setMode] = useState<'song' | 'moment'>('song')
  return (
    <Sheet open onClose={onClose} title={moment ? `Agregar canto a ${moment}` : 'Agregar al setlist'}>
      <div className="grid gap-3">
        {!moment && <Segmented label="Qué agregar" value={mode} onChange={setMode} options={[{ value: 'song', label: 'Canción' }, { value: 'moment', label: 'Momento' }]} />}
        {mode === 'song' || moment
          ? <SongTab serviceId={serviceId} entries={entries} canCreateSongs={canCreateSongs} createSong={createSong} onAdd={onAddSong} />
          : <MomentTab onAdd={onAddMoment} />}
        <Button variant="quiet" block onClick={onClose}>Cerrar</Button>
      </div>
    </Sheet>
  )
}

function SongTab({ serviceId, entries, canCreateSongs, createSong, onAdd }: {
  serviceId: string; entries: Entry[]; canCreateSongs: boolean
  createSong: (song: NewSong) => Promise<Song>
  onAdd: (song: Song) => Promise<boolean>
}) {
  const [text, setText] = useState('')
  const [term, setTerm] = useState('')
  const [creating, setCreating] = useState(false)
  const [sending, setSending] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setTerm(text.trim()), 200)
    return () => clearTimeout(timer)
  }, [text])
  const songs = useSongs(term, !creating, serviceId)
  const used = new Set(entries.flatMap((entry) => (entry.song ? [entry.song.id] : [])))

  async function add(song: Song) {
    setSending(true)
    if (!await onAdd(song)) setSending(false)
  }

  async function create(song: NewSong) {
    try {
      const created = await createSong(song)
      if (await onAdd(created)) return ''
      return 'La canción se guardó en la biblioteca, pero no se pudo agregar al setlist.'
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'Song exists') return 'Ya existe una canción con ese título y autor. Búscala en la biblioteca y agrégala desde la lista.'
      if (caught instanceof ApiError && caught.status === 403) return 'No tienes permiso para agregar canciones a la biblioteca.'
      return 'No se pudo guardar la canción. Inténtalo de nuevo.'
    }
  }

  if (creating) return <NewSongForm initialTitle={text.trim()} onCancel={() => setCreating(false)} onSave={create} />
  const rows = songs.data ?? []
  return (
    <div className="grid gap-3">
      <div className="relative">
        <Icon name="search" className="pointer-events-none absolute top-3.5 left-3 text-text-3" />
        <input type="search" value={text} onChange={(event) => setText(event.target.value)} autoComplete="off" placeholder="Buscar por título o autor"
          aria-label="Buscar canciones" className={`${inputClass} pl-10`} />
      </div>
      {songs.isError && <Notice tone="warn" icon="alert" role="alert">No se pudo cargar la biblioteca. Inténtalo de nuevo.</Notice>}
      {songs.isPending && <p role="status" className="m-0 text-sm text-text-3">Buscando…</p>}
      {songs.data && rows.length === 0 && (
        <p className="m-0 text-[0.9375rem] text-text-3">
          {term ? 'Ninguna canción coincide.' : 'La biblioteca todavía no tiene canciones.'}
          {!canCreateSongs && ' La biblioteca la edita quien tenga ese acceso.'}
        </p>
      )}
      {rows.length > 0 && (
        <ul className="m-0 max-h-[260px] list-none overflow-y-auto rounded-md border border-line p-0">
          {rows.map((song) => {
            const already = used.has(song.id)
            // Estricto: lo que la regla de repetición de la iglesia no permite aquí no se puede elegir (la API tampoco lo acepta).
            const blocked = !already && Boolean(song.blockedBy)
            return (
              <li key={song.id} className="border-b border-line last:border-b-0">
                <button type="button" disabled={already || blocked || sending} onClick={() => void add(song)}
                  aria-label={already ? `${rowLabel(song)}. Ya está en el setlist` : blocked ? `${rowLabel(song)}. No disponible: la regla de repetición de la iglesia no lo permite` : `Agregar ${rowLabel(song)}`}
                  className="flex min-h-14 w-full cursor-pointer items-center gap-3 border-0 bg-transparent px-3 py-2 text-left hover:bg-surface-2 disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-text-3 disabled:hover:bg-surface-2">
                  <SongRowBody song={song} blocked={blocked} />
                  {already && <span className="text-xs font-medium text-text-3">Ya está</span>}
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {canCreateSongs && <Button variant="secondary" block onClick={() => setCreating(true)}><Icon name="plus" width={18} height={18} />Agregar canción nueva</Button>}
    </div>
  )
}

/** Alta rápida en la biblioteca: título y autor (juntos son la identidad de la canción). */
function NewSongForm({ initialTitle, onCancel, onSave }: { initialTitle: string; onCancel: () => void; onSave: (song: NewSong) => Promise<string> }) {
  const destination = useDestination()
  const [title, setTitle] = useState(initialTitle)
  const [author, setAuthor] = useState('')
  const [bpm, setBpm] = useState('')
  const [errors, setErrors] = useState<{ title?: string; bpm?: string }>({})
  const [failure, setFailure] = useState('')
  const [sending, setSending] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    const tempo = readBpm(bpm)
    const next = { title: title.trim() ? undefined : 'Escribe el título.', bpm: tempo === undefined ? BPM_ERROR : undefined }
    setErrors(next)
    if (next.title || next.bpm) return
    setSending(true)
    setFailure('')
    const result = await onSave({ title: title.trim(), author: author.trim(), ...(tempo == null ? {} : { bpm: tempo }), ...destination.body })
    if (result) { setFailure(result); setSending(false) }
  }
  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="grid gap-3">
      <p className="m-0 text-sm text-text-2">Se agrega a la biblioteca y al setlist. El título y el autor juntos identifican la canción; si no tienes el autor, déjalo vacío.</p>
      <TextField label="Título" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} autoComplete="off" error={errors.title} />
      <TextField label="Autor (opcional)" value={author} onChange={(event) => setAuthor(event.target.value)} maxLength={120} autoComplete="off" />
      <BpmField value={bpm} error={errors.bpm} onChange={setBpm} />
      {destination.field}
      {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}
      <Button type="submit" block loading={sending}>Guardar y agregar</Button>
      <Button variant="quiet" block onClick={onCancel}>Volver a la búsqueda</Button>
    </form>
  )
}

function MomentTab({ onAdd }: { onAdd: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  async function add(value: string) {
    setSending(true)
    if (!await onAdd(value)) setSending(false)
  }
  function addCustom() {
    const value = name.trim().replace(/\s+/g, ' ')
    if (!value) { setError('Escribe un nombre.'); return }
    void add(value.charAt(0).toUpperCase() + value.slice(1))
  }
  return (
    <div className="grid gap-3">
      <p className="m-0 text-sm text-text-2">Un momento del servicio que no es una canción.</p>
      <div className="flex flex-wrap gap-2">
        {MOMENTS.map((moment) => (
          <button key={moment} type="button" disabled={sending} onClick={() => void add(moment)}
            className="min-h-touch cursor-pointer rounded-full border border-line-strong bg-surface px-4 text-sm font-medium hover:bg-surface-2 disabled:opacity-55">{moment}</button>
        ))}
      </div>
      <div className="grid grid-cols-[1fr_auto] items-end gap-2">
        <TextField label="Otro momento" value={name} onChange={(event) => { setName(event.target.value); setError('') }} maxLength={60} autoComplete="off" placeholder="Por ejemplo, Bautismos" error={error}
          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addCustom() } }} />
        <Button variant="secondary" disabled={sending} onClick={addCustom}>Agregar</Button>
      </div>
    </div>
  )
}

/** Un par de líneas con acordes de la letra, en la tonalidad elegida; la letra guardada no cambia. */
function KeyPreview({ songId, selected, base }: { songId: string; selected: string; base: string }) {
  const stored = useLyrics(songId)
  const moved = useTransposedLyrics(songId, selected === base ? null : { toKey: selected })
  const lyrics = selected === base ? stored.data : moved.data
  const section = lyrics?.sections.find((item) => item.chordPro)
  if (moved.isError && selected !== base) return <p role="alert" className="m-0 text-[0.8125rem] text-text-3">No se pudo calcular la vista previa en {selected}.</p>
  if (!lyrics || !section) return null
  return (
    <section aria-label={`Vista previa en ${selected}`} className="grid gap-1 rounded-md border border-line bg-surface-2 p-3">
      <small className="text-[0.8125rem] text-text-3">Vista previa en {selected}</small>
      {linesOf(section).filter((line) => line.text).slice(0, 2).map((line, index) => <ChordLine key={index} line={line} />)}
    </section>
  )
}

/**
 * Tonalidad de una canción en este servicio. Si la letra tiene tonalidad guardada solo se ofrecen las del mismo modo
 * (la transposición exige el mismo modo) y se ve una vista previa; si no, el modo se elige libremente.
 */
function KeyPicker({ song, selected, onSelect }: { song: Song; selected: string | null; onSelect: (key: string | null) => void }) {
  const stored = useLyrics(song.id).data?.key
  const base = typeof stored === 'string' && parseKey(stored) ? stored : null
  const [freeMinor, setFreeMinor] = useState(Boolean(selected?.endsWith('m')))
  const minor = base ? parseKey(base)!.minor : freeMinor
  const root = selected?.replace(/m$/, '') ?? null
  const mismatch = base && selected && parseKey(selected) && parseKey(selected)!.minor !== minor
  // A la vista, solo el tono que suena; las opciones aparecen al pedir cambiarlo.
  const [choosing, setChoosing] = useState(false)
  return (
    <div role="group" aria-label="Tonalidad en este servicio" className="grid gap-2">
      <span className="text-sm font-semibold">Tonalidad en este servicio</span>
      <div className="flex min-h-14 items-center gap-3 rounded-lg bg-surface-2 px-3">
        <span className="flex-1">
          {selected ?? base ? <b className="font-display text-lg">{selected ?? base}</b> : <span className="text-text-3">Sin definir</span>}
          {!selected && base && <small className="ml-2 text-[0.8125rem] text-text-3">la de la canción</small>}
        </span>
        <Button variant="quiet" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>{choosing ? 'Ocultar tonos' : 'Cambiar tono'}</Button>
      </div>
      {mismatch && <p className="m-0 text-[0.8125rem] font-medium">{selected} es de otro modo que la base ({base}): no se transpone y la letra se muestra en {base}.</p>}
      {choosing && (
        <div role="group" aria-label="Tonalidades" className="grid gap-2">
          {!base && <Segmented label="Modo" value={minor ? 'minor' : 'major'} onChange={(value) => { setFreeMinor(value === 'minor'); if (root) onSelect(`${root}${value === 'minor' ? 'm' : ''}`) }} options={[{ value: 'major', label: 'Mayor' }, { value: 'minor', label: 'Menor' }]} />}
          <div className="grid grid-cols-4 gap-1.5">
            {keysOfMode(minor).map((name) => (
              <button key={name} type="button" aria-pressed={selected === name} onClick={() => onSelect(selected === name ? null : name)}
                className={`min-h-touch cursor-pointer rounded-md border text-[0.9375rem] font-semibold ${selected === name ? 'border-accent bg-accent text-on-accent' : 'border-line-strong bg-surface text-text'}`}>
                {name}
              </button>
            ))}
          </div>
          <p className="m-0 text-[0.8125rem] text-text-3">
            {base ? `La canción está en ${base} (${minor ? 'menor' : 'mayor'}), así que solo se ofrecen tonalidades ${minor ? 'menores' : 'mayores'}. ` : ''}Toca de nuevo la tonalidad elegida para quitarla.
          </p>
          {base && selected && !mismatch && <KeyPreview songId={song.id} selected={selected} base={base} />}
        </div>
      )}
    </div>
  )
}

/** Edición de una entrada: tonalidad, enlace y momento de una canción, nombre de un momento; quien no edita solo la lee. */
export function EditSheet({ entry, canEdit, canEditSong = false, moments = [], songsInMoment = 0, onClose, onRemove, onSave }: {
  entry: Entry
  canEdit: boolean
  /** Los momentos del setlist, para meter o sacar la canción de uno. */
  moments?: Entry[]
  /** Cuántos cantos tiene el momento que se edita. */
  songsInMoment?: number
  /** Quien edita la biblioteca puede corregir el título y el autor de la canción desde aquí. */
  canEditSong?: boolean
  onClose: () => void
  onRemove: () => void
  onSave: (patch: EntryPatch) => Promise<void>
}) {
  const [selected, setSelected] = useState(entry.key)
  const [order, setOrder] = useState(entry.order ?? null)
  const [link, setLink] = useState(entry.link ?? '')
  const [name, setName] = useState(entry.moment ?? '')
  const [momentId, setMomentId] = useState(entry.momentId ?? '')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const location = useLocation()
  const { serviceId } = useParams()
  const song = entry.song
  // Puede haber dos enlaces del mismo sitio; la dirección los distingue.
  const reference = entryLinks(entry).map(({ url, origin }) => (
    <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-touch items-center gap-1.5 font-semibold text-accent underline">
      <Icon name="link" width={16} height={16} />Abrir en {origin}
    </a>
  ))

  async function save() {
    const patch: EntryPatch = {}
    if (song) {
      const key = selected
      const value = link.trim()
      if (value && !referenceOrigin(value)) { setError('Pega un enlace de YouTube o Spotify.'); return }
      if (key !== entry.key) patch.key = key
      if ((value || null) !== entry.link) patch.link = value || null
      if (JSON.stringify(order) !== JSON.stringify(entry.order ?? null)) patch.order = order
      if ((momentId || null) !== entry.momentId) patch.momentId = momentId || null
    } else {
      const value = name.trim().replace(/\s+/g, ' ')
      if (!value) { setError('Escribe un nombre.'); return }
      if (value !== entry.moment) patch.moment = value
    }
    if (Object.keys(patch).length === 0) { onClose(); return }
    setSending(true)
    await onSave(patch)
    setSending(false)
  }

  return (
    <Sheet open onClose={onClose} title={entryLabel(entry)}>
      <div className="grid gap-4">
        {song && <p className="m-0 text-sm text-text-2">{song.author ? `${song.author} · de` : 'De'} la biblioteca compartida; aquí solo cambian la tonalidad, el orden y el enlace de este servicio.</p>}
        {song && (
          <Link to={`/canciones/${encodeURIComponent(song.id)}/letra`} state={{ title: song.title, back: location.pathname, key: entry.key ?? undefined, order: entry.order ?? undefined, link: entry.link ?? undefined, serviceId, entryId: entry.id, canEditService: canEdit }}
            className="inline-flex min-h-touch items-center gap-1.5 font-semibold text-accent underline">
            <Icon name="music" width={16} height={16} />Ver letra
          </Link>
        )}
        {song && canEditSong && (
          <Link to={`/canciones/${encodeURIComponent(song.id)}/editar`} className="inline-flex min-h-touch items-center gap-1.5 font-semibold text-accent underline">
            <Icon name="edit" width={16} height={16} />Editar título, autor o enlaces
          </Link>
        )}
        {song && canEdit && (
          <>
            <KeyPicker song={song} selected={selected} onSelect={setSelected} />
            <ServiceOrder songId={song.id} value={order} onChange={setOrder} />
            {moments.length > 0 && (
              <Field label="Momento" help="Dentro de un momento, el canto va al final de su bloque.">
                {(control) => (
                  <select {...control} className={inputClass} value={momentId} onChange={(event) => setMomentId(event.target.value)}>
                    <option value="">Ninguno</option>
                    {moments.map((item) => <option key={item.id} value={item.id}>{item.moment}</option>)}
                  </select>
                )}
              </Field>
            )}
            <TextField label={<>Enlace de referencia de este servicio <span className="font-normal text-text-3">(opcional)</span></>} type="url" inputMode="url" autoComplete="off" placeholder="YouTube o Spotify"
              value={link} onChange={(event) => { setLink(event.target.value); setError('') }} error={error}
              help="Reemplaza a los enlaces de la canción solo en este servicio." />
            {reference}
          </>
        )}
        {song && !canEdit && (
          <>
            <p className="m-0">Tonalidad: {entry.key ?? song.key ? <span className="rounded-sm bg-accent-soft px-2 py-0.5 font-medium text-accent-soft-text">{entry.key ?? song.key}</span> : 'sin definir'}</p>
            {reference}
          </>
        )}
        {!song && canEdit && <TextField label="Nombre del momento" value={name} onChange={(event) => { setName(event.target.value); setError('') }} maxLength={60} autoComplete="off" error={error} />}
        {!song && canEdit && songsInMoment > 0 && <p className="m-0 text-[0.8125rem] text-text-2">Si lo quitas, sus {songsInMoment === 1 ? 'canto queda' : `${songsInMoment} cantos quedan`} en el setlist, sueltos y en el mismo lugar.</p>}
        {!song && !canEdit && <p className="m-0 text-text-2">Momento del servicio.</p>}
        {canEdit ? (
          <div className="grid gap-2">
            <Button block loading={sending} onClick={() => void save()}>Listo</Button>
            <Button variant="danger" block onClick={onRemove}>Quitar del setlist</Button>
          </div>
        ) : (
          <Button variant="secondary" block onClick={onClose}>Cerrar</Button>
        )}
      </div>
    </Sheet>
  )
}
