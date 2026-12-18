export const BPM_MIN = 20
export const BPM_MAX = 300

/** Entero dentro del rango que acepta la biblioteca. */
export const clampBpm = (value: number) => Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(value)))

/** El BPM escrito: un entero de 20 a 300, o `null` si no lo es. */
export function readTempo(text: string): number | null {
  const value = text.trim()
  const bpm = Number(value)
  return /^\d+$/.test(value) && bpm >= BPM_MIN && bpm <= BPM_MAX ? bpm : null
}

/** Milisegundos entre un pulso y el siguiente. */
export const beatMs = (bpm: number) => 60000 / bpm

const LOOKAHEAD_MS = 25
const AHEAD_S = 0.1
const CLICK_S = 0.03

/**
 * Metrónomo con Web Audio: cada clic se agenda por adelantado en el reloj del audio (no en el de los temporizadores),
 * así el pulso no se desfasa aunque la página se retrase. `start` debe llamarse desde un toque (iOS no deja sonar antes).
 * shortcut: un clic igual en todos los tiempos, sin compás ni acento; subir a compases si se pide.
 */
let shared: AudioContext | undefined
/** Un solo contexto de audio para toda la página: los navegadores limitan cuántos puede haber abiertos. */
const sharedContext = () => (shared ??= new AudioContext())

export function createMetronome({ audio = sharedContext }: { audio?: () => AudioContext } = {}) {
  let context: AudioContext | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  // Avisos de pulso ya agendados: al detener se cancelan para que no parpadee nada después.
  const pending = new Set<ReturnType<typeof setTimeout>>()
  let bpm = 60
  let next = 0
  let running = false

  function click(at: number, onBeat?: () => void) {
    const ctx = context!
    const tone = ctx.createOscillator()
    const volume = ctx.createGain()
    tone.frequency.value = 1000
    volume.gain.setValueAtTime(1, at)
    volume.gain.exponentialRampToValueAtTime(0.001, at + CLICK_S)
    tone.connect(volume)
    volume.connect(ctx.destination)
    tone.start(at)
    tone.stop(at + CLICK_S)
    if (onBeat) {
      const report = setTimeout(() => { pending.delete(report); onBeat() }, Math.max(0, (at - ctx.currentTime) * 1000))
      pending.add(report)
    }
  }

  function tick(onBeat?: () => void) {
    if (!running) return
    while (next < context!.currentTime + AHEAD_S) {
      click(next, onBeat)
      next += 60 / bpm
    }
    timer = setTimeout(() => tick(onBeat), LOOKAHEAD_MS)
  }

  return {
    start(tempo: number, onBeat?: () => void) {
      if (running) return
      context ??= audio()
      if (context.state === 'suspended') void context.resume()
      bpm = clampBpm(tempo)
      next = context.currentTime
      running = true
      tick(onBeat)
    },
    setBpm(tempo: number) { bpm = clampBpm(tempo) },
    stop() { running = false; clearTimeout(timer); pending.forEach(clearTimeout); pending.clear() },
    get running() { return running },
  }
}
