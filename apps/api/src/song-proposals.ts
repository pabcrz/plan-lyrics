import { Hono } from 'hono'
import { z } from 'zod'
import { guarded } from './active-guard.js'
import { sectionCopy, toGeneral } from './church-version.js'
import { Prisma, type PrismaClient } from './generated/prisma/client.ts'
import { clientSection, lyricsSelect, type Tx } from './lyrics.js'
import { orderOf } from './lyrics-rules.js'
import { lockChurch } from './participation-generation.js'
import { platformOwned } from './platform-people.js'
import { tellChurch, tellOwner, type PushSender } from './push.js'
import { newSongBody } from './setlist-rules.js'
import { requireSession, type SessionConfig, type SessionEnvironment } from './session.js'
import { generalSongs } from './song-scope.js'
import { enterGeneral, sameSong } from './songs.js'

const decisionBody = z.discriminatedUnion('decision', [
  z.strictObject({ decision: z.literal('reject') }),
  z.strictObject({ decision: z.literal('replace'), seen: z.string().min(1).max(300) }),
  z.strictObject({ decision: z.literal('add'), seen: z.string().min(1).max(300), title: newSongBody.shape.title.optional() }),
])

const kindOf = (song: { baseSongId: string | null; replacesSongId: string | null }) =>
  song.replacesSongId ? 'version' as const : song.baseSongId ? 'arrangement' as const : 'new' as const

const reviewSelect = { title: true, author: true, bpm: true, links: true, updatedAt: true, lyrics: { select: lyricsSelect } } as const
type Reviewed = Prisma.SongGetPayload<{ select: typeof reviewSelect }>

/** What the reviewer has on screen: any later change of the song or of the original it is compared with makes another one. */
const seenOf = (...songs: Array<Reviewed | null>) => songs.map(song => song ? `${song.updatedAt.toISOString()}/${song.lyrics?.version ?? 0}` : '-').join('|')

/** The proposed song and the General one it is compared with: the one it stands in place of, or the original of the arrangement. */
async function readReview(db: Pick<PrismaClient, 'song'>, songId: string) {
  const { baseSongId, replacesSongId, ...song } = await db.song.findUniqueOrThrow({ where: { id: songId }, select: { ...reviewSelect, baseSongId: true, replacesSongId: true } })
  const originalId = replacesSongId ?? baseSongId
  const original = originalId ? await db.song.findUniqueOrThrow({ where: { id: originalId }, select: reviewSelect }) : null
  return { kind: kindOf({ baseSongId, replacesSongId }), song, original, seen: seenOf(song, original) }
}

/** A song as the review shows it. Beside an original, each section says how it differs from its own there. */
function presentSong({ lyrics, title, author, bpm, links }: Reviewed, original?: Reviewed | null) {
  const before = new Map((original?.lyrics?.sections ?? []).map(section => [section.ref, section]))
  const sections = (lyrics?.sections ?? []).map(section => {
    const same = before.get(section.ref)
    const differs = !original ? undefined : !same ? 'new' as const : same.text !== section.text ? 'text' as const : same.chordPro !== section.chordPro ? 'chords' as const : undefined
    return { ...clientSection(section), ...(differs ? { differs } : {}) }
  })
  return { title, author, bpm, links, published: lyrics?.published ?? false, key: lyrics?.key ?? null, sections, order: orderOf(lyrics?.arrangement, sections) }
}

/**
 * The General song takes the content of the version, and the church goes back to it: its setlists, repertoire marks and
 * the keys and notes of its members move there, and the version disappears. What the version left blank stays as it was.
 */
async function replaceOriginal(tx: Tx, versionId: string, targetId: string, churchId: string) {
  // A song appears once per setlist, so a service with both cannot be moved.
  if (await tx.service.count({ where: { AND: [{ setlist: { some: { songId: versionId } } }, { setlist: { some: { songId: targetId } } }] } }) > 0) return 'Both in service' as const
  const { lyrics, title, titleKey, author, authorKey, bpm, links, baseSongId } = await tx.song.findUniqueOrThrow({
    where: { id: versionId },
    select: { title: true, titleKey: true, author: true, authorKey: true, bpm: true, links: true, baseSongId: true, lyrics: { select: { published: true, key: true, arrangement: true, sections: { orderBy: { position: 'asc' }, select: sectionCopy } } } },
  })
  // As when a song is added: General does not end up with two of the same name. One that keeps its name repeats nothing new.
  const target = await tx.song.findUniqueOrThrow({ where: { id: targetId }, select: { titleKey: true, authorKey: true } })
  const keys = { titleKey, authorKey: author ? authorKey : target.authorKey }
  if ((keys.titleKey !== target.titleKey || keys.authorKey !== target.authorKey) && await sameSong(tx, keys, generalSongs, targetId)) return 'Song exists' as const

  await tx.service.updateMany({ where: { setlist: { some: { songId: versionId } } }, data: { setlistVersion: { increment: 1 } } })
  await tx.setlistEntry.updateMany({ where: { songId: versionId }, data: { songId: targetId } })
  // The last notice names the songs by id: it is the same song, so nobody should hear that the list changed.
  await tx.$executeRaw`UPDATE "Service" SET notified = replace(notified::text, ${versionId}, ${targetId})::jsonb WHERE "churchId" = ${churchId} AND notified::text LIKE ${`%${versionId}%`}`
  if (await tx.churchSong.count({ where: { churchId, songId: versionId } }) > 0) {
    await tx.churchSong.deleteMany({ where: { churchId, songId: targetId } })
    await tx.churchSong.updateMany({ where: { churchId, songId: versionId }, data: { songId: targetId } })
  }
  // The version began with a copy of what its members kept. Whoever has nothing there now removed it: the older one on the
  // General song must not come back, unless it also serves them in another church.
  await tx.$executeRaw`DELETE FROM "SongPreference" old USING "Song" v, "Membership" m WHERE old."songId" = ${targetId} AND v.id = ${versionId} AND old."updatedAt" <= v."createdAt"
    AND m."userId" = old."userId" AND m."churchId" = ${churchId} AND m."createdAt" <= v."createdAt"
    AND NOT EXISTS (SELECT 1 FROM "SongPreference" mine WHERE mine."songId" = v.id AND mine."userId" = old."userId")
    AND NOT EXISTS (SELECT 1 FROM "Membership" other WHERE other."userId" = old."userId" AND other."churchId" <> ${churchId})`
  // A person may keep a key for both songs (they were copied, and some belong to two churches): the newest one stays.
  await tx.$executeRaw`DELETE FROM "SongPreference" old USING "SongPreference" mine WHERE old."songId" = ${targetId} AND mine."songId" = ${versionId} AND mine."userId" = old."userId" AND mine."updatedAt" >= old."updatedAt"`
  await tx.$executeRaw`UPDATE "SongPreference" mine SET "songId" = ${targetId} WHERE mine."songId" = ${versionId} AND NOT EXISTS (SELECT 1 FROM "SongPreference" old WHERE old."songId" = ${targetId} AND old."userId" = mine."userId")`
  // Deleting the version would take the history of its proposals with it.
  await tx.songProposal.updateMany({ where: { songId: versionId }, data: { songId: targetId } })
  await tx.songLyrics.deleteMany({ where: { songId: versionId } })
  await tx.song.delete({ where: { id: versionId }, select: { id: true } })

  await tx.song.update({ where: { id: targetId }, data: { title, titleKey, ...(author ? { author, authorKey } : {}), ...(bpm === null ? {} : { bpm }), ...(links.length ? { links } : {}), pending: false }, select: { id: true } })
  if (!lyrics?.sections.length) {
    // Only a key: it holds while General has no lyrics; the chords it wrote later are in its own key.
    if (lyrics?.key && await tx.lyricsSection.count({ where: { lyrics: { songId: targetId } } }) === 0) {
      await tx.songLyrics.upsert({ where: { songId: targetId }, select: { id: true }, create: { songId: targetId, published: lyrics.published, key: lyrics.key }, update: { key: lyrics.key, version: { increment: 1 } } })
    }
    return null
  }
  // The sections keep their refs, which the orders of the setlists name. Those of a root original derive from no other.
  const isRoot = baseSongId === targetId
  const sections = { create: isRoot ? lyrics.sections.map(section => ({ ...section, baseRef: null, ownText: false })) : lyrics.sections }
  const content = { ...(lyrics.key === null ? {} : { key: lyrics.key }), arrangement: (lyrics.arrangement ?? Prisma.DbNull) as Prisma.InputJsonValue | typeof Prisma.DbNull }
  await tx.lyricsSection.deleteMany({ where: { lyrics: { songId: targetId } } })
  await tx.songLyrics.upsert({
    where: { songId: targetId }, select: { id: true },
    create: { songId: targetId, published: lyrics.published, ...content, sections },
    // Published in either stays published: the links of the church already show it.
    update: { version: { increment: 1 }, ...(lyrics.published ? { published: true } : {}), ...content, sections },
  })
  // Unlike a correction, a replacement does not reach the other versions: where the text changed, theirs becomes their own.
  if (isRoot) {
    await tx.$executeRaw`UPDATE "LyricsSection" s SET "ownText" = true FROM "SongLyrics" l JOIN "Song" v ON v.id = l."songId"
      WHERE s."lyricsId" = l.id AND v."baseSongId" = ${targetId} AND s."baseRef" IS NOT NULL AND NOT s."ownText"
      AND NOT EXISTS (SELECT 1 FROM "LyricsSection" o JOIN "SongLyrics" ol ON ol.id = o."lyricsId" WHERE ol."songId" = ${targetId} AND o.ref = s."baseRef" AND o.text = s.text)`
  }
  return null
}

/** «Propuestas de canto»: a church sends one of its songs to General and the platform owner decides. */
export function songProposalRoutes(config: SessionConfig, db?: PrismaClient, push?: PushSender) {
  const routes = new Hono<SessionEnvironment>()
  const send = '/api/songs/:songId/proposal'
  const base = '/api/platform/song-proposals'
  for (const path of [send, base, `${base}/*`]) {
    routes.use(path, requireSession(config))
    routes.use(path, async (c, next) => { await next(); c.header('Cache-Control', 'no-store') })
  }

  // 201 when it is sent, 200 when it already was. Editing the song afterwards needs no new one: the current song is reviewed.
  routes.post(send, guarded(db, 'song_proposal_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const songId = c.req.param('songId')!
    const user = await db.user.findUniqueOrThrow({ where: { clerkSubject: c.get('clerkSubject') }, select: { id: true } })
    const outcome = await db.$transaction(async tx => {
      // The row lock makes two sends at once end with one proposal.
      await tx.$queryRaw`SELECT id FROM "Song" WHERE id = ${songId} FOR UPDATE`
      const song = await tx.song.findFirst({ where: { id: songId, churchId: church.churchId }, select: { title: true, churchId: true, baseSongId: true, replacesSongId: true, base: { select: { churchId: true } } } })
      if (!song) return 'missing' as const
      if (toGeneral(song) === 'original') return 'original' as const
      if (await tx.songProposal.findFirst({ where: { songId, status: 'PENDING' }, select: { id: true } })) return 'sent' as const
      const originalId = song.replacesSongId ?? song.baseSongId
      const original = originalId ? await tx.songLyrics.findUnique({ where: { songId: originalId }, select: { version: true } }) : null
      await tx.songProposal.create({ data: { songId, churchId: church.churchId, proposedById: user.id, baseLyricsVersion: originalId ? original?.version ?? 0 : null }, select: { id: true } })
      return song
    })
    if (outcome === 'missing') return c.json({ error: 'Not found' }, 404)
    if (outcome === 'original') return c.json({ error: 'Original in church' }, 409)
    if (outcome === 'sent') return c.json({ status: 'sent' })
    await tellOwner(db, push, user.id, `${church.name} propone un canto para General: ${outcome.title}`, '/propuestas-de-cantos')
    return c.json({ status: 'sent' }, 201)
  }))

  routes.get(base, platformOwned(db, 'song_proposals_failed', async (c, db) => {
    const rows = await db.songProposal.findMany({ where: { status: 'PENDING' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, createdAt: true, church: { select: { name: true } }, song: { select: { title: true, author: true, baseSongId: true, replacesSongId: true } } } })
    return c.json(rows.map(({ id, createdAt, church, song }) => ({ id, kind: kindOf(song), title: song.title, author: song.author, church: church.name, sentAt: createdAt })))
  }))

  routes.get(`${base}/:proposalId`, platformOwned(db, 'song_proposal_read_failed', async (c, db) => {
    const found = await db.$transaction(async tx => {
      const row = await tx.songProposal.findFirst({ where: { id: c.req.param('proposalId')!, status: 'PENDING' }, select: { songId: true, createdAt: true, baseLyricsVersion: true, church: { select: { name: true } } } })
      return row && { row, review: await readReview(tx, row.songId) }
    }, { isolationLevel: 'RepeatableRead' })
    if (!found) return c.json({ error: 'Not found' }, 404)
    const { row, review: { kind, song, original, seen } } = found
    return c.json({
      kind, church: row.church.name, sentAt: row.createdAt, seen,
      // General moved on since it was sent: accepting it as a replacement would undo that.
      originalChanged: original !== null && row.baseLyricsVersion !== (original.lyrics?.version ?? 0),
      song: presentSong(song, original), original: original && presentSong(original),
    })
  }))

  routes.post(`${base}/:proposalId/decision`, platformOwned(db, 'song_proposal_decision_failed', async (c, db) => {
    const parsed = decisionBody.safeParse(await c.req.json().catch(() => undefined))
    if (!parsed.success) return c.json({ error: 'Invalid request' }, 400)
    const body = parsed.data
    const where = { id: c.req.param('proposalId')! }
    const user = await db.user.findUniqueOrThrow({ where: { clerkSubject: c.get('clerkSubject') }, select: { id: true } })
    let notice: { churchId: string; title: string; songId: string } | undefined
    const refused = await db.$transaction(async tx => {
      const row = await tx.songProposal.findUnique({ where, select: { churchId: true } })
      if (!row) return { status: 404 as const, error: 'Not found' }
      // The church first, as every change to its services does; it also makes two decisions at once end with one winner.
      await lockChurch(tx, row.churchId)
      const { status, songId, song: { title } } = await tx.songProposal.findUniqueOrThrow({ where, select: { status: true, songId: true, song: { select: { title: true } } } })
      if (status !== 'PENDING') return { status: 409 as const, error: 'Already resolved' }
      notice = { churchId: row.churchId, title, songId }
      const resolved = { resolvedById: user.id, resolvedAt: new Date() }
      if (body.decision === 'reject') {
        await tx.songProposal.update({ where, data: { status: 'REJECTED', ...resolved }, select: { id: true } })
        return null
      }
      // The songs, then the lyrics of the root original, then those of its versions: the order in which saving locks them.
      const { baseSongId, replacesSongId } = await tx.song.findUniqueOrThrow({ where: { id: songId }, select: { baseSongId: true, replacesSongId: true } })
      await tx.$queryRaw`SELECT id FROM "Song" WHERE id IN (${Prisma.join([songId, baseSongId ?? songId, replacesSongId ?? songId])}) ORDER BY id FOR UPDATE`
      await tx.$queryRaw`SELECT id FROM "SongLyrics" WHERE "songId" = ${baseSongId ?? songId} FOR UPDATE`
      if (baseSongId) await tx.$queryRaw`SELECT l.id FROM "SongLyrics" l JOIN "Song" s ON s.id = l."songId" WHERE s."baseSongId" = ${baseSongId} ORDER BY l.id FOR UPDATE OF l`
      if ((await readReview(tx, songId)).seen !== body.seen) return { status: 409 as const, error: 'Proposal changed' }
      // A replacement leaves the church on the General song.
      if (body.decision === 'replace' && replacesSongId) notice.songId = replacesSongId
      if (body.decision === 'add') return enterGeneral(tx, songId, { resolvedById: user.id, title: body.title, asVersion: true })
      if (!replacesSongId) return { status: 409 as const, error: 'Nothing to replace' }
      const problem = await replaceOriginal(tx, songId, replacesSongId, row.churchId)
      if (problem) return { status: 409 as const, error: problem }
      await tx.songProposal.update({ where, data: { status: 'ACCEPTED_REPLACE', ...resolved }, select: { id: true } })
      return null
    })
    if (refused) {
      const { status, ...answer } = refused
      return c.json(answer, status)
    }
    const { churchId, title, songId } = notice!
    await tellChurch(db, push, churchId, user.id, body.decision === 'reject' ? `General no aceptó «${title}»; sigue en tu iglesia` : `General aceptó «${title}»`, songId)
    return c.json({ ok: true })
  }))
  return routes
}
