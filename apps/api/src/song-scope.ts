import type { Prisma, PrismaClient } from './generated/prisma/client.ts'
import { activeChurch } from './services.js'

/** The songs of General: no church owns them. Whatever is shared by the whole platform reads only these. */
export const generalSongs: Prisma.SongWhereInput = { churchId: null }

/** The songs a church may see: General and its own. Every read of songs goes through this filter; without a church, General only. */
export const visibleSongs = (churchId?: string): Prisma.SongWhereInput => ({ OR: [{ churchId: null }, ...(churchId ? [{ churchId }] : [])] })

/** The scope of a caller that has no `guarded` envelope: its active church, or General alone when there is none or it is ambiguous. */
export async function scopeOf(db: PrismaClient, subject: string, requestedChurchId?: string) {
  const church = await activeChurch(db, subject, requestedChurchId)
  return visibleSongs(typeof church === 'object' ? church.churchId : undefined)
}
