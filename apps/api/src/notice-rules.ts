// What a push notice says, and who gets one. The snapshot of the last notice is what changes are measured against.

export type Listed = { songId: string | null; moment: string | null; momentId: string | null; key: string | null; link: string | null; arrangement: unknown }
/**
 * `team` maps a person id to their part as the notice words it («diriges y tocas Batería»). `setlist` is a string
 * because it is stored as jsonb, which does not keep the order of object keys.
 */
export type Snapshot = { setlist: string; songs: boolean; team: Record<string, string> }

export const listOf = (entries: Listed[]) => ({
  setlist: JSON.stringify(entries.map(entry => [entry.songId, entry.moment, entry.momentId, entry.key, entry.link, entry.arrangement])),
  songs: entries.some(entry => entry.songId),
})

const joined = new Intl.ListFormat('es-MX', { type: 'conjunction' })

export function duty(directs: boolean, roles: string[]) {
  const sorted = [...roles].sort((a, b) => a.localeCompare(b, 'es'))
  const sings = (role: string) => /^(voz|voces|coros?)\b/i.test(role)
  const played = sorted.filter(role => !sings(role))
  return joined.format([...(directs ? ['diriges'] : []), ...(sorted.some(sings) ? ['cantas'] : []), ...(played.length ? [`tocas ${joined.format(played)}`] : [])])
}

const weekday = new Intl.DateTimeFormat('es-MX', { weekday: 'long', timeZone: 'UTC' })
export const dayName = (date: string) => {
  const at = new Date(`${date}T00:00:00Z`)
  const name = weekday.format(at)
  return `${name[0].toUpperCase()}${name.slice(1)} ${at.getUTCDate()}`
}

/** One message per person. `before` null means nobody has been told yet. */
export function notices(date: string, before: Snapshot | null, after: Snapshot) {
  const day = dayName(date)
  const list = after.songs ? '. Ya está la lista' : ''
  const listChanged = before !== null && before.setlist !== after.setlist
  const messages = new Map<string, string>()
  for (const [personId, part] of Object.entries(after.team)) {
    const told = before?.team[personId]
    if (told === undefined) messages.set(personId, `${day}: ${part}${list}`)
    else if (told !== part) messages.set(personId, `${day}: ahora ${part}${listChanged ? '. También cambió la lista' : ''}`)
    else if (listChanged) messages.set(personId, `${day}: cambió la lista`)
  }
  for (const personId of Object.keys(before?.team ?? {})) if (!(personId in after.team)) messages.set(personId, `${day}: ya no participas`)
  return messages
}

// The server POSTs to whatever endpoint a browser registers: only the real push services, never an arbitrary host.
const PUSH_HOSTS = ['fcm.googleapis.com', 'updates.push.services.mozilla.com']
const PUSH_SUFFIXES = ['.push.apple.com', '.notify.windows.com']
export function isPushEndpoint(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.port === '' && (PUSH_HOSTS.includes(url.hostname) || PUSH_SUFFIXES.some(suffix => url.hostname.endsWith(suffix)))
  } catch {
    return false
  }
}
