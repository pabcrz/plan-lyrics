import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { SongListPage } from './SongListPage'

// La lista es pública: no usa Clerk.
vi.mock('@clerk/react', () => ({}))
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear() })

const songs = [
  { id: 's1', title: 'Bendito ficticio', author: 'Autora Uno', key: 'G', bpm: 72, hasLyrics: true },
  { id: 's2', title: 'Himno inventado', key: 'D', bpm: 128 },
  { id: 's3', title: 'Sin datos ficticio' },
]
const open = () => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><SongListPage /></MemoryRouter></QueryClientProvider>)
const names = () => screen.queryAllByRole('heading', { level: 2 }).map((heading) => songs.find((song) => heading.textContent?.replace(/^\d+/, '').startsWith(song.title))?.title)

test('lists every song without a session, even one with no author, key or tempo', async () => {
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => { void url; void init; return new Response(JSON.stringify(songs)) })
  vi.stubGlobal('fetch', fetcher)
  open()
  expect(await screen.findByRole('heading', { name: /Bendito ficticio/ })).toBeTruthy()
  expect(fetcher.mock.calls[0]![0]).toBe('/api/public/songs')
  expect(fetcher.mock.calls[0]![1]).toMatchObject({ credentials: 'omit', cache: 'no-store' })
  expect(names()).toEqual(['Bendito ficticio', 'Himno inventado', 'Sin datos ficticio'])
  expect(screen.getByText('72 BPM')).toBeTruthy()
  expect(screen.getByText('3 cantos')).toBeTruthy()
})

test('searches by title or author ignoring case and accents', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(songs))))
  open()
  await screen.findByRole('heading', { name: /Bendito ficticio/ })
  fireEvent.change(screen.getByLabelText('Buscar por título o autor'), { target: { value: 'AUTORA' } })
  expect(names()).toEqual(['Bendito ficticio'])
  fireEvent.change(screen.getByLabelText('Buscar por título o autor'), { target: { value: 'himno' } })
  expect(names()).toEqual(['Himno inventado'])
  fireEvent.change(screen.getByLabelText('Buscar por título o autor'), { target: { value: 'zzz' } })
  expect(screen.getByText('Nada coincide con esa búsqueda.')).toBeTruthy()
})

test('after one visit it still opens from the saved copy when there is no connection', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(songs))))
  open()
  await screen.findByRole('heading', { name: /Bendito ficticio/ })
  cleanup()
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
  open()
  expect(await screen.findByText('Copia guardada en este dispositivo')).toBeTruthy()
  expect(screen.getByRole('heading', { name: /Himno inventado/ })).toBeTruthy()
})

test('without a copy and without connection it says so, and an empty list says it is empty', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
  open()
  expect(await screen.findByText('No se pudo cargar la lista')).toBeTruthy()
  cleanup()
  vi.stubGlobal('fetch', vi.fn(async () => new Response('[]')))
  open()
  expect(await screen.findByText('Aún no hay cantos en la lista.')).toBeTruthy()
})

test('a song with lyrics opens as a hymnal page, asks for the lyrics once, and a song without them cannot be opened', async () => {
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    void init
    return new Response(url.endsWith('/s1/lyrics') ? JSON.stringify({ sections: [{ name: 'Verso', text: 'Línea pública', repeat: 1 }, { name: 'Coro', text: 'Coro público', repeat: 2 }] }) : JSON.stringify(songs))
  })
  vi.stubGlobal('fetch', fetcher)
  open()
  await screen.findByRole('heading', { name: /Bendito ficticio/ })
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('button', { name: /Himno inventado/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Bendito ficticio' }))
  expect(await screen.findByText('Línea pública')).toBeTruthy()
  expect(screen.getByRole('heading', { level: 1, name: 'Bendito ficticio' })).toBeTruthy()
  expect(screen.getByText(/Coro público/)).toBeTruthy()
  expect(screen.queryByLabelText('Buscar por título o autor')).toBeNull()
  expect(fetcher.mock.calls[1]![0]).toBe('/api/public/songs/s1/lyrics')
  expect(fetcher.mock.calls[1]![1]).toMatchObject({ credentials: 'omit', cache: 'no-store' })
  fireEvent.click(screen.getByRole('button', { name: 'Índice' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Bendito ficticio' }))
  expect(await screen.findByText('Línea pública')).toBeTruthy()
  expect(fetcher).toHaveBeenCalledTimes(2)
})

test('turns the page to the next song that has lyrics, skipping the ones without', async () => {
  const more = [...songs, { id: 's4', title: 'Cuarto ficticio', hasLyrics: true }]
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(url.includes('/lyrics') ? JSON.stringify({ sections: [{ name: 'Verso', text: `Letra de ${url.split('/')[4]}`, repeat: 1 }] }) : JSON.stringify(more))))
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Bendito ficticio' }))
  expect(await screen.findByText('Letra de s1')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Siguiente: Cuarto ficticio' }))
  expect(await screen.findByText('Letra de s4')).toBeTruthy()
})

test('a lyrics that cannot be loaded says so and the index is one tap away', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.includes('/lyrics') ? new Response('{}', { status: 404 }) : new Response(JSON.stringify(songs)))))
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Bendito ficticio' }))
  expect(await screen.findByText('No se pudo cargar la letra')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Índice' }))
  expect(await screen.findByRole('heading', { name: /Himno inventado/ })).toBeTruthy()
})

test('the general list keeps its saved copy whatever the failure is', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(songs))))
  open()
  await screen.findByRole('heading', { name: /Bendito ficticio/ })
  cleanup()
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
  open()
  expect(await screen.findByText('Copia guardada en este dispositivo')).toBeTruthy()
  expect(screen.getByRole('heading', { name: /Bendito ficticio/ })).toBeTruthy()
})
