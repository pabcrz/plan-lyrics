import { Segmented, Switch } from '../ui'
import { ChordLine, linesOf } from './ChordParts'
import { kindLabel, type Lyrics } from './lyrics-model'
import { arrange, wordsOnly, type ViewPrefs } from './view-prefs'

/** «Comprimida / Extendida» y «Ver acordes». */
export function ViewControls({ prefs, onChange, hasChords }: { prefs: ViewPrefs; onChange: (change: Partial<ViewPrefs>) => void; hasChords: boolean }) {
  return (
    <div className="grid gap-2">
      <Segmented label="Versión" value={prefs.full ? 'full' : 'compact'} onChange={(value) => onChange({ full: value === 'full' })} options={[{ value: 'compact', label: 'Comprimida' }, { value: 'full', label: 'Extendida' }]} />
      {hasChords && <Switch checked={prefs.chords} onCheckedChange={(chords) => onChange({ chords })} label="Ver acordes" />}
    </div>
  )
}

/** Las secciones de un canto en su orden, con o sin acordes. */
export function SongSections({ lyrics, prefs, label }: { lyrics: Pick<Lyrics, 'sections' | 'order'>; prefs: ViewPrefs; label: string }) {
  return (
    <ul aria-label={label} className="m-0 grid list-none gap-3 p-0">
      {arrange(lyrics, prefs.full).map(({ section, times }, index) => (
        <li key={index} className="grid gap-2 rounded-lg border border-line bg-surface p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-sm bg-accent-soft px-2 py-0.5 text-xs font-semibold tracking-wide text-accent-soft-text uppercase">{kindLabel(section.kind)}</span>
            {section.label && <span className="text-[0.9375rem] font-semibold">{section.label}</span>}
            {times > 1 && <span aria-label={`Se canta ${times} veces`} className="ml-auto font-mono text-[0.8125rem] font-medium text-text-2">×{times}</span>}
          </div>
          {section.chordPro && prefs.chords
            ? <div className="grid gap-1">{linesOf(section).map((line, at) => <ChordLine key={at} line={line} />)}</div>
            : <p className="m-0 text-[1.0625rem] leading-[1.65] whitespace-pre-line [overflow-wrap:anywhere] empty:hidden">{wordsOnly(section)}</p>}
        </li>
      ))}
    </ul>
  )
}
