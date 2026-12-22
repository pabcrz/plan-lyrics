import '@testing-library/jest-dom/vitest'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { church } from '../calendar/test-utils'
import { chorded, stubLyrics } from '../lyrics/lyrics-test-utils'
import { LyricsEditPage } from '../lyrics/LyricsEditPage'
import { EditSongPage } from './EditSongPage'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))
afterEach(() => { cleanup(); vi.unstubAllGlobals(); onlineManager.setOnline(true) })

// Solo datos ficticios. La aplicación arranca con lo último visto, guardado en el dispositivo, y eso puede ser viejo.
const old = { title: 'Título viejo', author: 'Autora vieja', bpm: 72, links: ['https://youtu.be/ejemplo'] }

function open(wide: boolean, lyricsStatus?: number, screenPath = 'editar', fromList = true) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: wide, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }))
  stubLyrics({ song: { title: 'Título nuevo', author: '', bpm: null, links: [] }, sections: chorded, readStatus: lyricsStatus })
  const lyricsFetch = globalThis.fetch
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const reply = (body: unknown) => new Response(JSON.stringify(body))
    if (url === '/api/active-church') return reply(church)
    // La primera página de la biblioteca no trae este canto.
    if (url.startsWith('/api/songs?')) return reply([])
    if (url === '/api/songs/access') return reply({ canCreate: true })
    // Llega después de la letra, como en una red lenta.
    if (url.endsWith('/church')) return await new Promise((done) => setTimeout(done, 100)), reply({ inChurch: true, isNew: true, canEdit: true })
    return lyricsFetch(url, init)
  }))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(['lyrics', 's1'], { ...old, version: 1, published: true, key: null, canEdit: true, sections: [], order: [] })
  client.setQueryData(['songs', 'church', 's1'], { inChurch: true, isNew: false, canEdit: true })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[{ pathname: `/canciones/s1/${screenPath}`, state: fromList ? { song: { id: 's1', ...old } } : null }]}>
        <Routes>
          <Route path="/canciones/:songId/editar" element={<EditSongPage />} />
          <Route path="/canciones/:songId/letra/editar" element={<LyricsEditPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

for (const wide of [false, true]) test(`«Editar canción» shows what the server has, not the copy kept on the device (${wide ? 'desktop' : 'phone'})`, async () => {
  open(wide)
  expect(await screen.findByDisplayValue('Título nuevo')).toBeInTheDocument()
  expect(screen.getByLabelText('Autor (opcional)')).toHaveValue('')
  expect(screen.getByLabelText('BPM (opcional)')).toHaveValue('')
  expect(screen.queryByRole('button', { name: 'Quitar enlace 1' })).not.toBeInTheDocument()
  expect(screen.getByRole('switch', { name: /Canto nuevo/ })).toBeChecked()
})

for (const wide of [false, true]) test(`when the server fails, the old copy is not offered for editing (${wide ? 'desktop' : 'phone'})`, async () => {
  open(wide, 500)
  expect(await screen.findByRole('alert')).toBeInTheDocument()
  expect(screen.queryByLabelText('Título')).not.toBeInTheDocument()
})

for (const [name, wide, screenPath] of [['phone', false, 'editar'], ['desktop', true, 'editar'], ['lyrics editor', false, 'letra/editar']] as const) test(`offline, the editor says so instead of loading forever (${name})`, async () => {
  onlineManager.setOnline(false)
  open(wide, undefined, screenPath)
  expect(await screen.findByText('Sin conexión. Conéctate para editar.')).toBeInTheDocument()
  expect(screen.queryByLabelText('Título')).not.toBeInTheDocument()
})

// Al recargar no queda nada de la lista: el canto se abre por su id, esté o no entre los primeros resultados.
test('reloading the desktop editor opens the song even when the first page of the library does not include it', async () => {
  open(true, undefined, 'editar', false)
  expect(await screen.findByDisplayValue('Título nuevo')).toBeInTheDocument()
})
