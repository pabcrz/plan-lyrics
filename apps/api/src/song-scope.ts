import type { Prisma, PrismaClient } from './generated/prisma/client.ts'
import { activeChurch } from './active-guard.js'

/** The songs of General: no church owns them. Whatever is shared by the whole platform reads only these. */
export const generalSongs: Prisma.SongWhereInput = { churchId: null }

/** The songs a church may see: General and its own. Every read of songs goes through this filter; without a church, General only. */
export const visibleSongs = (churchId?: string): Prisma.SongWhereInput => ({ OR: [{ churchId: null }, ...(churchId ? [{ churchId }] : [])] })

/** Lists leave out the General songs the church replaced with its version; whoever edits General still sees them. */
export const notReplaced = (general: boolean, churchId?: string): Prisma.SongWhereInput => general || !churchId ? {} : { replacements: { none: { churchId } } }

/** What a church shows its congregation: its repertoire without what it hid, its version instead of the original, never a song of another church nor one a director typed and no editor confirmed. */
export const congregationSongs = (churchId: string): Prisma.SongWhereInput => ({ AND: [visibleSongs(churchId), notReplaced(false, churchId)], pending: false, churches: { some: { churchId, hidden: false } } })

/** What a director may propose: what the church shows, and the rest of the library that General shows. What the church hid never enters. */
export const proposableSongs = (churchId: string): Prisma.SongWhereInput => ({ AND: [visibleSongs(churchId), notReplaced(false, churchId)], OR: [{ churches: { some: { churchId, hidden: false } } }, { churches: { none: { churchId } }, visibleToCongregation: true }] })

/** The scope of a caller that has no `guarded` envelope: its active church, or General alone when there is none or it is ambiguous. */
export async function scopeOf(db: PrismaClient, subject: string, requestedChurchId?: string) {
  const church = await activeChurch(db, subject, requestedChurchId)
  return visibleSongs(typeof church === 'object' ? church.churchId : undefined)
}
