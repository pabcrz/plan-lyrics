import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { MetronomePanel, useMetronome } from './MetronomePanel'

const engine = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn(), setBpm: vi.fn(), running: false }))
vi.mock('./metronome', async (original) => ({ ...(await original<typeof import('./metronome')>()), createMetronome: () => engine }))

beforeEach(() => { engine.start.mockClear(); engine.stop.mockClear(); engine.setBpm.mockClear() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function Harness({ bpm }: { bpm: number | null }) {
  return <MetronomePanel metronome={useMetronome(bpm)} label="Himno ficticio" />
}
const input = () => screen.getByRole('textbox', { name: 'BPM' }) as HTMLInputElement

test('it starts only when asked, at the song tempo, and Detener silences it', () => {
  render(<Harness bpm={72} />)
  expect(input().value).toBe('72')
  expect(engine.start).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Iniciar' }))
  expect(engine.start).toHaveBeenCalledWith(72, expect.any(Function))
  expect(screen.getByRole('status').textContent).toBe('Sonando a 72 BPM')
  fireEvent.click(screen.getByRole('button', { name: 'Detener' }))
  expect(engine.stop).toHaveBeenCalled()
  expect(screen.getByRole('status').textContent).toBe('Detenido')
})

test('the buttons move the tempo by 1 or 5 and the number can be typed', () => {
  render(<Harness bpm={72} />)
  fireEvent.click(screen.getByRole('button', { name: 'Subir 1 BPM' }))
  expect(input().value).toBe('73')
  fireEvent.click(screen.getByRole('button', { name: 'Bajar 5 BPM' }))
  expect(input().value).toBe('68')
  expect(engine.setBpm).toHaveBeenLastCalledWith(68)
  fireEvent.change(input(), { target: { value: '80' } })
  expect(engine.setBpm).toHaveBeenLastCalledWith(80)
})

test('a tempo out of range or not a number is not applied and the last valid one comes back', () => {
  render(<Harness bpm={72} />)
  for (const wrong of ['19', '301', 'abc', '7.5']) {
    fireEvent.change(input(), { target: { value: wrong } })
    fireEvent.blur(input())
    expect(input().value).toBe('72')
  }
  expect(engine.setBpm).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Bajar 5 BPM' }))
  for (let at = 0; at < 20; at += 1) fireEvent.click(screen.getByRole('button', { name: 'Bajar 5 BPM' }))
  expect(input().value).toBe('20')
})

test('it never sends anything to the server', () => {
  const fetchSpy = vi.fn()
  vi.stubGlobal('fetch', fetchSpy)
  render(<Harness bpm={72} />)
  fireEvent.click(screen.getByRole('button', { name: 'Subir 5 BPM' }))
  fireEvent.click(screen.getByRole('button', { name: 'Iniciar' }))
  expect(fetchSpy).not.toHaveBeenCalled()
})

test('a different song stops it and goes back to its own tempo; leaving stops it too', () => {
  const view = render(<Harness bpm={72} />)
  fireEvent.click(screen.getByRole('button', { name: 'Subir 5 BPM' }))
  fireEvent.click(screen.getByRole('button', { name: 'Iniciar' }))
  engine.stop.mockClear()
  view.rerender(<Harness bpm={90} />)
  expect(engine.stop).toHaveBeenCalled()
  expect(input().value).toBe('90')
  expect(screen.getByRole('button', { name: 'Iniciar' })).toBeTruthy()
  engine.stop.mockClear()
  view.unmount()
  expect(engine.stop).toHaveBeenCalled()
})

test('without a tempo there is nothing to start', () => {
  render(<Harness bpm={null} />)
  expect((screen.getByRole('button', { name: 'Iniciar' }) as HTMLButtonElement).disabled).toBe(true)
})
