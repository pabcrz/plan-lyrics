import { idsForChurch } from './church-version.js'
import { visibleSongs } from './song-scope.js'
import { Hono } from 'hono'
import { Prisma, type PrismaClient } from './generated/prisma/client.ts'
import { safeErrorCode } from './errors.js'
import { guarded } from './active-guard.js'
import { rememberSongs } from './church-songs.js'
import { MAX_ENTRIES, POSITION_OFFSET, addEntryBody, blockEnd, entryPatch, intactBlocks, looseSpot, orderBody, placeAt, sameIds } from './setlist-rules.js'
import { keptOrder } from './lyrics-rules.js'
import { canEditLibrary } from './songs.js'
import { listedFor, ownAssignments, partsOf } from './service-rules.js'
import { blockedSongs } from './song-rules.js'
import type { Active } from './active-guard.js'
import { requireSession, type SessionConfig, type SessionEnvironment } from './session.js'

export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0]

const entrySelect = { id: true, moment: true, momentId: true, key: true, link: true, arrangement: true, song: { select: { id: true, title: true, author: true, bpm: true, links: true, pending: true, lyrics: { select: { key: true } } } } } as const

/** The library key travels with the song: a service without its own key shows that one. */
const withBaseKey = <T extends { pending: boolean; lyrics: { key: string | null } | null }>({ lyrics, pending, ...song }: T) => ({ ...song, ...(pending ? { pending } : {}), key: lyrics?.key ?? null })

/** The setlist as the client sees it: the array order is the order, and the version guards reordering. */
export async function readSetlist(db: Pick<PrismaClient, 'service'>, church: Active, serviceId: string, canCreateSongs: boolean) {
  const service = await db.service.findFirst({
    where: { id: serviceId, churchId: church.churchId, ...listedFor(church) },
    select: {
      id: true, title: true, date: true, slot: true, time: true, status: true, setlistVersion: true, setlist: { orderBy: { position: 'asc' }, select: entrySelect },
      directorId: true, assignments: ownAssignments(church.personId), preaching: { select: { preacherId: true } },
    },
  })
  if (!service) return null
  // The screen of a service reads it from here, so a member who only preaches gets the service without its songs.
  const access = partsOf(church, service)
  return {
    ...(church.canEdit ? {} : { access }),
    service: { id: service.id, title: service.title, date: service.date.toISOString().slice(0, 10), slot: service.slot, time: service.time, status: service.status },
    version: service.setlistVersion, canEdit: church.canEdit, canCreateSongs,
    entries: (access.praise && (church.canEdit || service.status !== 'DRAFT') ? service.setlist : []).map(entry => ({ id: entry.id, kind: entry.song ? 'SONG' : 'MOMENT', song: entry.song && withBaseKey(entry.song), moment: entry.moment, momentId: entry.momentId, key: entry.key, link: entry.link, order: entry.arrangement })),
  }
}

/** Serializes every change of one setlist: the service row (of the caller's church) is locked until commit. */
export async function lockService(tx: Tx, churchId: string, serviceId: string) {
  const rows = await tx.$queryRaw<Array<{ setlistVersion: number }>>`SELECT "setlistVersion" FROM "Service" WHERE id = ${serviceId} AND "churchId" = ${churchId} FOR UPDATE`
  return rows[0] ?? null
}

/**
 * Rewrites positions as 0..n-1 following `ids`. Two phases because positions are unique: first every row moves
 * out of range, then each takes its final value, so no statement ever collides with a row not yet moved.
 */
export async function renumber(tx: Tx, serviceId: string, ids: string[]) {
  await tx.$executeRaw`UPDATE "SetlistEntry" SET "position" = "position" + ${POSITION_OFFSET} WHERE "serviceId" = ${serviceId}`
  const positions = ids.map((_, index) => index)
  await tx.$executeRaw`UPDATE "SetlistEntry" e SET "position" = v.pos FROM unnest(${ids}::text[], ${positions}::int[]) AS v(id, pos) WHERE e.id = v.id AND e."serviceId" = ${serviceId}`
}

/** The current order with what the moment blocks need: whether each entry is a song and the moment it belongs to. */
export const currentEntries = (tx: Tx, serviceId: string) =>
  tx.setlistEntry.findMany({ where: { serviceId }, orderBy: { position: 'asc' }, select: { id: true, songId: true, momentId: true } })
const currentIds = async (tx: Tx, serviceId: string) => (await currentEntries(tx, serviceId)).map(entry => entry.id)
export const bump = (tx: Tx, serviceId: string) => tx.service.update({ where: { id: serviceId }, data: { setlistVersion: { increment: 1 } }, select: { id: true } })

/** What is stored of an own order: only the sections the song has now; nothing left is the order of the library. */
async function storedOrder(tx: Tx, songId: string, order: unknown) {
  if (!order) return Prisma.DbNull
  const sections = await tx.lyricsSection.findMany({ where: { lyrics: { songId } }, select: { ref: true } })
  return keptOrder(order, sections) ?? Prisma.DbNull
}

export function setlistRoutes(config: SessionConfig, db?: PrismaClient) {
  const routes = new Hono<SessionEnvironment>()
  for (const path of ['/api/services/:serviceId/setlist', '/api/services/:serviceId/setlist/*']) {
    routes.use(path, requireSession(config))
    routes.use(path, async (c, next) => { await next(); c.header('Cache-Control', 'no-store') })
  }

  const respond = async (c: import('hono').Context<SessionEnvironment>, db: PrismaClient, church: Active, serviceId: string, status: 200 | 201 = 200) => {
    const setlist = await readSetlist(db, church, serviceId, await canEditLibrary(db, c.get('clerkSubject')))
    return setlist ? c.json(setlist, status) : c.json({ error: 'Not found' }, 404)
  }
  const stale = (c: import('hono').Context<SessionEnvironment>, version: number) => c.json({ error: 'Setlist changed', version }, 409)

  // Everyone in the church reads; the service is always looked up through the caller's church.
  routes.get('/api/services/:serviceId/setlist', guarded(db, 'setlist_read_failed', (c, db, church) => respond(c, db, church, c.req.param('serviceId')!)))

  routes.post('/api/services/:serviceId/setlist/entries', guarded(db, 'setlist_add_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const serviceId = c.req.param('serviceId')!
    const body = addEntryBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const result = await db.$transaction(async tx => {
      if (!await lockService(tx, church.churchId, serviceId)) return 'missing' as const
      const entries = await currentEntries(tx, serviceId)
      const ids = entries.map(entry => entry.id)
      if (ids.length >= MAX_ENTRIES) return 'full' as const
      const { position, momentId, ...fields } = { momentId: undefined, ...body.data }
      // A song of a moment goes to the end of its block; anything else never lands inside a block.
      const spot = momentId === undefined ? looseSpot(entries, position ?? ids.length) : blockEnd(entries, momentId)
      if (spot < 0) return 'song' as const
      let data: { moment: string } | { songId: string; key: string | null; link: string | null; arrangement: Awaited<ReturnType<typeof storedOrder>>; momentId: string | null }
      if ('songId' in fields) {
        fields.songId = (await idsForChurch(tx, c.get('clerkSubject'), church.churchId, [fields.songId]))[0]!
        if (!await tx.song.findFirst({ where: { id: fields.songId, ...visibleSongs(church.churchId) }, select: { id: true } })) return 'song' as const
        if (await tx.setlistEntry.findFirst({ where: { serviceId, songId: fields.songId }, select: { id: true } })) return 'duplicate' as const
        // Strict: the church's repetition rule is not a suggestion, so the API refuses what the picker already shows as unavailable.
        if ((await blockedSongs(tx, church, serviceId, [fields.songId])).size > 0) return 'rule' as const
        data = { songId: fields.songId, key: fields.key ?? null, link: fields.link ?? null, arrangement: await storedOrder(tx, fields.songId, fields.order), momentId: momentId ?? null }
      } else data = { moment: fields.moment }
      const created = await tx.setlistEntry.create({ data: { serviceId, position: ids.length, ...data }, select: { id: true } })
      if ('songId' in data) await rememberSongs(tx, church.churchId, [data.songId])
      if (spot < ids.length) await renumber(tx, serviceId, placeAt(ids, created.id, spot))
      await bump(tx, serviceId)
      return 'ok' as const
    }).catch(error => { if (safeErrorCode(error) === 'P2002') return 'duplicate' as const; throw error })
    if (result === 'missing') return c.json({ error: 'Not found' }, 404)
    if (result === 'song') return c.json({ error: 'Invalid request' }, 400)
    if (result === 'duplicate') return c.json({ error: 'Song already in setlist' }, 409)
    if (result === 'rule') return c.json({ error: 'Song repeat rule' }, 409)
    if (result === 'full') return c.json({ error: 'Setlist full' }, 409)
    return respond(c, db, church, serviceId, 201)
  }))

  // A song entry changes its contextual key, link, own order (never the library) and moment; a moment only its name.
  routes.patch('/api/services/:serviceId/setlist/entries/:entryId', guarded(db, 'setlist_edit_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const serviceId = c.req.param('serviceId')!
    const body = entryPatch.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const result = await db.$transaction(async tx => {
      if (!await lockService(tx, church.churchId, serviceId)) return 'missing' as const
      const entryId = c.req.param('entryId')!
      const entry = await tx.setlistEntry.findFirst({ where: { id: entryId, serviceId }, select: { songId: true, momentId: true } })
      if (!entry) return 'missing' as const
      const { moment, order, momentId, ...contextual } = body.data
      if (entry.songId ? moment !== undefined : contextual.key !== undefined || contextual.link !== undefined || order !== undefined || momentId !== undefined) return 'invalid' as const
      // Entering a moment goes to the end of its block; leaving one stays loose right after the block it left.
      const moves = momentId !== undefined && momentId !== entry.momentId
      const others = moves ? (await currentEntries(tx, serviceId)).filter(other => other.id !== entryId) : []
      const spot = moves ? blockEnd(others, (momentId ?? entry.momentId)!) : 0
      if (spot < 0) return 'invalid' as const
      const data = entry.songId ? { ...contextual, ...(order === undefined ? {} : { arrangement: await storedOrder(tx, entry.songId, order) }), ...(moves ? { momentId } : {}) } : { moment }
      await tx.setlistEntry.update({ where: { id: entryId }, data, select: { id: true } })
      if (moves) {
        await renumber(tx, serviceId, placeAt(others.map(other => other.id), entryId, spot))
        await bump(tx, serviceId)
      }
      return 'ok' as const
    })
    if (result === 'missing') return c.json({ error: 'Not found' }, 404)
    if (result === 'invalid') return c.json({ error: 'Invalid request' }, 400)
    return respond(c, db, church, serviceId)
  }))

  routes.delete('/api/services/:serviceId/setlist/entries/:entryId', guarded(db, 'setlist_remove_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const serviceId = c.req.param('serviceId')!
    const entryId = c.req.param('entryId')
    const found = await db.$transaction(async tx => {
      if (!await lockService(tx, church.churchId, serviceId)) return false
      if ((await tx.setlistEntry.deleteMany({ where: { id: entryId, serviceId } })).count === 0) return false
      await renumber(tx, serviceId, await currentIds(tx, serviceId))
      await bump(tx, serviceId)
      return true
    })
    return found ? respond(c, db, church, serviceId) : c.json({ error: 'Not found' }, 404)
  }))

  // Atomic reorder: the whole new order replaces the old one, or nothing changes. The version the client
  // last read must still be current and the ids must be exactly the setlist's, or the request is rejected.
  routes.put('/api/services/:serviceId/setlist/order', guarded(db, 'setlist_reorder_failed', async (c, db, church) => {
    if (!church.canEdit) return c.json({ error: 'Forbidden' }, 403)
    const serviceId = c.req.param('serviceId')!
    const body = orderBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    const result = await db.$transaction(async tx => {
      const locked = await lockService(tx, church.churchId, serviceId)
      if (!locked) return 'missing' as const
      const entries = await currentEntries(tx, serviceId)
      const ids = entries.map(entry => entry.id)
      if (locked.setlistVersion !== body.data.version || !sameIds(ids, body.data.entryIds)) return { stale: locked.setlistVersion }
      // Reordering never changes which moment a song belongs to: the blocks must stay whole.
      const byId = new Map(entries.map(entry => [entry.id, entry]))
      if (!intactBlocks(body.data.entryIds.map(id => byId.get(id)!))) return 'invalid' as const
      if (ids.some((id, index) => id !== body.data.entryIds[index])) {
        await renumber(tx, serviceId, body.data.entryIds)
        await bump(tx, serviceId)
      }
      return 'ok' as const
    })
    if (result === 'missing') return c.json({ error: 'Not found' }, 404)
    if (result === 'invalid') return c.json({ error: 'Invalid request' }, 400)
    if (result !== 'ok') return stale(c, result.stale)
    return respond(c, db, church, serviceId)
  }))
  return routes
}
