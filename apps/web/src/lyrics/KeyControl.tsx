import { useState, type FormEvent } from 'react'
import { Button, Icon, Notice } from '../ui'
import { NOTE_MAX, useSetSongPreference, useSongPreferences } from './song-preferences'
import { sameMode, transposeKeyName } from './transpose'

/**
 * Tu tono y tu nota de un canto: se guardan en tu cuenta y se ven en todos los servicios. Sin tono base no hay a dónde
 * mover los acordes, así que solo se ofrece la nota.
 */
export function KeyControl({ songId, baseKey, serviceKey, expanded = false }: { songId: string; baseKey: string | null; serviceKey?: string | null; expanded?: boolean }) {
  const mine = useSongPreferences().get(songId)
  const save = useSetSongPreference()
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState(false)
  const own = mine?.key && baseKey && sameMode(baseKey, mine.key) ? mine.key : null
  const service = serviceKey && baseKey && sameMode(baseKey, serviceKey) ? serviceKey : null
  const now = own ?? service ?? baseKey
  const note = mine?.note ?? null

  const store = (value: { key: string | null; note: string | null }) => {
    setFailed(false)
    save(songId, value).catch(() => setFailed(true))
  }
  const move = (semitones: number) => store({ key: transposeKeyName(now!, semitones), note })
  const saveNote = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const text = String(new FormData(event.currentTarget).get('note') ?? '').trim()
    store({ key: mine?.key ?? null, note: text || null })
  }

  return (
    <div className="grid gap-2 text-sm text-text-2">
      {baseKey && <p className="m-0">{['Tono base ' + baseKey, serviceKey && `Servicio ${serviceKey}`, own && `Tu tono ${own}`].filter(Boolean).join(' · ')}</p>}
      {mine?.key && baseKey && !own && <p className="m-0 text-[0.8125rem] text-text-3">{`Tu tono (${mine.key}) no es del mismo modo que el tono base (${baseKey}); se muestra ${service ? 'el tono del servicio' : 'el tono base'}.`}</p>}
      {note && <p className="m-0">{`Nota: ${note}`}</p>}
      {!expanded && <div><Button variant="quiet" aria-expanded={open} onClick={() => setOpen(!open)}>{baseKey ? 'Tu tono y nota' : 'Tu nota'}</Button></div>}
      {/* Desplegado ya vive dentro de un panel: otra tarjeta sería un marco dentro de otro. */}
      {(expanded || open) && (
        <div className={expanded ? 'grid gap-2' : 'grid gap-2 rounded-lg bg-surface p-4'}>
          {baseKey && (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" icon aria-label="Bajar medio tono" onClick={() => move(-1)}><Icon name="minus" /></Button>
              <Button variant="secondary" icon aria-label="Subir medio tono" onClick={() => move(1)}><Icon name="plus" /></Button>
              {mine?.key && <Button variant="quiet" onClick={() => store({ key: null, note })}>Restablecer</Button>}
            </div>
          )}
          <form className="flex flex-wrap items-center gap-2" onSubmit={saveNote}>
            <input name="note" aria-label="Nota personal" maxLength={NOTE_MAX} defaultValue={note ?? ''} placeholder="Ej. capo 1"
              className="min-h-touch min-w-0 flex-1 rounded-md border border-line-strong bg-surface px-3 text-base text-text" />
            <Button variant="secondary" type="submit">Guardar nota</Button>
          </form>
        </div>
      )}
      {failed && <Notice tone="warn" icon="alert" role="alert">No se pudo guardar: el canto ya no está disponible o el tono no es válido.</Notice>}
    </div>
  )
}
