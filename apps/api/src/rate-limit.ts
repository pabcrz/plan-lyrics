/**
 * Fixed-window limiter kept in memory, per process. It slows down guessing and scraping of public links; it is not
 * shared between instances, which is enough while the API runs as one process. At `maxKeys` the oldest addresses are
 * forgotten, so a flood of new addresses can reset others' counts but can never grow memory or slow each request.
 */
export function createLimiter({ limit, windowMs, now = Date.now, maxKeys = 10_000 }: { limit: number; windowMs: number; now?: () => number; maxKeys?: number }) {
  // El Map recuerda el orden de inserción: lo primero es lo más antiguo, así que limpiar es mirar solo el principio.
  const windows = new Map<string, { start: number; count: number }>()
  const allow = (key: string) => {
    const at = now()
    const window = windows.get(key)
    if (window && at - window.start < windowMs) {
      window.count += 1
      return window.count <= limit
    }
    windows.delete(key)
    // Se sueltan las ventanas vencidas y, si aun así no cabe, las más antiguas: la tabla nunca pasa de maxKeys.
    if (windows.size >= maxKeys) for (const [name, old] of windows) { if (windows.size < maxKeys && at - old.start < windowMs) break; windows.delete(name) }
    windows.set(key, { start: at, count: 1 })
    return true
  }
  allow.size = () => windows.size
  return allow
}
export type Limiter = ReturnType<typeof createLimiter>
