import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { church, mount } from '../calendar/test-utils'
import { LyricsEditPage } from '../lyrics/LyricsEditPage'
import { stubLyrics, type LyricsOptions } from '../lyrics/lyrics-test-utils'
import { EditSongPage } from './EditSongPage'
import { SongsPage } from './SongsPage'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

// Solo datos ficticios.
const library = [{ id: 's1', title: 'Canción de ejemplo', author: 'Autora Uno' }, { id: 's2', title: 'Otra canción inventada', author: '' }]
const desktop = (matches: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }))

/** La letra la sirve `stubLyrics`; aquí se agregan la biblioteca y el guardado de título y autor. */
function server(options: LyricsOptions & { songFailure?: Response } = {}) {
  const lyrics = stubLyrics(options)
  const lyricsFetch = globalThis.fetch
  const patches: unknown[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
    if (url === '/api/active-church') return reply(200, church)
    if (url === '/api/songs/access') return reply(200, { canCreate: true })
    if (url.startsWith('/api/songs?')) return reply(200, library)
    if (url === '/api/songs/s1' && init?.method === 'PATCH') {
      patches.push(JSON.parse(String(init.body)))
      return options.songFailure ?? reply(200, { id: 's1', ...JSON.parse(String(init.body)) })
    }
    return lyricsFetch(url, init)
  }))
  return { patches, puts: lyrics.writes }
}

const app = (path = '/canciones') => mount(
  <Routes>
    <Route path="/canciones" element={<SongsPage />}>
      <Route path=":songId/editar" element={<EditSongPage />} />
    </Route>
    <Route path="/canciones/:songId/letra" element={<p>Vista de la letra</p>} />
    <Route path="/canciones/:songId/letra/editar" element={<LyricsEditPage />} />
  </Routes>, path)

async function open() {
  app()
  fireEvent.click(await screen.findByText('Canción de ejemplo'))
  await screen.findByRole('group', { name: 'Sección 1 de 3' })
}
const save = () => screen.getByRole('button', { name: 'Guardar' })

test('on desktop the panel edits title, author and lyrics together, with one Guardar', async () => {
  desktop(true)
  server()
  await open()
  expect(screen.getByLabelText('Título')).toHaveValue('Canción de ejemplo')
  expect(screen.getByLabelText('Autor (opcional)')).toHaveValue('Autora Uno')
  expect(screen.getByRole('button', { name: 'Pegar canto completo' })).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'Orden del canto' })).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: 'Guardar' })).toHaveLength(1)
  expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Eliminar canción' })).toBeInTheDocument()
  expect(save()).toBeDisabled()
})

test('changing only the title sends only the song', async () => {
  desktop(true)
  const api = server()
  await open()
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Título nuevo' } })
  fireEvent.click(save())
  expect(await screen.findByText('Elige una canción')).toBeInTheDocument()
  expect(api.patches).toEqual([{ title: 'Título nuevo', author: 'Autora Uno' }])
  expect(api.puts()).toHaveLength(0)
})

test('the title is still required in the panel', async () => {
  desktop(true)
  const api = server()
  await open()
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: ' ' } })
  fireEvent.click(save())
  expect(await screen.findByText('Escribe el título.')).toBeInTheDocument()
  expect(api.patches).toHaveLength(0)
})

test('changing only the lyrics sends only the lyrics', async () => {
  desktop(true)
  const api = server()
  await open()
  fireEvent.change(screen.getAllByLabelText('Texto')[0], { target: { value: 'Texto nuevo inventado' } })
  fireEvent.click(save())
  expect(await screen.findByText('Elige una canción')).toBeInTheDocument()
  expect(api.patches).toHaveLength(0)
  expect(api.puts()).toHaveLength(1)
})

test('changing both sends both', async () => {
  desktop(true)
  const api = server()
  await open()
  fireEvent.change(screen.getByLabelText('Autor (opcional)'), { target: { value: '' } })
  fireEvent.change(screen.getAllByLabelText('Texto')[0], { target: { value: 'Texto nuevo inventado' } })
  fireEvent.click(save())
  expect(await screen.findByText('Elige una canción')).toBeInTheDocument()
  expect(api.patches).toEqual([{ title: 'Canción de ejemplo', author: '' }])
  expect(api.puts()).toHaveLength(1)
})

test('when the song saves and the lyrics do not, it says so and keeps the edits', async () => {
  desktop(true)
  const api = server({ writeStatus: 500 })
  await open()
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Título nuevo' } })
  fireEvent.change(screen.getAllByLabelText('Texto')[0], { target: { value: 'Texto nuevo inventado' } })
  fireEvent.click(save())
  expect(await screen.findByText(/Se guardaron el título y el autor, pero no la letra\./)).toBeInTheDocument()
  expect(screen.getByLabelText('Título')).toHaveValue('Título nuevo')
  expect(screen.getAllByLabelText('Texto')[0]).toHaveValue('Texto nuevo inventado')
  expect(api.patches).toHaveLength(1)
  // Al reintentar, la canción ya está guardada: solo va la letra.
  fireEvent.click(save())
  await waitFor(() => expect(api.puts()).toHaveLength(2))
  expect(api.patches).toHaveLength(1)
})

test('when the song does not save, the lyrics are not sent and the edits stay', async () => {
  desktop(true)
  const api = server({ songFailure: new Response(JSON.stringify({ error: 'Song exists' }), { status: 409 }) })
  await open()
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Repetido' } })
  fireEvent.change(screen.getAllByLabelText('Texto')[0], { target: { value: 'Texto nuevo inventado' } })
  fireEvent.click(save())
  expect(await screen.findByText(/Ya existe una canción con ese título y autor\..*No se guardó nada/)).toBeInTheDocument()
  expect(api.puts()).toHaveLength(0)
  expect(screen.getAllByLabelText('Texto')[0]).toHaveValue('Texto nuevo inventado')
})

test('a published lyric asks before saving, and a version conflict is explained, from the panel', async () => {
  desktop(true)
  const api = server({ published: true, writeStatus: 409 })
  await open()
  fireEvent.change(screen.getAllByLabelText('Texto')[0], { target: { value: 'Texto nuevo inventado' } })
  fireEvent.click(save())
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Guardar y mantener publicada' }))
  expect(await screen.findByText('La letra cambió mientras la editabas')).toBeInTheDocument()
  expect(api.puts()).toHaveLength(1)
  expect(screen.getAllByLabelText('Texto')[0]).toHaveValue('Texto nuevo inventado')
})

test('switching songs or starting a new one with unsaved changes asks first, and keeps the edits until discarded', async () => {
  desktop(true)
  server()
  await open()
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Título cambiado' } })
  fireEvent.click(screen.getByText('Otra canción inventada'))
  const sheet = await screen.findByRole('dialog', { name: '¿Cambiar sin guardar?' })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Seguir editando' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '¿Cambiar sin guardar?' })).not.toBeInTheDocument())
  expect(screen.getByLabelText('Título')).toHaveValue('Título cambiado')
  fireEvent.click(screen.getAllByRole('button', { name: /Nueva/ })[0]!)
  fireEvent.click(within(await screen.findByRole('dialog', { name: '¿Cambiar sin guardar?' })).getByRole('button', { name: 'Seguir editando' }))
  fireEvent.click(screen.getByText('Otra canción inventada'))
  fireEvent.click(within(await screen.findByRole('dialog', { name: '¿Cambiar sin guardar?' })).getByRole('button', { name: 'Descartar cambios' }))
  await waitFor(() => expect(screen.getByLabelText('Título')).toHaveValue('Otra canción inventada'))
})

test('with unsaved changes, the main navigation asks first and closing the tab is held back', async () => {
  desktop(true)
  server()
  await open()
  const unload = () => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented }
  expect(unload()).toBe(false)
  fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Título cambiado' } })
  expect(unload()).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Inicio' }))
  fireEvent.click(within(await screen.findByRole('dialog', { name: '¿Cambiar sin guardar?' })).getByRole('button', { name: 'Seguir editando' }))
  expect(screen.getByLabelText('Título')).toHaveValue('Título cambiado')
})

test('switching songs without changes opens the other song right away', async () => {
  desktop(true)
  server()
  await open()
  fireEvent.click(screen.getByText('Otra canción inventada'))
  await waitFor(() => expect(screen.getByLabelText('Título')).toHaveValue('Otra canción inventada'))
  expect(screen.queryByRole('dialog', { name: '¿Cambiar sin guardar?' })).not.toBeInTheDocument()
})

test('on mobile the edit screen keeps only title and author, and the lyrics editor stays apart', async () => {
  desktop(false)
  server()
  app('/canciones/s1/editar')
  expect(await screen.findByLabelText('Título')).toHaveValue('Canción de ejemplo')
  expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Pegar canto completo' })).not.toBeInTheDocument()
  cleanup()
  server()
  app('/canciones/s1/letra/editar')
  expect(await screen.findByRole('group', { name: 'Sección 1 de 3' })).toBeInTheDocument()
  expect(screen.queryByLabelText('Título')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Volver a la letra' })).toBeInTheDocument()
})
