import { parseLines, segments, type Line } from './chords'
import type { Section } from './lyrics-model'

/** Las líneas de una sección: con acordes, partidas donde cae cada uno; sin ellos, el texto tal cual (los corchetes son texto). */
export const linesOf = (section: Pick<Section, 'text' | 'chordPro'>): Line[] =>
  section.chordPro ? parseLines(section.chordPro) : section.text.split('\n').map((text) => ({ text, chords: [] }))

/**
 * Una línea con cada acorde sobre la sílaba donde cae: la línea se parte en tramos «acorde + texto hasta el siguiente
 * acorde» apilados, así la alineación no depende de una fuente monoespaciada.
 */
export function ChordLine({ line, chordClass = 'text-accent' }: { line: Line; chordClass?: string }) {
  const parts = segments(line)
  // En una línea de puros acordes, los espacios que los separan no deben ocupar un renglón.
  const wordsHeight = line.text.trim() ? '' : 'h-0'
  return (
    <p className="m-0 min-h-[1.5em] leading-none [overflow-wrap:anywhere]">
      {parts.length === 0 && <span className="font-lyrics text-lyrics leading-normal">&nbsp;</span>}
      {parts.map((part, index) => (
        <span key={index} className="inline-flex flex-col align-top whitespace-pre-wrap">
          {part.chord === null
            ? <span aria-hidden="true" className="min-h-[1.5em] font-lyrics text-chord leading-normal" />
            : <span className={`min-h-[1.5em] self-start pr-[0.6em] font-lyrics text-chord leading-normal font-semibold ${chordClass}`}>{part.chord}</span>}
          <span className={`${wordsHeight} font-lyrics text-lyrics leading-normal`}>{part.text}</span>
        </span>
      ))}
    </p>
  )
}
