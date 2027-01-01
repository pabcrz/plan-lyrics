import { useState } from 'react'
import { Button } from '../ui'
import { newKey, orderOf, type DraftEntry, type Lyrics, type RefEntry } from '../lyrics/lyrics-model'
import { SongOrder } from '../lyrics/SongOrder'
import { withOrder } from '../lyrics/view-prefs'

/** El orden de un canto solo para este servicio. La biblioteca no cambia; `null` es el orden original. */
export function ServiceOrder({ lyrics, value, onChange, onReset }: { lyrics: Lyrics; value: RefEntry[] | null; onChange: (next: RefEntry[] | null) => void; onReset: () => void }) {
  const [draft, setDraft] = useState<DraftEntry[]>(() => orderOf(withOrder(lyrics, value)).flatMap(({ section, times }) => {
    const ref = lyrics.sections[section]?.ref
    return ref ? [{ id: newKey(), section: ref, times }] : []
  }))
  const [said, setSaid] = useState('')
  const sections = lyrics.sections.flatMap(({ ref, typeName, label }) => (ref ? [{ key: ref, typeName, label: label ?? '' }] : []))
  function change(next: DraftEntry[], message: string) {
    setDraft(next)
    setSaid(message)
    onChange(next.length > 0 ? next.map(({ section, times }) => ({ ref: section, times })) : null)
  }

  return (
    <div className="grid gap-2">
      <p role="status" className="sr-only">{said}</p>
      <SongOrder sections={sections} order={draft} onChange={change} empty="Sin orden propio, se usa el de la canción." />
      {value && <Button variant="quiet" block onClick={onReset}>Volver al orden original</Button>}
    </div>
  )
}
