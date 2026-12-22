import { generalSongs } from './song-scope.js'
import type { PrismaClient } from './generated/prisma/client.ts'
import { convertCho, type SectionCatalog } from './import-cho.js'
import { replace, type Tx } from './lyrics.js'
import { lyricsBody } from './lyrics-rules.js'
import { nameKey } from './people-rules.js'

export type ImportFile = { file: string; content: string }
export type ImportReport = {
  created: number
  filled: number
  /** The song already has lyrics: nothing is written. */
  skipped: Array<{ file: string }>
  ambiguous: Array<{ file: string }>
  problems: Array<{ file: string; reason: 'empty' | 'invalid' | 'changed' }>
}
type Outcome = 'created' | 'filled' | 'skipped' | 'ambiguous' | 'empty' | 'invalid' | 'changed'

/** Thrown at the end of a dry run to undo everything it wrote. */
class DryRun extends Error {}

const lyricless = { OR: [{ lyrics: { is: null } }, { lyrics: { sections: { none: {} } } }] }

/** Imports one file: finds its song (or creates it) and gives it lyrics only when it has none. Never publishes. */
async function importOne(tx: Tx, { file, content }: ImportFile, catalog: SectionCatalog): Promise<Outcome> {
  const converted = convertCho(file, content, catalog)
  if (!converted.ok) return 'empty'
  const parsed = lyricsBody.safeParse({ version: 0, sections: converted.sections, ...(converted.order ? { order: converted.order } : {}), published: false })
  if (!parsed.success) return 'invalid'
  const keys = { titleKey: nameKey(converted.title), authorKey: nameKey(converted.author) }
  const write = async (songId: string, version: number) => (await replace(tx, songId, { ...parsed.data, version })).result === 'ok'

  const exact = await tx.song.findFirst({ where: { ...keys, ...generalSongs }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, lyrics: { select: { version: true, _count: { select: { sections: true } } } } } })
  if (exact) {
    if ((exact.lyrics?._count.sections ?? 0) > 0) return 'skipped'
    return await write(exact.id, exact.lyrics?.version ?? 0) ? 'filled' : 'changed'
  }
  // Without an exact match, a song of the same title without lyrics is the one: a file without author fits any author, a file with one only a song without it.
  const candidates = await tx.song.findMany({ where: { titleKey: keys.titleKey, ...generalSongs, ...(keys.authorKey ? { authorKey: '' } : {}), ...lyricless }, select: { id: true, lyrics: { select: { version: true } } } })
  if (candidates.length > 1) return 'ambiguous'
  if (candidates[0]) return await write(candidates[0].id, candidates[0].lyrics?.version ?? 0) ? 'filled' : 'changed'
  const song = await tx.song.create({ data: { title: converted.title, author: converted.author, ...keys }, select: { id: true } })
  if (await write(song.id, 0)) return 'created'
  await tx.song.delete({ where: { id: song.id } })
  return 'changed'
}

/**
 * Imports the files in name order. With `apply` false nothing stays written: the whole run happens in one transaction
 * that is undone at the end, so two files of the same song behave exactly as they will when applied.
 */
export async function importSongs(db: PrismaClient, files: ImportFile[], apply: boolean): Promise<ImportReport> {
  const sorted = [...files].sort((a, b) => a.file < b.file ? -1 : a.file > b.file ? 1 : 0)
  const report: ImportReport = { created: 0, filled: 0, skipped: [], ambiguous: [], problems: [] }
  const record = (file: string, outcome: Outcome) => {
    if (outcome === 'created' || outcome === 'filled') report[outcome] += 1
    else if (outcome === 'skipped' || outcome === 'ambiguous') report[outcome].push({ file })
    else report.problems.push({ file, reason: outcome })
  }
  // The headings of the files are read with the section types of the library.
  const catalog = await db.sectionType.findMany({ select: { id: true, name: true, keywords: true, system: true } })
  if (apply) {
    for (const item of sorted) record(item.file, await db.$transaction(tx => importOne(tx, item, catalog)))
    return report
  }
  await db.$transaction(async tx => {
    for (const item of sorted) record(item.file, await importOne(tx, item, catalog))
    throw new DryRun()
  }, { timeout: 10 * 60_000, maxWait: 10_000 }).catch(error => { if (!(error instanceof DryRun)) throw error })
  return report
}
