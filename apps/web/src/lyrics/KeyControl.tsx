import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button, Icon, Notice } from '../ui'
import { NOTE_MAX, useSetSongPreference, useSongPreferences } from './song-preferences'
import { sameMode, transposeKeyName } from './transpose'

/** Lo tuyo de un canto (tono y nota) se guarda en tu cuenta y se ve en todos los servicios. */
function useMine(songId: string) {
  const mine = useSongPreferences().get(songId)
  const save = useSetSongPreference()
  const [failed, setFailed] = useState(false)
  const store = (change: { key?: string | null; note?: string | null }) => {
    setFailed(false)
    save(songId, { key: mine?.key ?? null, note: mine?.note ?? null, ...change }).catch(() => setFailed(true))
  }
  const failure = failed && <Notice tone="warn" icon="alert" role="alert">No se pudo guardar: el canto ya no está disponible o el tono no es válido.</Notice>
  return { mine, store, failure }
}

/** Tu tono de un canto. Sin tono base no hay a dónde mover los acordes, así que no se ofrece nada. */
export function KeyControl({ songId, baseKey, serviceKey, expanded = false }: { songId: string; baseKey: string | null; serviceKey?: string | null; expanded?: boolean }) {
  const { mine, store, failure } = useMine(songId)
  const [open, setOpen] = useState(false)
  if (!baseKey) return null
  const own = mine?.key && sameMode(baseKey, mine.key) ? mine.key : null
  const service = serviceKey && sameMode(baseKey, serviceKey) ? serviceKey : null
  const now = own ?? service ?? baseKey
  const move = (semitones: number) => store({ key: transposeKeyName(now, semitones) })
  // Solo se nombra lo que cambia algo: un servicio en el tono base, o tu tono igual al que ya suena, sobran.
  // En «Cantar» (expanded) no hay encabezado con el tono base; en la letra sí, y repetirlo sobra.
  const line = [expanded && 'Tono base ' + baseKey, serviceKey && serviceKey !== baseKey && `Servicio ${serviceKey}`, own && own !== (service ?? baseKey) && `Tu tono ${own}`].filter(Boolean).join(' · ')

  return (
    <div className="grid gap-2 text-sm text-text-2">
      {line && <p className="m-0">{line}</p>}
      {mine?.key && !own && <p className="m-0 text-[0.8125rem] text-text-3">{`Tu tono (${mine.key}) no es del mismo modo que el tono base (${baseKey}); se muestra ${service ? 'el tono del servicio' : 'el tono base'}.`}</p>}
      {!expanded && <div><Button variant="quiet" aria-expanded={open} onClick={() => setOpen(!open)}>Tu tono</Button></div>}
      {(expanded || open) && (
        // Desplegado ya vive dentro de un panel: otra tarjeta sería un marco dentro de otro.
        <div className={expanded ? 'grid gap-2' : 'grid gap-2 rounded-lg bg-surface p-4'}>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" icon aria-label="Bajar medio tono" onClick={() => move(-1)}><Icon name="minus" /></Button>
            <Button variant="secondary" icon aria-label="Subir medio tono" onClick={() => move(1)}><Icon name="plus" /></Button>
            {mine?.key && <Button variant="quiet" onClick={() => store({ key: null })}>Restablecer</Button>}
          </div>
        </div>
      )}
      {failure}
    </div>
  )
}

/** Tu nota de un canto. No depende del tono ni de ver acordes: cualquiera puede anotar algo. */
export function NoteControl({ songId }: { songId: string }) {
  const { mine, store, failure } = useMine(songId)
  const [open, setOpen] = useState(false)
  const note = mine?.note ?? null
  // El campo aparece porque se pidió: se puede escribir de una vez.
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { if (open) input.current?.focus() }, [open])
  const saveNote = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const text = String(new FormData(event.currentTarget).get('note') ?? '').trim()
    store({ note: text || null })
    setOpen(false)
  }

  return (
    <div className="grid gap-2 text-sm text-text-2">
      {note && !open && <p className="m-0">{`Nota: ${note}`}</p>}
      {open ? (
        <form className="flex flex-wrap items-center gap-2" onSubmit={saveNote}>
          <input ref={input} name="note" aria-label="Nota personal" maxLength={NOTE_MAX} defaultValue={note ?? ''} placeholder="Ej. entrar suave"
            className="min-h-touch min-w-0 flex-1 rounded-md border border-line-strong bg-surface px-3 text-base text-text" />
          <Button variant="secondary" type="submit">Guardar nota</Button>
        </form>
      ) : (
        <div><Button variant="quiet" onClick={() => setOpen(true)}>{note ? 'Editar nota' : <><Icon name="plus" width={16} height={16} />Agregar nota</>}</Button></div>
      )}
      {failure}
    </div>
  )
}
