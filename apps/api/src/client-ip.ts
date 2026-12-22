import { isIP } from 'node:net'

const valid = (value: string | null | undefined) => {
  const candidate = value?.trim()
  return candidate && isIP(candidate) ? candidate : undefined
}

/**
 * Client address from the headers that Vercel's edge sets itself (it overwrites any value the client sends).
 * Only call this when the API really runs behind Vercel: anywhere else these headers are attacker controlled.
 * `x-forwarded-for` is read from the right, the entry appended by the nearest trusted hop.
 */
export function trustedClientIp(headers: Headers) {
  const forwarded = headers.get('x-forwarded-for')?.split(',').at(-1)
  return valid(headers.get('x-vercel-forwarded-for')?.split(',').at(-1)) ?? valid(headers.get('x-real-ip')) ?? valid(forwarded)
}

/**
 * What to count requests by: the address itself for IPv4, and the /64 network for IPv6, because one client controls a
 * whole /64 and could otherwise rotate addresses to dodge the limit. An IPv4-mapped IPv6 address counts as its IPv4.
 */
export function networkOf(address: string) {
  if (isIP(address) !== 6) return address
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)
  if (mapped) return mapped[1]!
  const [head = '', tail] = address.toLowerCase().split('::')
  const groups = (text: string) => (text ? text.split(':') : [])
  const first = groups(head)
  const last = tail === undefined ? [] : groups(tail)
  const all = tail === undefined ? first : [...first, ...Array<string>(8 - first.length - last.length).fill('0'), ...last]
  return `${all.slice(0, 4).map((group) => Number.parseInt(group, 16).toString(16)).join(':')}::/64`
}
