import { parseStoredChordPro, serializeChordPro } from './chord-rules.js'

type Word = { start: number; length: number; line: number; same: string }

// Words are compared without accents, case or punctuation: fixing one of those is not a change of word.
const words = (text: string): Word[] => {
  let start = 0
  return text.split('\n').flatMap((content, line) => {
    const found = [...content.matchAll(/\S+/g)].map(match => ({ start: start + match.index, length: match[0].length, line, same: match[0].normalize('NFD').replace(/\p{M}|(?<=[\p{L}\p{N}])\p{P}+|\p{P}+(?=[\p{L}\p{N}])/gu, '').toLowerCase() }))
    start += content.length + 1
    return found
  })
}

/**
 * Where each old word went: the longest common run of words maps one to one; words replaced by the same number of words
 * map in order and are `changed`; anything else has no place in the new text.
 */
function moves(before: Word[], after: Word[]) {
  const common = Array.from({ length: before.length + 1 }, () => new Array<number>(after.length + 1).fill(0))
  for (let i = before.length - 1; i >= 0; i--) for (let j = after.length - 1; j >= 0; j--) common[i]![j] = before[i]!.same === after[j]!.same ? common[i + 1]![j + 1]! + 1 : Math.max(common[i + 1]![j]!, common[i]![j + 1]!)
  const moved = new Map<number, { to: Word; changed: boolean }>()
  let gap = { i: 0, j: 0 }
  const close = (i: number, j: number) => {
    if (i - gap.i === j - gap.j) for (let k = 0; k < i - gap.i; k++) moved.set(gap.i + k, { to: after[gap.j + k]!, changed: true })
  }
  for (let i = 0, j = 0; i < before.length && j < after.length;) {
    if (before[i]!.same === after[j]!.same) {
      close(i, j)
      moved.set(i, { to: after[j]!, changed: false })
      gap = { i: ++i, j: ++j }
    } else if (common[i + 1]![j]! >= common[i]![j + 1]!) i++
    else j++
  }
  // What is left after the last common word is one last gap.
  close(before.length, after.length)
  return moved
}

/**
 * Moves the chords of a section onto a corrected text, each with its word. A chord with no word to go to is dropped, and
 * `review` says someone has to look: after a replaced word or a dropped chord.
 */
export function reanchor(chordPro: string, text: string): { chordPro: string | null; review: boolean } {
  const parsed = parseStoredChordPro(chordPro)
  if (!parsed.ok) return { chordPro: null, review: true }
  const before = words(parsed.text)
  const after = words(text)
  const moved = moves(before, after)
  let review = false
  const chords = parsed.chords.flatMap(({ offset, chord }) => {
    const line = parsed.text.slice(0, offset).split('\n').length - 1
    // The word it sits on or comes before in its line; after the last one, that last word.
    let at = before.findIndex(word => word.line === line && offset < word.start + word.length)
    if (at < 0) at = before.findLastIndex(word => word.line === line)
    const target = moved.get(at)
    if (!target) { review = true; return [] }
    review ||= target.changed
    const from = before[at]!
    const delta = offset - from.start
    const inside = delta >= from.length ? target.to.length : Math.min(delta, target.to.length)
    return [{ offset: Math.max(target.to.start + inside, 0), chord }]
  }).sort((a, b) => a.offset - b.offset)
  return { chordPro: chords.length > 0 ? serializeChordPro(text, chords) : null, review }
}
