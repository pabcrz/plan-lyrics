import { Segmented, Switch, TextSize } from '../ui'
import { ChordLine, linesOf } from './ChordParts'
import { sectionName, type Lyrics } from './lyrics-model'
import { arrange, wordsOnly, type ViewPrefs } from './view-prefs'

/** «Comprimida / Extendida», «Ver acordes» y el tamaño de la letra. */
export function ViewControls({ prefs, onChange, hasChords }: { prefs: ViewPrefs; onChange: (change: Partial<ViewPrefs>) => void; hasChords: boolean }) {
  return (
    <div className="grid gap-2">
      <Segmented label="Versión" value={prefs.full ? 'full' : 'compact'} onChange={(value) => onChange({ full: value === 'full' })} options={[{ value: 'compact', label: 'Comprimida' }, { value: 'full', label: 'Extendida' }]} />
      {hasChords && <Switch checked={prefs.chords} onCheckedChange={(chords) => onChange({ chords })} label="Ver acordes" />}
      <TextSize className="justify-self-start" />
    </div>
  )
}

/** Las secciones de un canto en su orden, con o sin acordes. */
export function SongSections({ lyrics, prefs, label }: { lyrics: Pick<Lyrics, 'sections' | 'order'>; prefs: ViewPrefs; label: string }) {
  return (
    <ul aria-label={label} className="m-0 grid list-none gap-3 p-0">
      {arrange(lyrics, prefs.full).map(({ section, times }, index) => (
        <li key={index} data-part={sectionName(section)} className="grid gap-2 rounded-lg bg-surface p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-display text-base leading-tight font-extrabold text-accent">{sectionName(section)}</span>
            {times > 1 && <span aria-label={`Se canta ${times} veces`} className="ml-auto rounded-full bg-accent-soft px-2.5 py-0.5 text-sm font-bold text-accent-soft-text">×{times}</span>}
          </div>
          {section.chordPro && prefs.chords
            ? <div className="grid gap-1">{linesOf(section).map((line, at) => <ChordLine key={at} line={line} />)}</div>
            : <p className="m-0 font-lyrics text-lyrics leading-[1.65] whitespace-pre-line [overflow-wrap:anywhere] empty:hidden">{wordsOnly(section)}</p>}
        </li>
      ))}
    </ul>
  )
}
