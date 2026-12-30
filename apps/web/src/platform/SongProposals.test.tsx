import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { SongProposalsLink } from '../access/AccessLinks'
import { church, mount } from '../calendar/test-utils'
import { SongProposalPage, SongProposalsPage } from './SongProposalsPage'
import type { SongReview } from './song-proposals-api'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

// Solo textos inventados.
const row = { id: 'p1', kind: 'version', title: 'Canto base', author: 'Autora Uno', church: 'Betel', sentAt: '2026-12-29T18:00:00Z' }
const section = (ref: string, text: string, more = {}) => ({ ref, type: 'verso', typeName: 'Verso', label: ref, text, repeat: 1, chordPro: null, ...more })
const review: SongReview = {
  kind: 'version', church: 'Betel', sentAt: row.sentAt, seen: 'visto-1', originalChanged: false,
  song: { title: 'Canto base', author: '', published: true, bpm: 82, links: [], key: 'A', sections: [section('1', 'Camino sobre el mar', { differs: 'text' }), section('2', 'Cierre nuevo', { differs: 'new' })] },
  original: { title: 'Canto base', author: 'Autora Uno', published: true, bpm: 70, links: [], key: 'G', sections: [section('1', 'Camino bajo el cielo')] },
}
function server({ owner = true, found = review, decision }: { owner?: boolean; found?: SongReview; decision?: { status: number; body: unknown } } = {}) {
  const calls: Array<{ url: string; body?: unknown }> = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, ...(init?.body ? { body: JSON.parse(String(init.body)) as unknown } : {}) })
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
    if (url === '/api/access') return reply(200, { owner, accountManager: false })
    if (url === '/api/active-church') return reply(200, church)
    if (url === '/api/platform/song-proposals') return reply(200, [row])
    if (url === '/api/platform/song-proposals/p1') return reply(200, found)
    if (url.endsWith('/decision')) return reply(decision?.status ?? 200, decision?.body ?? { ok: true })
    return reply(404, { error: 'x' })
  }))
  return { calls, sent: () => calls.filter((call) => call.url.endsWith('/decision')).map((call) => call.body) }
}
const app = (path = '/propuestas-de-cantos') => mount(<Routes><Route path="/" element={<SongProposalsLink />} /><Route path="/propuestas-de-cantos" element={<SongProposalsPage />} /><Route path="/propuestas-de-cantos/:proposalId" element={<SongProposalPage />} /></Routes>, path)
const act = async (button: string) => fireEvent.click(await screen.findByRole('button', { name: button }))
const inSheet = async () => within(await screen.findByRole('dialog'))

test('only the platform owner sees the entry, with how many wait, and the list', async () => {
  server()
  app('/')
  await act('Propuestas de cantos (1)')
  expect(await screen.findByText('Canto base · Autora Uno')).toBeInTheDocument()
  expect(screen.getByText('Cambia un canto de General · Betel · 29 de diciembre')).toBeInTheDocument()
  cleanup()
  const { calls } = server({ owner: false })
  app()
  expect(await screen.findByText('Sin permiso')).toBeInTheDocument()
  expect(calls.some((call) => call.url.startsWith('/api/platform'))).toBe(false)
})

test('the review marks what differs, says which data change and lets compare with General', async () => {
  server({ found: { ...review, originalChanged: true } })
  app('/propuestas-de-cantos/p1')
  expect(await screen.findByText('Cambia la letra')).toBeInTheDocument()
  expect(screen.getByText('Sección nueva')).toBeInTheDocument()
  expect(screen.getByText('General cambió después de que se envió.')).toBeInTheDocument()
  const data = screen.getByRole('region', { name: 'Datos que cambian' })
  expect(data).toHaveTextContent('Tono base: G → A')
  expect(data).toHaveTextContent('BPM: 70 → 82')
  // The version left the author blank: General keeps its own.
  expect(data).not.toHaveTextContent('Autor')
  await act('En General')
  expect(within(screen.getByRole('list', { name: 'Letra en General' })).getByText('Camino bajo el cielo')).toBeInTheDocument()
})

test('replacing says what happens, sends what was seen and goes back to the list', async () => {
  const { sent } = server()
  app('/propuestas-de-cantos/p1')
  await act('Reemplazar el de General')
  const sheet = await inSheet()
  expect(sheet.getByText(/Betel volverá a usar el de General/)).toBeInTheDocument()
  expect(sent()).toEqual([])
  fireEvent.click(sheet.getByRole('button', { name: 'Reemplazar' }))
  expect(await screen.findByText('Canto base · Autora Uno')).toBeInTheDocument()
  expect(sent()).toEqual([{ decision: 'replace', seen: 'visto-1' }])
})

test('one more version needs a title General does not have', async () => {
  const { sent } = server({ decision: { status: 409, body: { error: 'Song exists' } } })
  app('/propuestas-de-cantos/p1')
  await act('Agregar como otra versión')
  const sheet = await inSheet()
  fireEvent.change(sheet.getByLabelText('Título en General'), { target: { value: ' Canto base (acústico) ' } })
  fireEvent.click(sheet.getByRole('button', { name: 'Agregar a General' }))
  expect(await sheet.findByRole('alert')).toHaveTextContent('General ya tiene un canto con ese título y autor')
  expect(sent()).toEqual([{ decision: 'add', seen: 'visto-1', title: 'Canto base (acústico)' }])
})

test('when it changed meanwhile, nothing is accepted and it is read again', async () => {
  const { calls } = server({ decision: { status: 409, body: { error: 'Proposal changed' } } })
  app('/propuestas-de-cantos/p1')
  await act('Reemplazar el de General')
  fireEvent.click((await inSheet()).getByRole('button', { name: 'Reemplazar' }))
  expect(await screen.findByText(/cambió mientras lo revisabas/)).toBeInTheDocument()
  await waitFor(() => expect(calls.filter((call) => call.url === '/api/platform/song-proposals/p1')).toHaveLength(2))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('a new song or an arrangement replaces nothing, and rejecting asks first', async () => {
  const { sent } = server({ found: { ...review, kind: 'new', original: null } })
  app('/propuestas-de-cantos/p1')
  await screen.findByRole('button', { name: 'Agregar a General' })
  expect(screen.queryByRole('button', { name: 'Reemplazar el de General' })).not.toBeInTheDocument()
  expect(screen.queryByRole('group', { name: 'Qué letra se ve' })).not.toBeInTheDocument()
  await act('Rechazar')
  fireEvent.click((await inSheet()).getByRole('button', { name: 'Rechazar' }))
  await waitFor(() => expect(sent()).toEqual([{ decision: 'reject' }]))
})

test('what General would lose is said before deciding, marked in its lyrics and repeated when confirming', async () => {
  const original = { ...review.original!, sections: [section('1', 'Camino bajo el cielo'), section('9', 'Puente que se pierde')] }
  server({ found: { ...review, original } })
  app('/propuestas-de-cantos/p1')
  expect(await screen.findByText('Se quitan: Verso 9.')).toBeInTheDocument()
  await act('En General')
  expect(screen.getAllByText('No está en la propuesta')).toHaveLength(1)
  await act('Reemplazar el de General')
  expect((await inSheet()).getByText(/General pierde: Verso 9\./)).toBeInTheDocument()
  cleanup()
  // Without lyrics of its own, the version leaves those of General. An arrangement replaces nothing.
  for (const found of [{ ...review, original, song: { ...review.song, sections: [] } }, { ...review, original, kind: 'arrangement' as const }]) {
    server({ found })
    app('/propuestas-de-cantos/p1')
    await act('En General')
    expect(screen.queryByText(/Se quitan/)).not.toBeInTheDocument()
    expect(screen.queryByText('No está en la propuesta')).not.toBeInTheDocument()
    cleanup()
  }
})

test('it says when accepting makes the lyrics public', async () => {
  const PUBLIC = /cancionero público/
  server({ found: { ...review, original: { ...review.original!, published: false } } })
  app('/propuestas-de-cantos/p1')
  await act('Reemplazar el de General')
  expect((await inSheet()).getByText(PUBLIC)).toBeInTheDocument()
  cleanup()
  server()
  app('/propuestas-de-cantos/p1')
  await act('Reemplazar el de General')
  expect((await inSheet()).queryByText(PUBLIC)).not.toBeInTheDocument()
  fireEvent.click((await inSheet()).getByRole('button', { name: 'Cancelar' }))
  await act('Agregar como otra versión')
  expect((await inSheet()).getByText(PUBLIC)).toBeInTheDocument()
})

test('a replacement that would repeat another song says what to do, since it has no title to write', async () => {
  server({ decision: { status: 409, body: { error: 'Song exists' } } })
  app('/propuestas-de-cantos/p1')
  await act('Reemplazar el de General')
  const sheet = await inSheet()
  fireEvent.click(sheet.getByRole('button', { name: 'Reemplazar' }))
  expect(await sheet.findByRole('alert')).toHaveTextContent('Agrégalo como otra versión con otro título, o pide a Betel que cambie el suyo.')
})
