import { generalSongs } from './song-scope.js'
import { z } from 'zod'
import { parseKey } from './chord-rules.js'
import type { PrismaClient } from './generated/prisma/client.ts'
import { replace, type Tx } from './lyrics.js'
import { keptOrder, lyricsBody } from './lyrics-rules.js'
import { nameKey } from './people-rules.js'
import { newSongBody } from './setlist-rules.js'

const songRef = z.strictObject({ title: z.string(), author: z.string() })
/**
 * One change to the library. `song` finds its song by `find` (it must exist) or, without it, by its own title and
 * author (created when absent); it sets the title and author (only with `find`) and the key. A song without lyrics gets
 * the ones of `copyLyricsFrom` or, without it, its title as its only section. Without `key` the stored one stays. `delete` removes an unused song.
 */
export const planStep = z.discriminatedUnion('op', [
  newSongBody.extend({ op: z.literal('song'), find: songRef.optional(), key: z.string().refine(value => parseKey(value) !== null).optional(), copyLyricsFrom: songRef.optional() }),
  z.strictObject({ op: z.literal('delete'), find: songRef }),
])
export type PlanStep = z.input<typeof planStep>
export type PlanOutcome = 'created' | 'updated' | 'deleted' | 'missing' | 'collision' | 'in-use' | 'invalid'
export type PlanReport = { applied: boolean; steps: Array<{ label: string; outcome: PlanOutcome }> }

type SongRef = z.infer<typeof songRef>
const problems = new Set<PlanOutcome>(['missing', 'collision', 'in-use', 'invalid'])
const keysOf = (song: SongRef) => ({ titleKey: nameKey(song.title), authorKey: nameKey(song.author) })
const labelOf = (song: SongRef) => song.author ? `${song.title} — ${song.author}` : song.title
const oldestFirst = [{ createdAt: 'asc' }, { id: 'asc' }] as const
const findSong = (tx: Tx, song: SongRef) => tx.song.findFirst({
  where: { ...keysOf(song), ...generalSongs },
  orderBy: [...oldestFirst],
  select: { id: true, lyrics: { select: { version: true, _count: { select: { sections: true } } } }, _count: { select: { entries: true } } },
})

/** The lyrics a song without them receives: a copy of another song's (sections and order) or its title alone. */
async function lyricsFor(tx: Tx, title: string, key: string | undefined, source?: SongRef) {
  if (!source) {
    const verse = await tx.sectionType.findUniqueOrThrow({ where: { system: 'VERSE' }, select: { id: true } })
    return lyricsBody.safeParse({ version: 0, sections: [{ type: verse.id, text: title }], published: false, ...(key ? { key } : {}) })
  }
  const from = await tx.song.findFirst({ where: { ...keysOf(source), ...generalSongs }, orderBy: [...oldestFirst], select: { lyrics: { select: { arrangement: true, sections: { orderBy: { position: 'asc' }, select: { ref: true, typeId: true, label: true, text: true, chordPro: true, repeat: true } } } } } })
  const sections = from?.lyrics?.sections ?? []
  if (sections.length === 0) return null
  const order = keptOrder(from!.lyrics!.arrangement, sections)?.map(entry => ({ section: sections.findIndex(section => section.ref === entry.ref), times: entry.times }))
  return lyricsBody.safeParse({ version: 0, sections: sections.map(({ typeId, label, text, chordPro, repeat }) => ({ type: typeId, label, text, chordPro, repeat })), published: false, ...(key ? { key } : {}), ...(order ? { order } : {}) })
}

async function runStep(tx: Tx, raw: PlanStep): Promise<PlanOutcome> {
  const parsed = planStep.safeParse(raw)
  if (!parsed.success) return 'invalid'
  const step = parsed.data
  if (step.op === 'delete') {
    const song = await findSong(tx, step.find)
    if (!song) return 'missing'
    if (song._count.entries > 0) return 'in-use'
    await tx.songLyrics.deleteMany({ where: { songId: song.id } })
    await tx.song.delete({ where: { id: song.id } })
    return 'deleted'
  }
  const target = await findSong(tx, step.find ?? step)
  if (step.find && !target) return 'missing'
  const write = async (songId: string, version: number) => {
    const body = await lyricsFor(tx, step.title, step.key, step.copyLyricsFrom)
    if (!body) return 'missing'
    if (!body.success) return 'invalid'
    return (await replace(tx, songId, { ...body.data, version })).result === 'ok' ? null : 'invalid'
  }
  if (!target) {
    const song = await tx.song.create({ data: { title: step.title, author: step.author, ...keysOf(step) }, select: { id: true } })
    return await write(song.id, 0) ?? 'created'
  }
  if (step.find) {
    const clash = await tx.song.findFirst({ where: { ...keysOf(step), ...generalSongs, id: { not: target.id } }, select: { id: true } })
    if (clash) return 'collision'
    await tx.song.update({ where: { id: target.id }, data: { title: step.title, author: step.author, ...keysOf(step) } })
  }
  if ((target.lyrics?._count.sections ?? 0) > 0) {
    if (step.key) await tx.songLyrics.update({ where: { songId: target.id }, data: { key: step.key, version: { increment: 1 } } })
    return 'updated'
  }
  return await write(target.id, target.lyrics?.version ?? 0) ?? 'updated'
}

/** Thrown to undo the whole plan: a dry run, or an apply with any problem. */
class Rollback extends Error {}

/**
 * Runs the steps in order in one transaction. Only an apply without any problem is kept: otherwise nothing is
 * written and the report says what each step would do.
 */
export async function applySongPlan(db: PrismaClient, steps: PlanStep[], apply: boolean): Promise<PlanReport> {
  const report: PlanReport = { applied: false, steps: [] }
  await db.$transaction(async tx => {
    for (const step of steps) report.steps.push({ label: labelOf(step.op === 'delete' ? step.find : { title: step.title, author: step.author ?? '' }), outcome: await runStep(tx, step) })
    if (!apply || report.steps.some(item => problems.has(item.outcome))) throw new Rollback()
    report.applied = true
  }, { timeout: 10 * 60_000, maxWait: 10_000 }).catch(error => { if (!(error instanceof Rollback)) throw error })
  return report
}
