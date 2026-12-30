import { randomUUID } from 'node:crypto'
import { Hono, type Context } from 'hono'
import { Prisma, type PrismaClient } from './generated/prisma/client.ts'
import { canEditSong, churchVersion, editorRights, toGeneral } from './church-version.js'
import { safeErrorCode } from './errors.js'
import { followOriginal } from './follow-original.js'
import { nameKey } from './people-rules.js'
import { chordSuffixBody, lyricsBodySchema, sectionTypeBody, sectionTypeConflict, sectionTypePatch, orderOf, transposeLyrics, transposeQuery, type LyricsBody } from './lyrics-rules.js'
import { notReplaced, visibleSongs } from './song-scope.js'
import { activeChurch, type Active } from './active-guard.js'
import { requireSession, type SessionConfig, type SessionEnvironment } from './session.js'

export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0]

const sectionSelect = { ref: true, typeId: true, type: { select: { name: true } }, label: true, text: true, chordPro: true, repeat: true, baseRef: true, ownText: true, reviewChords: true } as const
export const lyricsSelect = { version: true, published: true, key: true, arrangement: true, sections: { orderBy: { position: 'asc' }, select: sectionSelect } } as const

/** A stored section as clients see it: its type's id and name instead of the relation, and the marks of a version only when set. */
// `baseRef` stays in the server.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const clientSection = <T extends { typeId: string; type: { name: string }; baseRef: string | null; ownText: boolean; reviewChords: boolean }>({ typeId, type, baseRef: _baseRef, ownText, reviewChords, ...section }: T) =>
  ({ ...section, type: typeId, typeName: type.name, ...(ownText ? { ownText } : {}), ...(reviewChords ? { reviewChords } : {}) })

/**
 * What the caller may do with the library: the owner, the library editors and the administrators and editors of a church
 * write (which song each one changes is `canEditSong`); whoever belongs to at least one church reads. `userId` is the
 * caller's account, `null` without one.
 */
export async function libraryAccess(db: PrismaClient, subject: string) {
  const user = await db.user.findUnique({ where: { clerkSubject: subject }, select: { id: true, libraryEditor: true, ownership: { select: { id: true } }, memberships: { select: { role: true } } } })
  if (!user) return { read: false, write: false, userId: null }
  const write = user.libraryEditor || Boolean(user.ownership) || user.memberships.some(({ role }) => role === 'ADMIN' || role === 'EDITOR')
  return { read: write || user.memberships.length > 0, write, userId: user.id }
}

/**
 * The lyrics of a song as the client sees it; a song without lyrics answers an empty, unpublished version 0. With a
 * `transposition` the chords and the key are calculated for this answer only: nothing is stored. `'impossible'`
 * means the request cannot be done (for example a target key of another mode).
 */
async function readLyrics(db: Pick<PrismaClient, 'song'>, songId: string, scope: Prisma.SongWhereInput, canEdit: boolean, transposition: { semitones?: number; toKey?: string } | null = null) {
  const song = await db.song.findFirst({ where: { id: songId, ...scope }, select: { title: true, author: true, bpm: true, links: true, visibleToCongregation: true, pending: true, lyrics: { select: lyricsSelect } } })
  if (!song) return null
  const sections = (song.lyrics?.sections ?? []).map(clientSection)
  const stored = { title: song.title, author: song.author, bpm: song.bpm, links: song.links, visibleToCongregation: song.visibleToCongregation, ...(song.pending ? { pending: true } : {}), version: song.lyrics?.version ?? 0, published: song.lyrics?.published ?? false, key: song.lyrics?.key ?? null, canEdit, sections, order: orderOf(song.lyrics?.arrangement, sections) }
  if (!transposition) return stored
  const moved = transposeLyrics(stored.key, stored.sections, transposition)
  return moved ? { ...stored, key: moved.key, semitones: moved.semitones, sections: moved.sections } : 'impossible' as const
}

/**
 * Replaces the whole lyrics under the row lock of its song's lyrics, comparing the version the client read. A lyrics
 * that does not exist yet is version 0; two creations at once end with one winner (the unique song id).
 */
export async function replace(tx: Tx, songId: string, body: LyricsBody) {
  const song = await tx.song.findUnique({ where: { id: songId }, select: { baseSongId: true } })
  if (!song) return { result: 'missing' as const }
  const [current] = await tx.$queryRaw<Array<{ id: string; version: number; arrangement: unknown }>>`SELECT id, version, arrangement FROM "SongLyrics" WHERE "songId" = ${songId} FOR UPDATE`
  if ((current?.version ?? 0) !== body.version) return { result: 'stale' as const, version: current?.version ?? 0 }
  const types = [...new Set(body.sections.map(section => section.type))]
  if (await tx.sectionType.count({ where: { id: { in: types } } }) !== types.length) return { result: 'invalid' as const }
  // A client that does not know about chords omits `chordPro`. Then a section keeps its chords only in the same
  // position and with the identical text; if any stored chorded section would change, move or vanish, nothing is
  // written and the client must resend it (with `chordPro: null` to remove the chords on purpose).
  const previous = current ? await tx.lyricsSection.findMany({ where: { lyricsId: current.id }, orderBy: { position: 'asc' }, select: sectionSelect }) : []
  if (body.sections.some(section => section.chordPro === undefined)) {
    const affected = previous.flatMap((old, position) => {
      const next = body.sections[position]
      return old.chordPro === null || (next && (next.chordPro !== undefined || next.text === old.text)) ? [] : [{ position, type: old.typeId, typeName: old.type.name, label: old.label }]
    })
    if (affected.length > 0) return { result: 'chords' as const, sections: affected }
  }
  // A section without `ref` keeps the one of the identical text in its position; otherwise it is a new one.
  const taken = new Set(body.sections.flatMap(section => section.ref ?? []))
  const rows = body.sections.map(({ chordPro, ref, type, reviewed, ...section }, position) => {
    const same = previous[position]?.text === section.text ? previous[position] : undefined
    const kept = same && !taken.has(same.ref) ? same.ref : randomUUID()
    return { reviewed, row: { ...section, typeId: type, ref: ref ?? kept, position, chordPro: chordPro === undefined ? (same ? same.chordPro : null) : chordPro } }
  })
  // In a version, a section stays tied to its section of the original by its ref; its text is its own once it differs.
  const stored = new Map(previous.map(section => [section.ref, section]))
  const original = song.baseSongId ? new Map((await tx.lyricsSection.findMany({ where: { lyrics: { songId: song.baseSongId } }, select: { ref: true, text: true } })).map(section => [section.ref, section.text])) : null
  const marked = rows.map(({ row, reviewed }) => {
    const before = stored.get(row.ref)
    const baseRef = before?.baseRef ?? null
    return { ...row, baseRef, ownText: baseRef !== null && original?.get(baseRef) !== row.text, reviewChords: Boolean(!reviewed && before?.reviewChords && before.text === row.text && before.chordPro === row.chordPro) }
  })
  // A client that does not know about orders omits it: the stored one survives only while no section was added or removed.
  const arrangement = body.order !== undefined ? body.order.map(({ section, times }) => ({ ref: marked[section]!.ref, times }))
    : rows.length === previous.length ? current?.arrangement : undefined
  const order = Array.isArray(arrangement) && arrangement.length > 0 ? arrangement as Prisma.InputJsonValue : Prisma.DbNull
  if (!current) {
    await tx.songLyrics.create({ data: { songId, published: body.published ?? body.sections.length > 0, key: body.key ?? null, arrangement: order, sections: { create: marked } }, select: { id: true } })
  } else {
    await tx.lyricsSection.deleteMany({ where: { lyricsId: current.id } })
    await tx.songLyrics.update({
      where: { id: current.id }, select: { id: true },
      data: { version: { increment: 1 }, arrangement: order, ...(body.published === undefined ? {} : { published: body.published }), ...(body.key === undefined ? {} : { key: body.key }), sections: { create: marked } },
    })
  }
  if (!song.baseSongId) await followOriginal(tx, songId, marked)
  return { result: 'ok' as const }
}

const comparable = async (tx: Tx, songId: string) => {
  const lyrics = await tx.songLyrics.findUnique({ where: { songId }, select: lyricsSelect })
  const sections = (lyrics?.sections ?? []).map(({ ref, typeId, label, text, chordPro, repeat }) => ({ ref, typeId, label, text, chordPro, repeat }))
  return JSON.stringify([lyrics?.key ?? null, sections, orderOf(lyrics?.arrangement, sections)])
}

/** Undoes a version that the save did not need, carrying what to answer. */
class NoVersion extends Error {
  constructor(readonly outcome: Awaited<ReturnType<typeof replace>>) { super('no version') }
}

/**
 * A church saving a General song: `replace` over a version created here. A save that is refused or changes no content
 * leaves no version; publishing alone stays on the General song. Once the version exists nothing is written through the
 * General id: its lyrics count their versions apart, so a screen left on General could overwrite the church's work.
 */
async function replaceAsChurch(db: PrismaClient, sourceId: string, churchId: string, body: LyricsBody) {
  try {
    return await db.$transaction(async tx => {
      const version = await churchVersion(tx, sourceId, churchId)
      if (!version.created) return { result: 'replaced' as const, songId: version.id }
      const outcome = await replace(tx, version.id, body)
      if (outcome.result !== 'ok' || await comparable(tx, version.id) === await comparable(tx, sourceId)) throw new NoVersion(outcome)
      return { ...outcome, songId: version.id }
    })
  } catch (error) {
    if (!(error instanceof NoVersion)) throw error
    if (error.outcome.result === 'ok' && body.published !== undefined) await db.songLyrics.updateMany({ where: { songId: sourceId }, data: { published: body.published } })
    return { ...error.outcome, songId: sourceId }
  }
}

export function lyricsRoutes(config: SessionConfig, db?: PrismaClient) {
  const routes = new Hono<SessionEnvironment>()
  const path = '/api/songs/:songId/lyrics'
  routes.use(path, requireSession(config))
  routes.use(path, async (c, next) => { await next(); c.header('Cache-Control', 'no-store') })

  const guard = (event: string, handler: (c: Context<SessionEnvironment>, db: PrismaClient, access: { read: boolean; write: boolean; church?: Active; scope: Prisma.SongWhereInput }) => Promise<Response>) =>
    async (c: Context<SessionEnvironment>) => {
      if (!db) return c.json({ error: 'Access unavailable' }, 503)
      try {
        const subject = c.get('clerkSubject')
        const active = await activeChurch(db, subject, c.req.header('X-Church-Id'))
        const church = typeof active === 'object' ? active : undefined
        return await handler(c, db, { ...await libraryAccess(db, subject), church, scope: visibleSongs(church?.churchId) })
      } catch (error) {
        console.error(JSON.stringify({ event, code: safeErrorCode(error) }))
        return c.json({ error: 'Access unavailable' }, 503)
      }
    }

  routes.get(path, guard('lyrics_read_failed', async (c, db, access) => {
    if (!access.read) return c.json({ error: 'Forbidden' }, 403)
    const query = transposeQuery({ semitones: c.req.query('semitones'), toKey: c.req.query('toKey') })
    if (!query.ok) return c.json({ error: 'Invalid request' }, 400)
    const songId = c.req.param('songId')!
    const song = await db.song.findFirst({ where: { id: songId, ...access.scope }, select: { churchId: true, replacesSongId: true, base: { select: { churchId: true } } } })
    const rights = await editorRights(db, c.get('clerkSubject'))
    const canEdit = Boolean(song) && canEditSong(song!, rights, access.church)
    const lyrics = await readLyrics(db, songId, access.scope, canEdit, query.request)
    if (lyrics === 'impossible') return c.json({ error: 'Invalid request' }, 400)
    if (!lyrics) return c.json({ error: 'Not found' }, 404)
    // `ofChurch` marks a song only this church has; the platform owner also hears whether it can enter General.
    if (canEdit && song!.churchId !== null) {
      const state = rights.owner ? toGeneral(song!) : null
      if (state) return c.json({ ...lyrics, ofChurch: true, toGeneral: state })
      // Everyone else proposes it, and hears how the last proposal went.
      const last = await db.songProposal.findFirst({ where: { songId }, orderBy: { createdAt: 'desc' }, select: { status: true } })
      const propose = last?.status === 'PENDING' ? 'sent' : toGeneral(song!) === 'original' ? 'original' : last?.status === 'REJECTED' ? 'rejected' : 'ready'
      return c.json({ ...lyrics, ofChurch: true, propose })
    }
    // What a church editor needs on a General song: saving will copy it, or the church already has its version.
    if (!canEdit || rights.general) return c.json(lyrics)
    const version = await db.song.findFirst({ where: { churchId: access.church!.churchId, replacesSongId: songId }, select: { id: true } })
    return c.json({ ...lyrics, ...(version ? { replacedBy: version.id } : { makesCopy: true }) })
  }))

  // The whole library with its lyrics in one answer, to read it without network. Same access and shape as a single read.
  const library = '/api/songs/library'
  routes.use(library, requireSession(config))
  routes.use(library, async (c, next) => { await next(); c.header('Cache-Control', 'no-store') })
  routes.get(library, guard('library_read_failed', async (c, db, access) => {
    if (!access.read) return c.json({ error: 'Forbidden' }, 403)
    const { general } = await editorRights(db, c.get('clerkSubject'))
    const songs = await db.song.findMany({ where: { AND: [access.scope, notReplaced(general, access.church?.churchId)] }, orderBy: [{ titleKey: 'asc' }, { authorKey: 'asc' }], select: { id: true, title: true, author: true, lyrics: { select: lyricsSelect } } })
    return c.json(songs.map(({ lyrics, ...song }) => {
      if (!lyrics) return { ...song, lyrics: null }
      const sections = lyrics.sections.map(clientSection)
      return { ...song, lyrics: { key: lyrics.key, order: orderOf(lyrics.arrangement, sections), sections } }
    }))
  }))

  // Refused before anything else is looked at: a caller who may not edit learns nothing about the song or the body.
  routes.put(path, guard('lyrics_write_failed', async (c, db, access) => {
    if (!access.write) return c.json({ error: 'Forbidden' }, 403)
    const songId = c.req.param('songId')!
    const song = await db.song.findFirst({ where: { id: songId, ...access.scope }, select: { churchId: true } })
    if (!song) return c.json({ error: 'Not found' }, 404)
    const rights = await editorRights(db, c.get('clerkSubject'))
    if (!canEditSong(song, rights, access.church)) return c.json({ error: 'Forbidden' }, 403)
    const accepted = new Set((await db.acceptedChordSuffix.findMany({ select: { suffix: true } })).map(row => row.suffix))
    const body = lyricsBodySchema(accepted).safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const asChurch = song.churchId === null && !rights.general
    const save = asChurch ? replaceAsChurch(db, songId, access.church!.churchId, body.data) : db.$transaction(async tx => ({ ...await replace(tx, songId, body.data), songId }))
    const outcome = await save.catch(error => {
      if (safeErrorCode(error) !== 'P2002') throw error
      return { result: 'stale' as const, version: undefined, songId }
    })
    if (outcome.result === 'replaced') return c.json({ error: 'Song replaced', songId: outcome.songId }, 409)
    if (outcome.result === 'missing') return c.json({ error: 'Not found' }, 404)
    if (outcome.result === 'invalid') return c.json({ error: 'Invalid request' }, 400)
    if (outcome.result === 'chords') return c.json({ error: 'chords_would_be_lost', sections: outcome.sections }, 409)
    if (outcome.result === 'stale') {
      const version = outcome.version ?? (await db.songLyrics.findUnique({ where: { songId: outcome.songId }, select: { version: true } }))?.version ?? 0
      return c.json({ error: 'Lyrics changed', version }, 409)
    }
    // `songId` is the version when the save created or reached one: the client goes on with that song.
    return c.json({ ...(await readLyrics(db, outcome.songId, access.scope, true)) as object, ...(outcome.songId === songId ? {} : { songId: outcome.songId }) })
  }))

  // The uncommon chord suffixes the editors accepted, shared by the whole library.
  const suffixes = '/api/chord-suffixes'
  routes.use(suffixes, requireSession(config))
  routes.use(suffixes, async (c, next) => { await next(); c.header('Cache-Control', 'no-store') })

  routes.get(suffixes, guard('chord_suffixes_read_failed', async (c, db, access) => {
    if (!access.read) return c.json({ error: 'Forbidden' }, 403)
    const rows = await db.acceptedChordSuffix.findMany({ orderBy: { suffix: 'asc' }, select: { suffix: true } })
    return c.json({ suffixes: rows.map(row => row.suffix) })
  }))

  routes.post(suffixes, guard('chord_suffix_accept_failed', async (c, db, access) => {
    if (!access.write) return c.json({ error: 'Forbidden' }, 403)
    const body = chordSuffixBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    await db.acceptedChordSuffix.createMany({ data: [body.data], skipDuplicates: true })
    return c.json(body.data)
  }))

  // The section types of the whole library, in their order, with how many sections use each. `/*` covers the list too.
  const sectionTypes = '/api/section-types'
  routes.use(`${sectionTypes}/*`, requireSession(config))
  routes.use(`${sectionTypes}/*`, async (c, next) => { await next(); c.header('Cache-Control', 'no-store') })
  const typeSelect = { id: true, name: true, keywords: true, system: true, position: true, _count: { select: { sections: true } } } as const
  const clientType = ({ _count, ...type }: { _count: { sections: number } } & Record<string, unknown>) => ({ ...type, uses: _count.sections })
  // Every change of the catalog runs alone: the conflict checks read the whole catalog.
  const lockCatalog = (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('section_types'))`
  const conflictResponse = (c: Context<SessionEnvironment>, conflict: NonNullable<ReturnType<typeof sectionTypeConflict>>) => c.json(conflict, 409)

  routes.get(sectionTypes, guard('section_types_read_failed', async (c, db, access) => {
    if (!access.read) return c.json({ error: 'Forbidden' }, 403)
    return c.json((await db.sectionType.findMany({ orderBy: { position: 'asc' }, select: typeSelect })).map(clientType))
  }))

  routes.post(sectionTypes, guard('section_type_create_failed', async (c, db, access) => {
    if (!access.write) return c.json({ error: 'Forbidden' }, 403)
    const body = sectionTypeBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const { name, keywords = [] } = body.data
    const outcome = await db.$transaction(async tx => {
      await lockCatalog(tx)
      const catalog = await tx.sectionType.findMany({ select: { id: true, name: true, keywords: true, position: true } })
      const conflict = sectionTypeConflict(catalog, undefined, name, keywords)
      if (conflict) return conflict
      const position = Math.max(-1, ...catalog.map(type => type.position)) + 1
      return { created: await tx.sectionType.create({ data: { name, nameKey: nameKey(name), keywords, position }, select: typeSelect }) }
    })
    return 'created' in outcome ? c.json(clientType(outcome.created), 201) : conflictResponse(c, outcome)
  }))


  routes.patch(`${sectionTypes}/:id`, guard('section_type_update_failed', async (c, db, access) => {
    if (!access.write) return c.json({ error: 'Forbidden' }, 403)
    const body = sectionTypePatch.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const id = c.req.param('id')!
    const outcome = await db.$transaction(async tx => {
      await lockCatalog(tx)
      const catalog = await tx.sectionType.findMany({ select: { id: true, name: true, keywords: true } })
      const current = catalog.find(type => type.id === id)
      if (!current) return { missing: true as const }
      const { name = current.name, keywords = current.keywords } = body.data
      const conflict = sectionTypeConflict(catalog, id, name, keywords)
      if (conflict) return conflict
      return { saved: await tx.sectionType.update({ where: { id }, data: { name, nameKey: nameKey(name), keywords }, select: typeSelect }) }
    })
    if ('missing' in outcome) return c.json({ error: 'Not found' }, 404)
    return 'saved' in outcome ? c.json(clientType(outcome.saved)) : conflictResponse(c, outcome)
  }))

  // Only a type no section uses, and never Verso or Coro (the app relies on them).
  routes.delete(`${sectionTypes}/:id`, guard('section_type_delete_failed', async (c, db, access) => {
    if (!access.write) return c.json({ error: 'Forbidden' }, 403)
    const where = { id: c.req.param('id')! }
    const type = await db.sectionType.findUnique({ where, select: typeSelect })
    if (!type) return c.json({ error: 'Not found' }, 404)
    if (type.system) return c.json({ error: 'Protected type' }, 409)
    if (type._count.sections > 0) return c.json({ error: 'Type in use', sections: type._count.sections }, 409)
    try {
      await db.sectionType.delete({ where, select: { id: true } })
    } catch (error) {
      // A section took the type in the meantime: the foreign key refuses.
      if (safeErrorCode(error) !== 'P2003') throw error
      return c.json({ error: 'Type in use', sections: await db.lyricsSection.count({ where: { typeId: where.id } }) }, 409)
    }
    return c.body(null, 204)
  }))
  return routes
}
