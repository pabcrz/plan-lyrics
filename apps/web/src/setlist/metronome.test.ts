import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { beatMs, clampBpm, createMetronome, readTempo } from './metronome'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

test('the tempo is a whole number from 20 to 300; anything else is refused', () => {
  expect([clampBpm(10), clampBpm(500), clampBpm(72.4)]).toEqual([20, 300, 72])
  expect(readTempo('72')).toBe(72)
  expect(readTempo(' 20 ')).toBe(20)
  expect([readTempo('19'), readTempo('301'), readTempo('7a'), readTempo(''), readTempo('72.5')]).toEqual([null, null, null, null, null])
  expect([beatMs(60), beatMs(120)]).toEqual([1000, 500])
})

/** Un AudioContext falso cuyo reloj es el de los temporizadores falsos; guarda cuándo se pidió cada clic. */
function fakeAudio() {
  const starts: number[] = []
  const context = () => ({
    get currentTime() { return Date.now() / 1000 }, state: 'running', destination: {}, resume: vi.fn(),
    createOscillator: () => ({ frequency: { value: 0 }, connect: vi.fn(), start: (at: number) => starts.push(at), stop: vi.fn() }),
    createGain: () => ({ gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() }),
  }) as unknown as AudioContext
  return { starts, audio: context }
}
const gaps = (times: number[]) => times.slice(1).map((time, index) => Math.round((time - times[index]!) * 1000))

test('it clicks on every beat at the tempo asked, and reports each beat', () => {
  const { starts, audio } = fakeAudio()
  const onBeat = vi.fn()
  const metronome = createMetronome({ audio })
  metronome.start(120, onBeat)
  expect(metronome.running).toBe(true)
  vi.advanceTimersByTime(2000)
  expect(starts.length).toBeGreaterThanOrEqual(4)
  expect(new Set(gaps(starts))).toEqual(new Set([500]))
  expect(onBeat.mock.calls.length).toBeGreaterThanOrEqual(4)
  metronome.stop()
})

test('changing the tempo while it sounds changes the gap without restarting, and starting twice does not double the beats', () => {
  const { starts, audio } = fakeAudio()
  const metronome = createMetronome({ audio })
  metronome.start(120)
  metronome.start(120)
  vi.advanceTimersByTime(1000)
  expect(new Set(gaps(starts))).toEqual(new Set([500]))
  metronome.setBpm(60)
  const before = starts.length
  vi.advanceTimersByTime(4000)
  expect(gaps(starts.slice(before - 1)).at(-1)).toBe(1000)
  metronome.stop()
})

test('stop silences it for good', () => {
  const { starts, audio } = fakeAudio()
  const metronome = createMetronome({ audio })
  metronome.start(120)
  vi.advanceTimersByTime(600)
  metronome.stop()
  const count = starts.length
  vi.advanceTimersByTime(5000)
  expect(starts.length).toBe(count)
  expect(metronome.running).toBe(false)
})

test('stop also cancels the beat reports already waiting, so nothing flashes after Detener', () => {
  const { audio } = fakeAudio()
  const onBeat = vi.fn()
  const metronome = createMetronome({ audio })
  metronome.start(120, onBeat)
  // A los 450 ms el clic de los 500 ms ya está agendado, pero su aviso todavía no ha salido.
  vi.advanceTimersByTime(450)
  const before = onBeat.mock.calls.length
  metronome.stop()
  vi.advanceTimersByTime(1000)
  expect(onBeat.mock.calls.length).toBe(before)
})
