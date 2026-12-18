import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { FloatingMetronome, MetronomePanel, useMetronome, type MetronomeSong } from './MetronomePanel'

const engine = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn(), setBpm: vi.fn(), running: false }))
vi.mock('./metronome', async (original) => ({ ...(await original<typeof import('./metronome')>()), createMetronome: () => engine }))

beforeEach(() => { engine.start.mockClear(); engine.stop.mockClear(); engine.setBpm.mockClear() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function Harness({ song }: { song?: Pick<MetronomeSong, 'id' | 'bpm'> }) {
  return <MetronomePanel metronome={useMetronome(song)} />
}
const input = () => screen.getByRole('textbox', { name: 'BPM' }) as HTMLInputElement

test('without a song it starts at 80, only when asked, and Detener silences it', () => {
  render(<Harness />)
  expect(input().value).toBe('80')
  expect(engine.start).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Iniciar' }))
  expect(engine.start).toHaveBeenCalledWith(80, expect.any(Function))
  expect(screen.getByRole('status').textContent).toBe('Sonando a 80 BPM')
  fireEvent.click(screen.getByRole('button', { name: 'Detener' }))
  expect(engine.stop).toHaveBeenCalled()
  expect(screen.getByRole('status').textContent).toBe('Detenido')
})

test('the first song with a BPM sets the tempo', () => {
  render(<Harness song={{ id: 'a', bpm: 72 }} />)
  expect(input().value).toBe('72')
})

test('the buttons move the tempo by 1 or 5 and the number can be typed', () => {
  render(<Harness song={{ id: 'a', bpm: 72 }} />)
  fireEvent.click(screen.getByRole('button', { name: 'Subir 1 BPM' }))
  expect(input().value).toBe('73')
  fireEvent.click(screen.getByRole('button', { name: 'Bajar 5 BPM' }))
  expect(input().value).toBe('68')
  expect(engine.setBpm).toHaveBeenLastCalledWith(68)
  fireEvent.change(input(), { target: { value: '90' } })
  expect(engine.setBpm).toHaveBeenLastCalledWith(90)
})

test('a tempo out of range or not a number is not applied and the last valid one comes back', () => {
  render(<Harness song={{ id: 'a', bpm: 72 }} />)
  for (const wrong of ['19', '301', 'abc', '7.5']) {
    fireEvent.change(input(), { target: { value: wrong } })
    fireEvent.blur(input())
    expect(input().value).toBe('72')
  }
  expect(engine.setBpm).not.toHaveBeenCalled()
  for (let at = 0; at < 20; at += 1) fireEvent.click(screen.getByRole('button', { name: 'Bajar 5 BPM' }))
  expect(input().value).toBe('20')
})

test('it never sends anything to the server', () => {
  const fetchSpy = vi.fn()
  vi.stubGlobal('fetch', fetchSpy)
  render(<Harness song={{ id: 'a', bpm: 72 }} />)
  fireEvent.click(screen.getByRole('button', { name: 'Subir 5 BPM' }))
  fireEvent.click(screen.getByRole('button', { name: 'Iniciar' }))
  expect(fetchSpy).not.toHaveBeenCalled()
})

test('a new song stops it and takes its BPM; one without BPM keeps the tempo it had', () => {
  const view = render(<Harness song={{ id: 'a', bpm: 72 }} />)
  fireEvent.click(screen.getByRole('button', { name: 'Iniciar' }))
  engine.stop.mockClear()
  view.rerender(<Harness song={{ id: 'b', bpm: 96 }} />)
  expect(engine.stop).toHaveBeenCalled()
  expect(input().value).toBe('96')
  expect(screen.getByRole('button', { name: 'Iniciar' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Subir 5 BPM' }))
  view.rerender(<Harness song={{ id: 'c', bpm: null }} />)
  expect(input().value).toBe('101')
  view.rerender(<Harness song={{ id: 'd' }} />)
  expect(input().value).toBe('101')
  view.rerender(<Harness song={{ id: 'e', bpm: 60 }} />)
  expect(input().value).toBe('60')
  engine.stop.mockClear()
  view.unmount()
  expect(engine.stop).toHaveBeenCalled()
})

test('the floating button is always there with the tempo, opens the panel by hand and says when it sounds', () => {
  render(<FloatingMetronome song={{ id: 'a', title: 'Canción de ejemplo', bpm: 72 }} />)
  expect(screen.queryByRole('group', { name: 'Metrónomo' })).toBeNull()
  const pill = screen.getByRole('button', { name: 'Metrónomo, 72 BPM' })
  expect(pill.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(pill)
  fireEvent.click(within(screen.getByRole('group', { name: 'Metrónomo' })).getByRole('button', { name: 'Iniciar' }))
  expect(screen.getByRole('button', { name: 'Metrónomo, sonando a 72 BPM' })).toBeTruthy()
  expect(screen.queryByRole('combobox')).toBeNull()
})

test('with several songs the panel lists them with their BPM and reports the chosen one', () => {
  const onPick = vi.fn()
  const songs = [{ id: 'a', title: 'Canción de ejemplo', bpm: 72 }, { id: 'b', title: 'Himno ficticio' }]
  render(<FloatingMetronome song={songs[0]} songs={songs} onPick={onPick} />)
  fireEvent.click(screen.getByRole('button', { name: 'Metrónomo, 72 BPM' }))
  const select = screen.getByRole('combobox', { name: 'Canción del metrónomo' }) as HTMLSelectElement
  expect([...select.options].map((option) => option.textContent)).toEqual(['Canción de ejemplo · 72 BPM', 'Himno ficticio · sin BPM'])
  fireEvent.change(select, { target: { value: 'b' } })
  expect(onPick).toHaveBeenCalledWith('b')
})
