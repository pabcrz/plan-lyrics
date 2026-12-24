import { useState, type FormEvent, type ReactNode } from 'react'
import { PageHeader } from '../calendar/ChurchGate'
import { ApiError } from '../calendar/api'
import { referenceOrigin } from '../setlist/setlist-api'
import { Button, Icon, Notice, TextField } from '../ui'
import { useDestination } from './Destination'
import { useLibraryAccess } from './songs-api'

/** Texto de un fallo al guardar título y autor. */
export function songFailureText(caught: unknown) {
  return caught instanceof ApiError && caught.code === 'Song exists' ? 'Ya existe una canción con ese título y autor. Búscala en la biblioteca.'
    : caught instanceof ApiError && caught.code === 'Song replaced' ? 'Tu iglesia ya tiene su versión de este canto. Ábrela desde Canciones para cambiarla.'
      : caught instanceof ApiError && caught.status === 403 ? 'No tienes permiso para modificar canciones.'
      : caught instanceof ApiError && caught.status === 404 ? 'La canción ya no existe.'
        : 'No se pudo guardar la canción. Inténtalo de nuevo.'
}

/** El BPM escrito: vacío es «sin BPM» (null); `undefined` si no es un número entero de 20 a 300. */
export function readBpm(text: string): number | null | undefined {
  const value = text.trim()
  if (!value) return null
  const bpm = Number(value)
  return /^\d+$/.test(value) && bpm >= 20 && bpm <= 300 ? bpm : undefined
}
export const BPM_ERROR = 'Escribe un número entero de 20 a 300, o déjalo vacío.'

/** Una canción nueva: el BPM solo va si se escribió. */
export type NewSong = { title: string; author: string; bpm?: number; links?: string[]; forChurch?: boolean }

/** Campo del tempo, opcional; vacío es «sin BPM». */
export function BpmField({ value, error, onChange }: { value: string; error?: string; onChange: (value: string) => void }) {
  return (
    <TextField label="BPM (opcional)" value={value} inputMode="numeric" maxLength={3} autoComplete="off" placeholder="Por ejemplo, 72" error={error || undefined}
      help={error ? undefined : 'Pulsos por minuto: el tempo de la canción.'} onChange={(event) => onChange(event.target.value)} />
  )
}

/** Los enlaces escritos, sin los vacíos; `undefined` si alguno no es de YouTube o Spotify. */
export function readLinks(values: string[]): string[] | undefined {
  const links = values.map((value) => value.trim()).filter(Boolean)
  return links.every(referenceOrigin) ? links : undefined
}
export const LINKS_ERROR = 'Pega un enlace de YouTube o Spotify.'

/**
 * Los enlaces de una canción: ninguno es obligatorio y se agregan o quitan cuando sea. Uno ya guardado se ve con su
 * plataforma y su campo solo aparece con «Editar»; con `key={saved.join()}` vuelve a cerrarse al guardar.
 */
export function LinksField({ value, saved = [], error, onChange }: { value: string[]; saved?: string[]; error?: string; onChange: (value: string[]) => void }) {
  const [editing, setEditing] = useState<number[]>([])
  return (
    <div role="group" aria-label="Enlaces de la canción" className="grid gap-2">
      <span className="text-sm font-semibold">Enlaces <span className="font-normal text-text-3">(opcional)</span></span>
      {value.map((link, index) => {
        const origin = referenceOrigin(link.trim())
        const closed = origin && saved.includes(link) && !editing.includes(index)
        const remove = (
          <Button variant="quiet" aria-label={`Quitar enlace ${index + 1}`} onClick={() => { setEditing([]); onChange(value.filter((_, at) => at !== index)) }}>Quitar</Button>
        )
        return closed ? (
          <div key={index} className="grid grid-cols-[1fr_auto_auto] items-center gap-2">
            <a href={link} target="_blank" rel="noopener noreferrer" aria-label={`Abrir en ${origin}`} className="inline-flex min-h-touch items-center gap-1.5 font-semibold text-accent underline">
              <Icon name="link" width={16} height={16} />{origin}
            </a>
            <Button variant="quiet" aria-label={`Editar enlace ${index + 1}, ${origin}`} onClick={() => setEditing([...editing, index])}>Editar</Button>
            {remove}
          </div>
        ) : (
          <div key={index} className="grid grid-cols-[1fr_auto] items-end gap-2">
            <TextField label={origin ?? `Enlace ${index + 1}`} type="url" inputMode="url" autoComplete="off" placeholder="YouTube, YouTube Music o Spotify" maxLength={500} value={link}
              error={error && link.trim() && !origin ? error : undefined} onChange={(event) => onChange(value.map((other, at) => (at === index ? event.target.value : other)))} />
            {remove}
          </div>
        )
      })}
      {value.length < 10 && <Button variant="secondary" block onClick={() => onChange([...value, ''])}>Agregar enlace</Button>}
    </div>
  )
}

/** Panel de título y autor (juntos identifican la canción), con la puerta de «solo editores de biblioteca». En móvil es una pantalla con regreso; en escritorio, el panel derecho. */
export function SongForm({ heading, intro, initial, submit, onSave, children }: {
  heading: string; intro: string; initial: { title: string; author: string }; submit: string
  onSave: (song: NewSong) => Promise<void>; children?: ReactNode
}) {
  const access = useLibraryAccess()
  const destination = useDestination()
  const [title, setTitle] = useState(initial.title)
  const [author, setAuthor] = useState(initial.author)
  const [error, setError] = useState('')
  const [bpm, setBpm] = useState('')
  const [bpmError, setBpmError] = useState('')
  const [links, setLinks] = useState<string[]>([])
  const [linksError, setLinksError] = useState('')
  const [failure, setFailure] = useState('')
  const [sending, setSending] = useState(false)
  const header = <div className="lg:hidden"><PageHeader title={heading} back="/canciones" backLabel="Volver a canciones" /></div>

  if (access.isPending) return <p role="status" className="p-4">Cargando…</p>
  if (!access.data?.canCreate) {
    return (
      <>
        {header}
        <div className="p-4"><Notice title="Solo lectura">Agregar o editar canciones requiere el acceso de editor de biblioteca.</Notice></div>
      </>
    )
  }

  async function send(event: FormEvent) {
    event.preventDefault()
    // Solo el título es obligatorio; sin autor se guarda vacío.
    const tempo = readBpm(bpm)
    setError(title.trim() ? '' : 'Escribe el título.')
    setBpmError(tempo === undefined ? BPM_ERROR : '')
    const found = readLinks(links)
    setLinksError(found ? '' : LINKS_ERROR)
    if (!title.trim() || tempo === undefined || !found) return
    setSending(true)
    setFailure('')
    try {
      await onSave({ title: title.trim(), author: author.trim(), ...(tempo === null ? {} : { bpm: tempo }), ...(found.length ? { links: found } : {}), ...destination.body })
    } catch (caught) {
      setFailure(songFailureText(caught))
      setSending(false)
    }
  }

  return (
    <>
      {header}
      <form onSubmit={(event) => void send(event)} noValidate className="mx-auto grid w-full max-w-[480px] sm:max-w-[720px] lg:max-w-[480px] content-start gap-4 p-4 lg:pt-6">
        <h2 className="m-0 hidden font-display text-2xl font-extrabold lg:block">{heading}</h2>
        <p className="m-0 text-[0.9375rem] text-text-2">{intro}</p>
        <TextField label="Título" value={title} maxLength={120} autoComplete="off" error={error || undefined} onChange={(event) => setTitle(event.target.value)} />
        <TextField label="Autor (opcional)" value={author} maxLength={120} autoComplete="off" onChange={(event) => setAuthor(event.target.value)} />
        <BpmField value={bpm} error={bpmError} onChange={setBpm} />
        <LinksField value={links} error={linksError} onChange={setLinks} />
        {destination.field}
        {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}
        <Button type="submit" variant="primary" block loading={sending}>{submit}</Button>
        {children}
      </form>
    </>
  )
}
