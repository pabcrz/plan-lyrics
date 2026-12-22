import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation, useParams } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { church, mount } from '../calendar/test-utils'
import { LyricsEditPage } from '../lyrics/LyricsEditPage'
import { LyricsPage } from '../lyrics/LyricsPage'
import { chorded, stubLyrics, type LyricsOptions } from '../lyrics/lyrics-test-utils'
import { EditSongPage } from './EditSongPage'
import { SongsPage } from './SongsPage'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

// Solo datos ficticios.
const desktop = (matches: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }))

function server(options: LyricsOptions & { patchReply?: Response } = {}) {
  const lyrics = stubLyrics({ song: { title: 'Canción de ejemplo', author: 'Autora Uno', bpm: null }, sections: chorded, ...options })
  const lyricsFetch = globalThis.fetch
  const urls: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
    if (init?.method && init.method !== 'GET') urls.push(`${init.method} ${url}`)
    if (url === '/api/active-church') return reply(200, church)
    if (url === '/api/songs/access') return reply(200, { canCreate: true })
    if (url.startsWith('/api/songs?')) return reply(200, [{ id: 's1', title: 'Canción de ejemplo', author: 'Autora Uno' }])
    if (url.endsWith('/church')) return reply(200, { inChurch: true, isNew: false, canEdit: true })
    if (url === '/api/songs/s1' && init?.method === 'PATCH') return options.patchReply ?? reply(200, { id: 'v1', ...JSON.parse(String(init.body)) })
    return lyricsFetch(url, init)
  }))
  return { urls, writes: lyrics.writes }
}

const Id = ({ screen: name }: { screen: string }) => <p>{name} de {useParams().songId}</p>
const Path = () => <output data-testid="path">{useLocation().pathname}</output>
const app = (path: string, view = <Id screen="Letra" />) => mount(
  <><Path /><Routes>
    <Route path="/canciones" element={<SongsPage />}>
      <Route path=":songId/editar" element={<EditSongPage />} />
    </Route>
    <Route path="/canciones/:songId/letra" element={view} />
    <Route path="/canciones/:songId/letra/editar" element={<LyricsEditPage />} />
  </Routes></>, path)
const rename = async () => fireEvent.change(await screen.findByLabelText('Título'), { target: { value: 'Canción de la iglesia' } })

test('a General song warns that saving creates the church version, and offers no deleting', async () => {
  desktop(false)
  server({ versionOf: { makesCopy: true } })
  app('/canciones/s1/editar')
  expect(await screen.findByText(/se crea la versión de tu iglesia/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Eliminar canción' })).not.toBeInTheDocument()
})

test('a General song the church already replaced opens its version', async () => {
  server({ versionOf: { replacedBy: 'v1' }, movesTo: 'v1' })
  app('/canciones/s1/letra', <><Id screen="Letra" /><LyricsPage /></>)
  expect(await screen.findByText('Letra de v1')).toBeInTheDocument()
})

test('saving the data on the phone goes on with the version that was created', async () => {
  desktop(false)
  server({ versionOf: { makesCopy: true }, movesTo: 'v1' })
  app('/canciones/s1/editar')
  await rename()
  fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
  await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/canciones/v1/editar'))
})

test('one Guardar on desktop sends the lyrics to the version the data created', async () => {
  desktop(true)
  const { urls } = server({ versionOf: { makesCopy: true }, movesTo: 'v1' })
  app('/canciones/s1/editar')
  await rename()
  fireEvent.click(screen.getByRole('switch', { name: 'Publicable' }))
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
  await waitFor(() => expect(urls).toContain('PUT /api/songs/v1/lyrics'))
  expect(urls).not.toContain('PUT /api/songs/s1/lyrics')
})

test('a save refused because the version already exists offers to open it', async () => {
  desktop(false)
  server({ writeFailure: { status: 409, body: { error: 'Song replaced', songId: 'v1' } } })
  app('/canciones/s1/letra/editar')
  fireEvent.click(await screen.findByRole('switch', { name: 'Publicable' }))
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
  expect(await screen.findByText(/Tu iglesia ya tiene su versión/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Abrir la versión' }))
  expect(await screen.findByText('Letra de v1')).toBeInTheDocument()
})

test('a version shows which sections have their own text and which chords to review, and clears the mark', async () => {
  desktop(false)
  const [intro, verse, chorus] = chorded
  const { writes } = server({ sections: [{ ...intro!, ownText: true }, { ...verse!, reviewChords: true }, chorus!] })
  app('/canciones/v1/letra/editar')
  const card = await screen.findByRole('group', { name: 'Verso 1' })
  expect(within(card).getByText('Revisa los acordes')).toBeInTheDocument()
  expect(within(screen.getByRole('group', { name: 'Intro' })).getByText('Texto propio')).toBeInTheDocument()
  expect(within(screen.getByRole('group', { name: 'Coro' })).queryByText('Texto propio')).not.toBeInTheDocument()
  fireEvent.click(within(card).getByRole('button', { name: /Verso 1/ }))
  fireEvent.click(within(card).getByRole('button', { name: 'Ya los revisé' }))
  expect(within(card).queryByText('Revisa los acordes')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
  await waitFor(() => expect(writes()).toHaveLength(1))
  expect(writes()[0]!.body!.sections.map((section) => (section as { reviewed?: boolean }).reviewed)).toEqual([undefined, true, undefined])
})
