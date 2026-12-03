import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { church, mount } from '../calendar/test-utils'
import type { SectionType } from '../lyrics/lyrics-model'
import { SectionTypesPage } from './SectionTypesPage'
import { SongsPage } from './SongsPage'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const initial = (): SectionType[] => [
  { id: 'intro', name: 'Intro', keywords: [], system: null, position: 0, uses: 0 },
  { id: 'verso', name: 'Verso', keywords: ['estrofa', 'e'], system: 'VERSE', position: 1, uses: 0 },
  { id: 'coro', name: 'Coro', keywords: ['chorus'], system: 'CHORUS', position: 2, uses: 4 },
  { id: 'puente', name: 'Puente', keywords: ['bridge'], system: null, position: 3, uses: 2 },
]

/** Servidor ficticio en memoria: lista, alta, edición, orden y baja como los haría la API. */
function stub(canCreate: boolean, reply?: (method: string, url: string, body: unknown) => Response | undefined) {
  let types = initial()
  const calls: Array<{ method: string; url: string; body: unknown }> = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ method, url, body })
    const own = reply?.(method, url, body)
    if (own) return own
    if (url === '/api/active-church') return json(200, church)
    if (url === '/api/songs/access') return json(200, { canCreate })
    if (url.startsWith('/api/songs?')) return json(200, [])
    if (url === '/api/section-types' && method === 'GET') return json(200, types)
    if (url === '/api/section-types' && method === 'POST') {
      const created = { id: 'nuevo', system: null, position: types.length, uses: 0, keywords: [], ...body }
      types = [...types, created]
      return json(201, created)
    }
    if (url === '/api/section-types/order') {
      types = body.ids.map((id: string, position: number) => ({ ...types.find((type) => type.id === id)!, position }))
      return json(200, types)
    }
    const id = url.replace('/api/section-types/', '')
    if (method === 'PATCH') { types = types.map((type) => (type.id === id ? { ...type, ...body } : type)); return json(200, types.find((type) => type.id === id)) }
    if (method === 'DELETE') { types = types.filter((type) => type.id !== id); return new Response(null, { status: 204 }) }
    return json(404, {})
  }))
  return calls
}
const page = () => mount(<Routes><Route path="/canciones/tipos" element={<SectionTypesPage />} /></Routes>, '/canciones/tipos')
const rows = async () => within(await screen.findByRole('list', { name: 'Tipos de sección' })).getAllByRole('listitem')

test('lists the types in order with their keywords and how many sections use them', async () => {
  stub(true)
  page()
  expect((await rows()).map((row) => row.querySelector('span')!.textContent)).toEqual(['Intro', 'Verso', 'Coro', 'Puente'])
  expect(screen.getByText('estrofa, e')).toBeTruthy()
  expect(screen.getByText('En 4 secciones')).toBeTruthy()
  expect(screen.getByText('En 2 secciones')).toBeTruthy()
})

test('Quitar is disabled for Verso, Coro and a type in use, with the reason; an unused type is removed after confirming', async () => {
  const calls = stub(true)
  page()
  await rows()
  for (const [name, reason] of [['Verso', 'Verso y Coro no se pueden quitar'], ['Coro', 'Verso y Coro no se pueden quitar'], ['Puente', 'Está en 2 secciones']]) {
    const button = screen.getByRole('button', { name: `Quitar ${name}` }) as HTMLButtonElement
    expect(button.disabled, name).toBe(true)
    expect(button.getAttribute('title')).toBe(reason)
  }
  fireEvent.click(screen.getByRole('button', { name: 'Quitar Intro' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Quitar tipo' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Quitar Intro' })).toBeNull())
  expect(calls.some((call) => call.method === 'DELETE' && call.url === '/api/section-types/intro')).toBe(true)
})

test('adding a type posts its name and comma separated keywords and the list refreshes', async () => {
  const calls = stub(true)
  page()
  await rows()
  const form = screen.getByRole('region', { name: 'Agregar tipo' })
  fireEvent.change(within(form).getByLabelText('Nombre'), { target: { value: ' Interludio ' } })
  fireEvent.change(within(form).getByLabelText('Palabras para reconocerlo'), { target: { value: 'inter, , pausa ' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Agregar tipo' }))
  await waitFor(async () => expect((await rows()).map((row) => row.querySelector('span')!.textContent)).toContain('Interludio'))
  expect(calls.find((call) => call.method === 'POST')?.body).toEqual({ name: 'Interludio', keywords: ['inter', 'pausa'] })
  expect(calls.filter((call) => call.method === 'GET' && call.url === '/api/section-types').length).toBeGreaterThan(1)
})

test('a rename the server refuses shows the conflict on its field', async () => {
  stub(true, (method, _url, body) => {
    const { name, keywords } = (body ?? {}) as { name?: string; keywords?: string[] }
    if (method !== 'PATCH') return undefined
    if (name === 'Coro') return new Response(JSON.stringify({ error: 'Name taken' }), { status: 409 })
    if (keywords?.some((word) => word.toLowerCase() === 'chorus')) return new Response(JSON.stringify({ error: 'Keyword taken', keyword: 'chorus' }), { status: 409 })
    return undefined
  })
  page()
  await rows()
  fireEvent.click(screen.getByRole('button', { name: 'Editar Puente' }))
  const sheet = await screen.findByRole('dialog', { name: 'Editar «Puente»' })
  fireEvent.change(within(sheet).getByLabelText('Nombre'), { target: { value: 'Coro' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Guardar cambios' }))
  expect(await within(sheet).findByText('Ya hay un tipo con ese nombre.')).toBeTruthy()
  fireEvent.change(within(sheet).getByLabelText('Nombre'), { target: { value: 'Puente' } })
  fireEvent.change(within(sheet).getByLabelText('Palabras para reconocerlo'), { target: { value: 'bridge, Chorus' } })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Guardar cambios' }))
  expect(await within(sheet).findByText('«Chorus» ya reconoce a otro tipo.')).toBeTruthy()
})

test('moving a type with the keyboard saves the new order and keeps the focus on its grip', async () => {
  const calls = stub(true)
  page()
  await rows()
  fireEvent.keyDown(screen.getByRole('button', { name: /^Mover Intro\. Posición 1 de 4/ }), { key: 'ArrowDown' })
  await waitFor(() => expect(calls.find((call) => call.method === 'PUT')?.body).toEqual({ ids: ['verso', 'intro', 'coro', 'puente'] }))
  const grip = await screen.findByRole('button', { name: 'Mover Intro. Posición 2 de 4. Usa las flechas arriba y abajo.' })
  await waitFor(() => expect(document.activeElement).toBe(grip))
})

test('who cannot edit the library sees a notice and no controls', async () => {
  stub(false)
  page()
  expect(await screen.findByText('Solo quien edita la biblioteca puede cambiar los tipos de sección.')).toBeTruthy()
  expect(screen.queryByRole('list', { name: 'Tipos de sección' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Agregar tipo' })).toBeNull()
})

test('the songs page links to the types only for who can edit the library', async () => {
  stub(true)
  const { unmount } = mount(<Routes><Route path="/canciones" element={<SongsPage />} /></Routes>, '/canciones')
  expect((await screen.findByRole('link', { name: 'Tipos de sección' })).getAttribute('href')).toBe('/canciones/tipos')
  unmount()
  stub(false)
  mount(<Routes><Route path="/canciones" element={<SongsPage />} /></Routes>, '/canciones')
  expect(await screen.findByText('Aún no hay canciones')).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Tipos de sección' })).toBeNull()
})
