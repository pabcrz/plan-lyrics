import { useState } from 'react'
import { Button } from '../ui'
import { useLyrics } from '../lyrics/lyrics-api'
import { newKey, orderOf, type DraftEntry, type RefEntry } from '../lyrics/lyrics-model'
import { SongOrder } from '../lyrics/SongOrder'
import { withOrder } from '../lyrics/view-prefs'

/** El orden de un canto solo para este servicio. La biblioteca no cambia; `null` es el orden original. */
export function ServiceOrder({ songId, value, onChange }: { songId: string; value: RefEntry[] | null; onChange: (next: RefEntry[] | null) => void }) {
  const lyrics = useLyrics(songId).data
  const [draft, setDraft] = useState<DraftEntry[] | null>(null)
  const [said, setSaid] = useState('')
  const sections = (lyrics?.sections ?? []).flatMap(({ ref, typeName, label }) => (ref ? [{ key: ref, typeName, label: label ?? '' }] : []))
  if (!lyrics || sections.length === 0) return null

  const open = () => setDraft(orderOf(withOrder(lyrics, value)).flatMap(({ section, times }) => {
    const ref = lyrics.sections[section]?.ref
    return ref ? [{ id: newKey(), section: ref, times }] : []
  }))
  function change(next: DraftEntry[], message: string) {
    setDraft(next)
    setSaid(message)
    onChange(next.length > 0 ? next.map(({ section, times }) => ({ ref: section, times })) : null)
  }

  return (
    <div className="grid gap-2">
      <p role="status" className="sr-only">{said}</p>
      {draft
        ? <SongOrder sections={sections} order={draft} onChange={change} empty="Sin orden propio, se usa el de la canción." />
        : (
          <>
            {value && <p className="m-0 text-sm text-text-2">Este servicio tiene un orden propio de la canción.</p>}
            <Button variant="secondary" block onClick={open}>Cambiar el orden para este servicio</Button>
          </>
        )}
      {value && <Button variant="quiet" block onClick={() => { setDraft(null); onChange(null) }}>Volver al orden original</Button>}
    </div>
  )
}
