import { lockChurch } from './participation-generation.js'
import { notReplaced, visibleSongs } from './song-scope.js'
import { rememberSongs } from './church-songs.js'
import { nameKey } from './people-rules.js'
import { bump, currentEntries, lockService, renumber } from './setlist.js'
import { MAX_ENTRIES, mergeSongs } from './setlist-rules.js'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { safeErrorCode } from './errors.js'
import { previewDay, previewPage, unavailablePreview } from './link-preview.js'
import type { PrismaClient } from './generated/prisma/client.ts'
import { tellEditors, type PushSender } from './push.js'
import { sendBody, tooSoon } from './proposal-rules.js'
import { createLimiter, type Limiter } from './rate-limit.js'
import { todayInZone } from './service-rules.js'
import { limited, privateHeaders } from './share-view.js'
import { hashToken, isTokenShape } from './share-token.js'
import { blockedDetail } from './song-rules.js'

/** What one link accepts: more sends than this and the link answers 429. */
export const MAX_SENDS = 20
const day = (date: Date) => date.toISOString().slice(0, 10)
const notFound = { error: 'Not found' }
class SetlistFull extends Error {}

/**
 * The public side of a proposal link, for a worship director with or without an account. It shows the setlist of the
 * draft and the songs it can use, and a send edits that same setlist; once the service leaves draft it is read-only. A token that does not exist, is expired, was revoked or
 * belongs to a cancelled service answers the same `404`. Every answer is private, and the rules are checked here on the
 * server, not by the page.
 */
export function publicProposalRoutes(db: PrismaClient | undefined, now: () => Date, limiter: Limiter = createLimiter({ limit: 120, windowMs: 60_000 }), trustClientIpHeaders = false, push?: PushSender) {
  const routes = new Hono()
  const limit = limited(limiter, trustClientIpHeaders)
  routes.use('/api/public/proposals/*', privateHeaders)

  const open = async (db: PrismaClient, token: string) => {
    if (!isTokenShape(token)) return null
    const row = await db.proposalLink.findUnique({
      where: { tokenHash: hashToken(token) },
      select: {
        id: true, churchId: true, serviceId: true, activeUntil: true, revokedAt: true, proposedAt: true, submissions: true,
        service: { select: { title: true, date: true, slot: true, status: true, setlistVersion: true, setlist: { where: { songId: { not: null } }, orderBy: { position: 'asc' }, select: { song: { select: { id: true, title: true, author: true, pending: true } } } }, director: { select: { person: { select: { name: true } } } } } },
        church: { select: { name: true, songRepeatUnit: true, songRepeatAmount: true, newSongLeadWeeks: true } },
      },
    })
    const today = todayInZone(now())
    return !row || row.revokedAt || day(row.service.date) < today || row.service.status === 'CANCELLED' ? null : { row, today }
  }
  type Open = NonNullable<Awaited<ReturnType<typeof open>>>

  /** Each song the church may use, of its repertoire or of General, with what the rules say for this service, today. Hidden songs never get here. */
  const judge = async (db: PrismaClient, { row, today }: Open) => {
    const songs = await db.song.findMany({ where: { AND: [visibleSongs(row.churchId), notReplaced(false, row.churchId)], visibleToCongregation: true }, select: { id: true, title: true, titleKey: true, author: true, pending: true, churches: { where: { churchId: row.churchId }, select: { isNew: true } } } })
    const rule = row.church.songRepeatUnit && row.church.songRepeatAmount ? { unit: row.church.songRepeatUnit, amount: row.church.songRepeatAmount } : null
    const repeats = await blockedDetail(db, { churchId: row.churchId, songRepeat: rule }, row.serviceId, songs.map(song => song.id))
    const serviceDate = day(row.service.date)
    return songs.map(song => {
      const hit = repeats.get(song.id)
      const lastUsed = hit?.date
      const availableFrom = tooSoon(row.church.newSongLeadWeeks, song.churches[0]?.isNew ?? false, today, serviceDate)
      const verdict: { reason: 'REPEAT' | 'TOO_SOON' | null; date: string | null; freeFrom?: string } = lastUsed ? { reason: 'REPEAT', date: lastUsed, ...(hit?.freeFrom ? { freeFrom: hit.freeFrom } : {}) } : availableFrom ? { reason: 'TOO_SOON', date: availableFrom } : { reason: null, date: null }
      return { id: song.id, title: song.title, titleKey: song.titleKey, author: song.author, pending: song.pending, inChurch: song.churches.length > 0, ...verdict }
    })
  }

  const present = ({ row }: Open, judged: Awaited<ReturnType<typeof judge>>) => ({
    church: row.church.name,
    service: { title: row.service.title, date: day(row.service.date), slot: row.service.slot },
    state: row.service.status !== 'DRAFT' ? 'CLOSED' : row.proposedAt ? 'SENT' : 'OPEN',
    version: row.service.setlistVersion,
    // The songs of the draft in order, whoever put them there: what the director sees is what the service has.
    list: row.service.setlist.map(({ song }) => ({ id: song!.id, title: song!.title, author: song!.author, ...(song!.pending ? { pending: true } : {}) })),
    songs: judged.map(({ id, title, author, inChurch, reason, date, freeFrom }) => ({
      id, title, author, inChurch,
      ...(reason === 'REPEAT' ? { status: 'BLOCKED', lastUsed: date, ...(freeFrom ? { freeFrom } : {}) } : reason === 'TOO_SOON' ? { status: 'TOO_SOON', availableFrom: date } : { status: 'AVAILABLE' }),
    })).sort((a, b) => a.title.localeCompare(b.title, 'es')),
  })
  /** The page of a link; a closed one has nothing to choose from. */
  const view = async (db: PrismaClient, found: Open) => present(found, found.row.service.status === 'DRAFT' ? await judge(db, found) : [])

  routes.use('/p/:token', privateHeaders)
  routes.get('/p/:token', limit, async c => {
    if (!db) return c.json({ error: 'Access unavailable' }, 503)
    try {
      const found = await open(db, c.req.param('token'))
      if (!found) return unavailablePreview(c)
      const { service, church } = found.row
      const director = service.director?.person.name
      return previewPage(c, `Propuesta de cantos · ${previewDay(day(service.date), service.slot)}`, [director && `Dirige ${director}`, church.name].filter(Boolean).join(' · '))
    } catch (error) {
      console.error(JSON.stringify({ event: 'proposal_preview_failed', code: safeErrorCode(error) }))
      return c.json({ error: 'Access unavailable' }, 503)
    }
  })

  routes.get('/api/public/proposals/:token', limit, async c => {
    if (!db) return c.json({ error: 'Access unavailable' }, 503)
    try {
      const found = await open(db, c.req.param('token'))
      return found ? c.json(await view(db, found)) : c.json(notFound, 404)
    } catch (error) {
      console.error(JSON.stringify({ event: 'public_proposal_failed', code: safeErrorCode(error) }))
      return c.json({ error: 'Access unavailable' }, 503)
    }
  })

  // Edits the setlist of the draft. All or nothing: a song the rules refuse (or one that is not there) refuses the whole
  // send, and so does a setlist that changed since the page read it. Only the songs being added are judged: what an editor
  // already put there stays. MAX_ENTRIES items (an id of 64 characters or a short title) fit under 16 KiB in practice.
  routes.put('/api/public/proposals/:token', bodyLimit({ maxSize: 16 * 1024, onError: c => c.json({ error: 'Payload too large' }, 413) }), limit, async c => {
    if (!db) return c.json({ error: 'Access unavailable' }, 503)
    const body = sendBody.safeParse(await c.req.json().catch(() => undefined))
    if (!body.success) return c.json({ error: 'Invalid request' }, 400)
    try {
      const found = await open(db, c.req.param('token'))
      if (!found) return c.json(notFound, 404)
      const { row } = found
      if (row.service.status !== 'DRAFT') return c.json({ error: 'Proposal closed' }, 409)
      if (row.submissions >= MAX_SENDS) return c.json({ error: 'Too many sends' }, 429)
      if (row.service.setlistVersion !== body.data.version) return c.json({ error: 'Setlist changed' }, 409)
      const judged = await judge(db, found)
      const byId = new Map(judged.map(song => [song.id, song]))
      // A written title that the library already has is that song and answers to its rules: the one in the setlist, then one
      // that can be used (the church's first), then a refused one. One the church hides counts too, and stays unknown.
      const titleKeys = body.data.songs.flatMap(item => 'title' in item ? [nameKey(item.title)] : [])
      const hidden = titleKeys.length === 0 ? [] : await db.song.findMany({ where: { AND: [visibleSongs(row.churchId), notReplaced(false, row.churchId)], titleKey: { in: titleKeys }, visibleToCongregation: false, OR: [{ churchId: row.churchId }, { churches: { some: { churchId: row.churchId } } }] }, select: { id: true, titleKey: true } })
      const typed = new Map([
        ...hidden,
        ...judged.filter(song => song.reason),
        ...judged.filter(song => !song.reason).sort((a, b) => Number(a.inChurch) - Number(b.inChurch)),
        ...row.service.setlist.map(({ song }) => ({ id: song!.id, titleKey: nameKey(song!.title) })),
      ].map(song => [song.titleKey, song.id]))
      const wanted = body.data.songs.map(item => {
        const songId = 'songId' in item ? item.songId : typed.get(nameKey(item.title))
        return 'songId' in item ? item : songId ? { songId, title: item.title } : item
      })
      const present = new Set(row.service.setlist.map(({ song }) => song!.id))
      const blocked: Array<{ songId: string; title?: string; reason: 'REPEAT' | 'TOO_SOON' | 'UNKNOWN'; date?: string }> = []
      for (const item of wanted) {
        if (!('songId' in item) || present.has(item.songId)) continue
        const song = byId.get(item.songId)
        if (!song) blocked.push({ ...item, reason: 'UNKNOWN' })
        else if (song.reason) blocked.push({ ...item, reason: song.reason, date: song.date! })
      }
      if (blocked.length > 0) return c.json({ error: 'Song rules', blocked }, 409)
      const saved = await db.$transaction(async tx => {
        // The church first, as every change to its services does; it also lets one send at a time create songs.
        await lockChurch(tx, row.churchId)
        const locked = await lockService(tx, row.churchId, row.serviceId)
        if (!locked) return 'missing' as const
        const live = await tx.service.findUniqueOrThrow({ where: { id: row.serviceId }, select: { status: true } })
        if (live.status !== 'DRAFT') return 'closed' as const
        if (locked.setlistVersion !== body.data.version) return 'stale' as const
        const written = wanted.flatMap(item => 'songId' in item ? [] : [nameKey(item.title)])
        if (written.length > 0) {
          // If another send just created this title, the page reads and sends again.
          if (await tx.song.count({ where: { churchId: row.churchId, titleKey: { in: written } } }) > 0) return 'stale' as const
        }
        const claimed = await tx.proposalLink.updateMany({ where: { id: row.id, revokedAt: null, submissions: { lt: MAX_SENDS } }, data: { proposedAt: now(), submissions: { increment: 1 } } })
        if (claimed.count === 0) return 'missing' as const
        const entries = await currentEntries(tx, row.serviceId)
        const songIds = new Set<string>()
        for (const item of wanted) {
          songIds.add('songId' in item ? item.songId : (await tx.song.create({
            data: { title: item.title, author: '', titleKey: nameKey(item.title), authorKey: '', pending: true, owner: { connect: { id: row.churchId } }, churches: { create: { churchId: row.churchId } } }, select: { id: true },
          })).id)
        }
        const merged = mergeSongs(entries, [...songIds])
        // Thrown, not returned: the songs created above must not outlive a refused send.
        if (merged.length > MAX_ENTRIES) throw new SetlistFull()
        const removed = entries.filter(entry => entry.songId && !songIds.has(entry.songId))
        await tx.setlistEntry.deleteMany({ where: { id: { in: removed.map(entry => entry.id) } } })
        const before = new Map(entries.map(entry => [entry.id, entry.momentId]))
        const ids: string[] = []
        for (const [index, entry] of merged.entries()) {
          if (entry.id === null) ids.push((await tx.setlistEntry.create({ data: { serviceId: row.serviceId, position: entries.length + index, songId: entry.songId, momentId: entry.momentId }, select: { id: true } })).id)
          else {
            if (before.get(entry.id) !== entry.momentId) await tx.setlistEntry.update({ where: { id: entry.id }, data: { momentId: entry.momentId }, select: { id: true } })
            ids.push(entry.id)
          }
        }
        await renumber(tx, row.serviceId, ids)
        await bump(tx, row.serviceId)
        await rememberSongs(tx, row.churchId, [...songIds].filter(songId => !present.has(songId)))
        // An unregistered song that leaves the list and that nobody worked on leaves nothing behind.
        await tx.song.deleteMany({ where: { id: { in: removed.map(entry => entry.songId!) }, churchId: row.churchId, pending: true, entries: { none: {} }, versions: { none: {} }, proposals: { none: {} }, preferences: { none: {} }, lyrics: { is: null } } })
        return 'ok' as const
      }).catch(error => { if (error instanceof SetlistFull) return 'full' as const; throw error })
      if (saved === 'missing') return c.json(notFound, 404)
      if (saved === 'closed') return c.json({ error: 'Proposal closed' }, 409)
      if (saved === 'stale') return c.json({ error: 'Setlist changed' }, 409)
      if (saved === 'full') return c.json({ error: 'Setlist full' }, 409)
      await tellEditors(db, push, row.churchId, row.serviceId, day(row.service.date))
      const fresh = await open(db, c.req.param('token'))
      return fresh ? c.json(await view(db, fresh)) : c.json(notFound, 404)
    } catch (error) {
      console.error(JSON.stringify({ event: 'public_proposal_send_failed', code: safeErrorCode(error) }))
      return c.json({ error: 'Access unavailable' }, 503)
    }
  })
  return routes
}
