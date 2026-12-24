import { congregationSongs, generalSongs, visibleSongs } from './song-scope.js'
import { getConnInfo } from '@hono/node-server/conninfo'
import { Hono, type Context, type MiddlewareHandler, type Next } from 'hono'
import { safeErrorCode } from './errors.js'
import { linkPreview, previewPage, unavailablePreview } from './link-preview.js'
import type { Prisma, PrismaClient } from './generated/prisma/client.ts'
import { publicLyrics } from './lyrics-rules.js'
import { networkOf, trustedClientIp } from './client-ip.js'
import { createLimiter, type Limiter } from './rate-limit.js'
import { todayInZone } from './service-rules.js'
import { linkStatus, type ShareVersion } from './share-rules.js'
import { hashToken, isTokenShape } from './share-token.js'
import { songPageAddress } from './setlist-rules.js'

const day = (date: Date) => date.toISOString().slice(0, 10)

type Link = {
  churchId: string; version: ShareVersion; fromDate: Date; toDate: Date; serviceId: string | null
  showKeys: boolean; showNotes: boolean; showPeople: boolean; showLyrics: boolean; showPreaching: boolean; activeUntil: Date
  church: { name: string; usesPreaching: boolean; congregationShowsPreacher: boolean }
}
type Row = {
  title: string; date: Date; slot: string; time?: string | null
  director?: { person: { name: string } }
  setlist?: Array<{ id: string; momentId: string | null; moment: string | null; key?: string | null; arrangement?: unknown; song: { id?: string; title: string; author: string; bpm?: number | null; lyrics?: { key: string | null } | null } | null }>
  preaching?: { topic: string; passages: string[]; notes?: string; preacher?: { person: { name: string } } | null } | null
}

// A title generated from the date («Viernes 13», and the old «Viernes 27 - Jairo», which names a person) is never sent.
// Same pattern as apps/web/src/calendar/service-title.ts: there is no shared package.
const GENERATED_TITLE = /^(domingo|lunes|martes|miércoles|jueves|viernes|sábado) \d{1,2}( mañana| tarde)?( - \S+)?$/i
const specialName = (title: string) => (GENERATED_TITLE.test(title) ? '' : title)

/** True when the song at `index` belongs to the moment that precedes it (past its sibling songs). Ids never leave this function. */
function inMoment(setlist: NonNullable<Row['setlist']>, index: number) {
  const { momentId } = setlist[index]!
  if (momentId === null) return false
  let before = index - 1
  while (setlist[before]?.momentId === momentId) before--
  return setlist[before]?.id === momentId
}

/**
 * What a link shows, and nothing more. The query itself only asks for the fields the version and the blocks
 * include, and the answer is built field by field: no internal ids, no links of songs, nothing of other churches
 * (every query is filtered by the church the link belongs to). Preaching follows the church's switch: while it is
 * off, nothing of it is shown even if it was stored.
 */
export async function buildView(db: PrismaClient, link: Link) {
  // The ministry version is a roster: who directs, who preaches and the topic of each date, without the setlist.
  const ministry = link.version === 'MINISTRY'
  const setlist = link.version !== 'PREACHING' && !ministry
  const director = link.version !== 'PREACHING'
  // The custom version: the songs, plus only what was turned on.
  const custom = link.version === 'CUSTOM'
  const preaching = (link.version === 'PREACHING' || link.version === 'FULL' || (custom && link.showPreaching)) && link.church.usesPreaching
  const full = link.version === 'FULL'
  // The congregation view: the praise side only, and, when the church turns it on, just the preacher and the topic.
  const congregation = link.version === 'CONGREGATION'
  const preacherAndTopic = link.church.usesPreaching && (ministry || (congregation && link.church.congregationShowsPreacher))
  const rows = await db.service.findMany({
    // Drafts stay private, except for the preachers: their topics are shared long before the setlist exists.
    where: { churchId: link.churchId, status: { notIn: link.version === 'PREACHING' ? ['CANCELLED'] : ['CANCELLED', 'DRAFT'] }, ...(link.serviceId ? { id: link.serviceId } : { date: { gte: link.fromDate, lte: link.toDate } }) },
    orderBy: [{ date: 'asc' }, { slot: 'asc' }],
    select: {
      title: true, date: true, slot: true,
      ...(full ? { time: true } : {}),
      ...(director && link.showPeople ? { director: { select: { person: { select: { name: true } } } } } : {}),
      ...(setlist ? { setlist: { orderBy: { position: 'asc' }, select: { id: true, momentId: true, moment: true, ...(link.showKeys ? { key: true } : {}), arrangement: true, song: { select: { id: true, title: true, author: true, ...(link.showKeys ? { bpm: true, lyrics: { select: { key: true } } } : {}) } } } } } : {}),
      ...(preaching ? { preaching: { select: {
        topic: true, passages: true,
        ...(link.showNotes ? { notes: true } : {}),
        ...(link.showPeople ? { preacher: { select: { person: { select: { name: true } } } } } : {}),
      } } } : {}),
      ...(preacherAndTopic ? { preaching: { select: { topic: true, preacher: { select: { person: { select: { name: true } } } } } } } : {}),
    },
  }) as unknown as Row[]
  // Every version with a setlist carries the lyrics (the custom one, if asked), and only the published ones: they are read in their own query
  // filtered by `published`, so an unpublished text never reaches this function. The song id is used to match
  // them and never leaves it.
  const songIds = custom && !link.showLyrics ? [] : [...new Set(rows.flatMap(row => (row.setlist ?? []).flatMap(entry => entry.song?.id ? [entry.song.id] : [])))]
  const lyricsBySong = new Map<string, Parameters<typeof publicLyrics>[0]>()
  if (songIds.length > 0) {
    const published = await db.songLyrics.findMany({
      where: { songId: { in: songIds }, published: true, song: visibleSongs(link.churchId) },
      select: { songId: true, published: true, arrangement: true, sections: { orderBy: { position: 'asc' }, select: { ref: true, type: { select: { name: true } }, label: true, text: true, repeat: true, position: true } } },
    })
    for (const lyrics of published) lyricsBySong.set(lyrics.songId, lyrics)
  }
  // Each service shows the song in its own order, when it has one.
  const shownLyrics = (entry: { arrangement?: unknown; song: { id?: string } | null }) => {
    const shown = entry.song?.id ? publicLyrics(lyricsBySong.get(entry.song.id), entry.arrangement) : null
    return shown ? { lyrics: shown } : {}
  }
  // «No hay culto» belongs to every range, not to a single service.
  const closed = link.serviceId ? [] : await db.closedDate.findMany({
    where: { churchId: link.churchId, date: { gte: link.fromDate, lte: link.toDate } }, orderBy: { date: 'asc' }, select: { date: true, reason: true },
  })
  return {
    version: link.version, church: link.church.name, activeUntil: day(link.activeUntil),
    blocks: { keys: setlist && link.showKeys, notes: preaching && link.showNotes, people: link.showPeople },
    services: rows.map(row => ({
      date: day(row.date), slot: row.slot,
      ...(specialName(row.title) ? { name: row.title } : {}),
      ...(full ? { time: row.time ?? null } : {}),
      ...(row.director ? { director: row.director.person.name } : {}),
      ...(row.setlist ? { setlist: row.setlist.map((entry, index) => entry.song
        ? { kind: 'SONG', title: entry.song.title, author: entry.song.author, ...(link.showKeys ? { key: entry.key ?? entry.song.lyrics?.key ?? null, ...(entry.song.bpm == null ? {} : { bpm: entry.song.bpm }) } : {}), ...shownLyrics(entry), ...(inMoment(row.setlist!, index) ? { inMoment: true } : {}) }
        : { kind: 'MOMENT', name: entry.moment }) } : {}),
      ...(preacherAndTopic ? { preaching: row.preaching ? {
        ...(row.preaching.preacher ? { preacher: row.preaching.preacher.person.name } : {}),
        ...(row.preaching.topic ? { topic: row.preaching.topic } : {}),
      } : null } : {}),
      ...(preaching ? { preaching: row.preaching ? {
        topic: row.preaching.topic, passages: row.preaching.passages,
        ...(row.preaching.preacher ? { preacher: row.preaching.preacher.person.name } : {}),
        ...(link.showNotes ? { notes: row.preaching.notes ?? '' } : {}),
      } : null } : {}),
    })),
    closedDates: closed.map(row => ({ date: day(row.date), reason: row.reason })),
  }
}

export const clientKey = (c: Context, trustHeaders: boolean) => {
  // Behind Vercel the socket address is the platform's, so only its own headers identify the client.
  if (trustHeaders) return networkOf(trustedClientIp(c.req.raw.headers) ?? 'unknown')
  try { return networkOf(getConnInfo(c).remote.address ?? 'unknown') } catch { return 'unknown' }
}

/** Answers `429` once an address passes the limit; goes right before the handler, after any body limit. */
export const limited = (limiter: Limiter, trustHeaders: boolean): MiddlewareHandler => async (c, next) => {
  if (!limiter(clientKey(c, trustHeaders))) { c.header('Retry-After', '60'); return c.json({ error: 'Too many requests' }, 429) }
  await next()
}

/** Every public answer, errors included, is private: not cached, not indexable and without referrer. */
export async function privateHeaders(c: Context, next: Next) {
  await next()
  c.header('Cache-Control', 'no-store')
  c.header('X-Robots-Tag', 'noindex, nofollow, noarchive')
  c.header('Referrer-Policy', 'no-referrer')
}

/**
 * The only unauthenticated route: `GET /api/public/links/:token`. A token that does not exist, is expired or was
 * revoked answers the same `404`, so the response never says which. Every answer, errors included, is private
 * (`no-store`), not indexable and without referrer, and the number of requests per address is limited.
 */
export function publicShareRoutes(db: PrismaClient | undefined, now: () => Date, limiter: Limiter = createLimiter({ limit: 120, windowMs: 60_000 }), trustClientIpHeaders = false) {
  const routes = new Hono()
  const limit = limited(limiter, trustClientIpHeaders)
  routes.use('/api/public/*', privateHeaders)
  // The public songbook: every song whose lyrics an editor published, by title. Never chords, keys, ids or anything of a church.
  routes.get('/api/public/songbook', limit, async c => {
    if (!db) return c.json({ error: 'Access unavailable' }, 503)
    try {
      const rows = await db.songLyrics.findMany({
        where: { published: true, sections: { some: {} }, song: generalSongs },
        select: { published: true, arrangement: true, song: { select: { title: true, author: true } }, sections: { orderBy: { position: 'asc' }, select: { ref: true, type: { select: { name: true } }, label: true, text: true, repeat: true, position: true } } },
      })
      const songs = rows.flatMap(row => { const sections = publicLyrics(row); return sections ? [{ title: row.song.title, author: row.song.author, sections }] : [] })
      return c.json(songs.sort((a, b) => a.title.localeCompare(b.title, 'es')))
    } catch (error) {
      console.error(JSON.stringify({ event: 'public_songbook_failed', code: safeErrorCode(error) }))
      return c.json({ error: 'Access unavailable' }, 503)
    }
  })
  // The public lists of songs for the congregation: the general one, with every General song left visible, and the one of a
  // church, with its repertoire without what it hid. By title, with or without lyrics: title, author, base key and tempo
  // (only the ones that exist), plus an opaque `id` and `hasLyrics` (a published lyrics) so the page can ask for one lyrics
  // when it is opened. Never lyrics themselves, chords or anything of a church but the name of the one that has the page.
  const general: Prisma.SongWhereInput = { visibleToCongregation: true, ...generalSongs }
  const songList = async (db: PrismaClient, where: Prisma.SongWhereInput) => {
    const rows = await db.song.findMany({ where, select: { id: true, title: true, author: true, bpm: true, lyrics: { select: { key: true, published: true, _count: { select: { sections: true } } } } } })
    return rows.map(({ id, title, author, bpm, lyrics }) => ({
      id, title, ...(author ? { author } : {}), ...(lyrics?.key ? { key: lyrics.key } : {}), ...(bpm == null ? {} : { bpm }),
      ...(lyrics?.published && lyrics._count.sections > 0 ? { hasLyrics: true } : {}),
    })).sort((a, b) => a.title.localeCompare(b.title, 'es'))
  }
  /** The church whose page has this address; none while the page is off. */
  const pageOf = async (db: PrismaClient, address: string) =>
    songPageAddress.safeParse(address).success ? db.church.findUnique({ where: { songPage: address }, select: { id: true, name: true } }) : null
  routes.get('/api/public/songs', limit, async c => {
    if (!db) return c.json({ error: 'Access unavailable' }, 503)
    try {
      return c.json(await songList(db, general))
    } catch (error) {
      console.error(JSON.stringify({ event: 'public_songs_failed', code: safeErrorCode(error) }))
      return c.json({ error: 'Access unavailable' }, 503)
    }
  })
  routes.get('/api/public/churches/:address/songs', limit, async c => {
    if (!db) return c.json({ error: 'Access unavailable' }, 503)
    try {
      const church = await pageOf(db, c.req.param('address'))
      return church ? c.json({ church: church.name, songs: await songList(db, congregationSongs(church.id)) }) : c.json({ error: 'Not found' }, 404)
    } catch (error) {
      console.error(JSON.stringify({ event: 'public_church_songs_failed', code: safeErrorCode(error) }))
      return c.json({ error: 'Access unavailable' }, 503)
    }
  })
  // The lyrics of one song of a list, only when an editor published them: the sections as text, never chords. Anything else
  // (unknown id or address, hidden song, unpublished or empty lyrics) answers the same 404.
  const songLyrics = async (c: Context, songId: string, scope: (db: PrismaClient) => Promise<Prisma.SongWhereInput | null>) => {
    if (!db) return c.json({ error: 'Access unavailable' }, 503)
    try {
      const song = await scope(db)
      const row = song && await db.songLyrics.findFirst({
        where: { songId, published: true, sections: { some: {} }, song },
        select: { published: true, arrangement: true, sections: { orderBy: { position: 'asc' }, select: { ref: true, type: { select: { name: true } }, label: true, text: true, repeat: true, position: true } } },
      })
      const sections = row ? publicLyrics(row) : null
      return sections ? c.json({ sections }) : c.json({ error: 'Not found' }, 404)
    } catch (error) {
      console.error(JSON.stringify({ event: 'public_song_lyrics_failed', code: safeErrorCode(error) }))
      return c.json({ error: 'Access unavailable' }, 503)
    }
  }
  routes.get('/api/public/songs/:songId/lyrics', limit, c => songLyrics(c, c.req.param('songId'), async () => general))
  routes.get('/api/public/churches/:address/songs/:songId/lyrics', limit, c => songLyrics(c, c.req.param('songId'), async db => {
    const church = await pageOf(db, c.req.param('address'))
    return church && congregationSongs(church.id)
  }))
  // The public pages say how many songs they hold today and the newest ones; if that cannot be read, what they are.
  const catalogue = async (c: Context, db: PrismaClient, title: string, plain: string, what: string, where: Prisma.SongWhereInput) => {
    const [count, newest] = await Promise.all([db.song.count({ where }), db.song.findMany({ where, orderBy: { createdAt: 'desc' }, take: 3, select: { title: true } })])
    return previewPage(c, title, count ? `${count} ${count === 1 ? 'canto' : 'cantos'}, ${what}. Lo más nuevo: ${newest.map(song => song.title).join(', ')}.` : plain)
  }
  const generalPage = (path: string, title: string, plain: string, what: string, where: Prisma.SongWhereInput) => routes.get(path, limit, async c => {
    if (!db) return previewPage(c, title, plain)
    try {
      return await catalogue(c, db, title, plain, what, where)
    } catch (error) {
      console.error(JSON.stringify({ event: 'catalogue_preview_failed', code: safeErrorCode(error) }))
      return previewPage(c, title, plain)
    }
  })
  generalPage('/cantos', 'Lista de cantos', 'Los cantos que cantamos, con su tono y letra.', 'con su tono y letra', general)
  routes.get('/cantos/:address', limit, privateHeaders, async c => {
    if (!db) return unavailablePreview(c)
    try {
      const church = await pageOf(db, c.req.param('address'))
      return church ? await catalogue(c, db, `Cantos · ${church.name}`, 'Los cantos que cantamos, con su tono y letra.', 'con su tono y letra', congregationSongs(church.id)) : unavailablePreview(c)
    } catch (error) {
      console.error(JSON.stringify({ event: 'catalogue_preview_failed', code: safeErrorCode(error) }))
      return unavailablePreview(c)
    }
  })
  generalPage('/cancionero', 'Cancionero', 'Las letras de los cantos.', 'con letra', { ...generalSongs, lyrics: { is: { published: true, sections: { some: {} } } } })
  /** The link behind a token, only while it works. */
  const activeLink = async (db: PrismaClient, token: string) => {
    if (!isTokenShape(token)) return null
    const link = await db.shareLink.findUnique({ where: { tokenHash: hashToken(token) }, select: {
      churchId: true, version: true, fromDate: true, toDate: true, serviceId: true, showKeys: true, showNotes: true, showPeople: true, showLyrics: true, showPreaching: true,
      activeUntil: true, revokedAt: true, church: { select: { name: true, usesPreaching: true, congregationShowsPreacher: true } },
    } })
    return link && linkStatus({ revoked: link.revokedAt !== null, activeUntil: day(link.activeUntil) }, todayInZone(now())) === 'ACTIVE' ? link : null
  }
  // Built from the same view as the page, so the preview never says more than the link shows.
  routes.use('/m/:token', privateHeaders)
  routes.get('/m/:token', limit, async c => {
    if (!db) return c.json({ error: 'Access unavailable' }, 503)
    try {
      const link = await activeLink(db, c.req.param('token'))
      if (!link) return unavailablePreview(c)
      const { title, description } = linkPreview(await buildView(db, link), todayInZone(now()))
      return previewPage(c, title, description)
    } catch (error) {
      console.error(JSON.stringify({ event: 'link_preview_failed', code: safeErrorCode(error) }))
      return c.json({ error: 'Access unavailable' }, 503)
    }
  })
  routes.get('/api/public/links/:token', limit, async c => {
    const token = c.req.param('token')
    if (!isTokenShape(token)) return c.json({ error: 'Not found' }, 404)
    if (!db) return c.json({ error: 'Access unavailable' }, 503)
    try {
      const link = await activeLink(db, token)
      return link ? c.json(await buildView(db, link)) : c.json({ error: 'Not found' }, 404)
    } catch (error) {
      console.error(JSON.stringify({ event: 'public_link_failed', code: safeErrorCode(error) }))
      return c.json({ error: 'Access unavailable' }, 503)
    }
  })
  return routes
}
