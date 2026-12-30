import { Segmented, Switch, TextSize } from '../ui'
import { cx } from '../ui/cx'
import { ChordLine, linesOf } from './ChordParts'
import { sectionName, type Lyrics, type Section } from './lyrics-model'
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

/** Las secciones de un canto en su orden, con o sin acordes. `dense`: un solo panel sin tarjeta por sección, para leer en vivo con menos desplazamiento. `noteOf`: una nota junto al nombre de la sección. */
export function SongSections({ lyrics, prefs, label, dense = false, noteOf }: { lyrics: Pick<Lyrics, 'sections' | 'order'>; prefs: ViewPrefs; label: string; dense?: boolean; noteOf?: (section: Section) => string | undefined }) {
  return (
    <ul aria-label={label} className={cx('m-0 grid list-none', dense ? 'gap-4 rounded-lg bg-surface px-4 py-3' : 'gap-3 p-0')}>
      {arrange(lyrics, prefs.full).map(({ section, times }, index) => (
        <li key={index} data-part={sectionName(section)} className={dense ? 'grid gap-0.5' : 'grid gap-2 rounded-lg bg-surface p-4'}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-display text-base leading-tight font-extrabold text-accent">{sectionName(section)}</span>
            {noteOf?.(section) && <span className="rounded-full border border-line-strong bg-surface-2 px-2.5 text-[0.8125rem] font-medium text-text-2">{noteOf(section)}</span>}
            {times > 1 && <span aria-label={`Se canta ${times} veces`} className="ml-auto rounded-full bg-accent-soft px-2.5 py-0.5 text-sm font-bold text-accent-soft-text">×{times}</span>}
          </div>
          {section.chordPro && prefs.chords
            ? <div className="grid gap-1">{linesOf(section).map((line, at) => <ChordLine key={at} line={line} />)}</div>
            : <p className={cx('m-0 font-lyrics text-lyrics whitespace-pre-line [overflow-wrap:anywhere] empty:hidden', dense ? 'leading-[1.5]' : 'leading-[1.65]')}>{wordsOnly(section)}</p>}
        </li>
      ))}
    </ul>
  )
}
