import type { Tx } from './lyrics.js'
import { reanchor } from './reanchor.js'

/**
 * Carries the corrections of an original to the sections its versions still share, inside the transaction that saved it.
 * A version's chords move with their words; a section whose original is gone keeps its text as its own. Every touched
 * version moves its lyrics version, so an editor open on the old text is told instead of overwriting the correction.
 */
export async function followOriginal(tx: Tx, songId: string, original: ReadonlyArray<{ ref: string; text: string }>) {
  const versions = await tx.$queryRaw<Array<{ id: string }>>`SELECT l.id FROM "SongLyrics" l JOIN "Song" s ON s.id = l."songId" WHERE s."baseSongId" = ${songId} ORDER BY l.id FOR UPDATE OF l`
  const texts = new Map(original.map(section => [section.ref, section.text]))
  for (const { id } of versions) {
    const shared = await tx.lyricsSection.findMany({ where: { lyricsId: id, baseRef: { not: null }, ownText: false }, select: { id: true, baseRef: true, text: true, chordPro: true, reviewChords: true } })
    let touched = false
    for (const section of shared) {
      const text = texts.get(section.baseRef!)
      if (text === section.text) continue
      const moved = text === undefined || section.chordPro === null ? null : reanchor(section.chordPro, text)
      const data = text === undefined ? { ownText: true } : { text, ...(moved ? { chordPro: moved.chordPro, reviewChords: section.reviewChords || moved.review } : {}) }
      await tx.lyricsSection.update({ where: { id: section.id }, data, select: { id: true } })
      touched = true
    }
    if (touched) await tx.songLyrics.update({ where: { id }, data: { version: { increment: 1 } }, select: { id: true } })
  }
}
