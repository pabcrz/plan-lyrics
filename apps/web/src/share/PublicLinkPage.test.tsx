import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { mount } from '../calendar/test-utils'
import { PublicLinkPage } from './PublicLinkPage'
import type { PublicView } from './share-api'

// La vista pública no usa Clerk: si lo hiciera, este doble sin nada fallaría la prueba.
vi.mock('@clerk/react', () => ({}))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const token = 'A'.repeat(12)
const open = () => mount(<Routes><Route path="/m/:token" element={<PublicLinkPage />} /></Routes>, `/m/${token}`)
const view = (over: Partial<PublicView> = {}): PublicView => ({
  version: 'FULL', church: 'Betel', activeUntil: '2027-01-26', blocks: { keys: false, notes: false, people: true }, closedDates: [],
  services: [{
    date: '2026-12-04', slot: 'SINGLE', time: '19:30', director: 'Ana Ramírez',
    setlist: [
      { kind: 'SONG', title: 'Canción de ejemplo', author: 'Autora Uno' }, { kind: 'MOMENT', name: 'Ofrenda' }, { kind: 'SONG', title: 'Himno ficticio', author: 'Autor Dos' },
    ],
    preaching: { topic: 'La fe', passages: ['Hebreos 11:1'], preacher: 'Luis Herrera' },
  }],
  ...over,
})
function serve(status: number, body: unknown) {
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => { void url; void init; return new Response(JSON.stringify(body), { status }) })
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}

test('shows the service without a session: no Authorization, no cookies, no cache', async () => {
  const fetcher = serve(200, view())
  open()
  // Un enlace de un solo servicio dice qué es y de qué iglesia encima de la fecha.
  expect(await screen.findByText('Servicio completo · Betel')).toBeTruthy()
  const [url, init] = fetcher.mock.calls[0]!
  expect(url).toBe(`/api/public/links/${token}`)
  expect(init).toMatchObject({ credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' })
  expect(JSON.stringify(init)).not.toMatch(/Authorization/i)
  expect(screen.getByText('Solo lectura · disponible hasta el 26 ene 2027')).toBeTruthy()
})

test('shows the date, time, director, numbered setlist with authors, and the preaching', async () => {
  serve(200, view())
  open()
  const card = (await screen.findByRole('heading', { name: /viernes,? 4 de diciembre/ })).closest('li')!
  expect(card.textContent).toContain('7:30 p.m.')
  expect(card.textContent).toContain('Dirige: Ana Ramírez')
  const items = within(within(card).getByRole('list', { name: 'Cantos' })).getAllByRole('listitem').map((item) => item.textContent)
  expect(items).toEqual(['1Canción de ejemploAutora Uno', 'Ofrenda', '2Himno ficticioAutor Dos'])
  const preaching = within(card).getByRole('region', { name: 'Predicación' })
  expect(preaching.textContent).toContain('Predica: Luis Herrera')
  expect(preaching.textContent).toContain('La fe')
  expect(within(preaching).getByRole('list', { name: 'Citas' }).textContent).toBe('Hebreos 11:1')
})

test('a special service is titled with its name and the date goes under it; praise says so first', async () => {
  const title = async (over: Partial<PublicView>, name?: string) => {
    serve(200, view({ ...over, services: [{ date: '2026-12-25', slot: 'SINGLE', ...(name ? { name } : {}), setlist: [] }] }))
    open()
    const heading = await screen.findByRole('heading', { level: 1 })
    const shown = [heading.textContent, heading.nextElementSibling?.textContent ?? '']
    cleanup()
    return shown
  }
  expect(await title({ version: 'CONGREGATION' }, 'Navidad')).toEqual(['Alabanza Navidad', 'viernes, 25 de diciembre'])
  expect(await title({ version: 'CONGREGATION' })).toEqual(['Alabanza viernes, 25 de diciembre', ''])
  expect(await title({ version: 'CONGREGATION' }, 'Alabanza de fin de año')).toEqual(['Alabanza de fin de año', 'viernes, 25 de diciembre'])
  expect(await title({ version: 'PREACHING' }, 'Bautizos')).toEqual(['Bautizos', 'viernes, 25 de diciembre'])
})

test('the ministry link is a roster: each date with its name, topic, who directs and who preaches, and the gaps said', async () => {
  serve(200, view({ version: 'MINISTRY', services: [
    { date: '2026-12-20', slot: 'SINGLE', director: 'Ana Ramírez', preaching: { topic: 'La fe', preacher: 'Luis Herrera' } },
    { date: '2026-12-25', slot: 'SINGLE', name: 'Navidad', director: 'Ana Ramírez', preaching: null },
  ] }))
  open()
  expect(await screen.findByRole('heading', { level: 1, name: 'Ministerio' })).toBeTruthy()
  const cards = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.closest('li')!.textContent)
  expect(cards).toEqual(['domingo, 20 de diciembreLa feDirige: Ana RamírezPredica: Luis Herrera', 'Navidadviernes, 25 de diciembreDirige: Ana RamírezPredica: por confirmar'])
  expect(screen.queryByRole('list', { name: 'Cantos' })).toBeNull()
})

test('tones appear only when the link carries them, and notes only when it includes them, as text', async () => {
  serve(200, view({ blocks: { keys: true, notes: true, people: true }, services: [{
    date: '2026-12-04', slot: 'SINGLE', setlist: [{ kind: 'SONG', title: 'Canción de ejemplo', author: 'Autora Uno', key: 'G', bpm: 72 }, { kind: 'SONG', title: 'Himno ficticio', author: '', key: 'D' }],
    preaching: { topic: 'La fe', passages: [], notes: '- Punto **uno** <b>x</b>' },
  }] }))
  open()
  const setlist = await screen.findByRole('list', { name: 'Cantos' })
  expect(setlist.textContent).toContain('G')
  // El BPM va junto al tono, solo en la canción que lo tiene.
  const [first, second] = within(setlist).getAllByRole('listitem')
  // Título, autor y BPM; el tono, a la derecha.
  expect(first.textContent).toBe('1Canción de ejemploAutora Uno72 BPMG')
  expect(second.textContent).toBe('2Himno ficticioD')
  expect(screen.getByText('Puntos a considerar')).toBeTruthy()
  expect(screen.getByText('uno').tagName).toBe('STRONG')
  // Notes are drawn as text: the tag in them is not markup.
  expect(screen.getByText(/<b>x<\/b>/)).toBeTruthy()
  cleanup()
  serve(200, view())
  open()
  await screen.findByRole('heading', { name: /viernes,? 4 de diciembre/ })
  expect(screen.queryByText('Puntos a considerar')).toBeNull()
})

test('a praise link shows no preaching and a preaching link no setlist, because the API sends neither', async () => {
  serve(200, view({ version: 'PRAISE', services: [{ date: '2026-12-04', slot: 'SINGLE', director: 'Ana Ramírez', setlist: [] }] }))
  open()
  await screen.findByRole('heading', { name: /^Alabanza viernes/ })
  expect(screen.queryByRole('region', { name: 'Predicación' })).toBeNull()
  expect(screen.getByText('Los cantos aún no están listos.')).toBeTruthy()
  cleanup()
  serve(200, view({ version: 'PREACHING', services: [{ date: '2026-12-04', slot: 'SINGLE', preaching: null }] }))
  open()
  await screen.findByText('Predicaciones · Betel')
  expect(screen.queryByRole('list', { name: 'Cantos' })).toBeNull()
  expect(screen.getByText('Sin predicación asignada.')).toBeTruthy()
})

test('the morning service of a date is listed before the afternoon one', async () => {
  const service = (slot: 'MORNING' | 'AFTERNOON'): PublicView['services'][number] => ({ date: '2026-12-06', slot, director: 'Ana Ramírez', setlist: [] })
  serve(200, view({ services: [service('AFTERNOON'), service('MORNING')] }))
  open()
  await screen.findByRole('heading', { name: 'Servicio completo' })
  const cards = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.closest('li')?.textContent)
  expect(cards[0]).toContain('Mañana')
  expect(cards[1]).toContain('Tarde')
})

test('«No hay culto» dates are listed in their place with the reason', async () => {
  serve(200, view({ closedDates: [{ date: '2026-12-01', reason: 'Feriado' }, { date: '2026-12-25', reason: null }] }))
  open()
  await screen.findByRole('heading', { name: 'Servicio completo' })
  const rows = screen.getAllByRole('listitem').filter((item) => item.parentElement?.tagName === 'UL' && !item.closest('ol') && !item.closest('section'))
  expect(rows.map((row) => row.textContent)).toEqual([
    expect.stringContaining('No hay culto · Feriado'), expect.stringMatching(/viernes,? 4 de diciembre/), expect.stringContaining('No hay culto'),
  ])
})

test('a link that does not exist, expired or was revoked all look the same', async () => {
  serve(404, { error: 'Not found' })
  open()
  expect(await screen.findByText('Este enlace no está disponible')).toBeTruthy()
  expect(screen.getByText(/Puede haber vencido o haber sido revocado/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull()
})

test('a link revoked while the page is open stops showing what it had', async () => {
  serve(200, view())
  open()
  expect(await screen.findByText('Ana Ramírez')).toBeTruthy()
  serve(404, { error: 'Not found' })
  window.dispatchEvent(new Event('visibilitychange'))
  expect(await screen.findByText('Este enlace no está disponible')).toBeTruthy()
  expect(screen.queryByText('Ana Ramírez')).toBeNull()
})

test('too many requests and a broken connection are said apart, with a retry', async () => {
  serve(429, { error: 'Too many requests' })
  open()
  expect((await screen.findByRole('alert')).textContent).toContain('Demasiadas consultas')
  cleanup()
  serve(503, { error: 'Access unavailable' })
  open()
  expect((await screen.findByRole('alert')).textContent).toContain('No se pudo cargar')
  fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
})

test('the page asks not to be indexed or to leak its address, and takes that back on leaving', async () => {
  serve(200, view())
  const { unmount } = open()
  await screen.findByText('Servicio completo · Betel')
  expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toContain('noindex')
  expect(document.querySelector('meta[name="referrer"]')?.getAttribute('content')).toBe('no-referrer')
  expect(document.title).toBe('Servicio completo · Betel')
  unmount()
  await waitFor(() => expect(document.querySelector('meta[name="robots"]')).toBeNull())
})

test('an empty link says there is nothing yet', async () => {
  serve(200, view({ services: [] }))
  open()
  expect(await screen.findByText('Sin servicios por ahora')).toBeTruthy()
})

test('the congregation view is headed «Alabanza» and shows only the songs and, when sent, the preacher and the topic', async () => {
  serve(200, view({
    version: 'CONGREGATION', blocks: { keys: false, notes: false, people: false },
    services: [
      { date: '2026-12-04', slot: 'SINGLE', setlist: [{ kind: 'SONG', title: 'Canción de ejemplo', author: 'Autora Uno' }], preaching: { preacher: 'Luis Herrera', topic: 'La fe' } },
      { date: '2026-12-11', slot: 'SINGLE', setlist: [], preaching: null },
    ],
  }))
  open()
  expect(await screen.findByRole('heading', { name: 'Alabanza' })).toBeTruthy()
  expect(document.title).toBe('Alabanza · Betel')
  const first = screen.getByRole('heading', { name: /viernes,? 4 de diciembre/ }).closest('li')!
  expect(first.textContent).toContain('Canción de ejemploAutora Uno')
  expect(first.textContent).toContain('Predica: Luis Herrera')
  expect(first.textContent).toContain('La fe')
  expect(first.textContent).not.toMatch(/Dirige|Citas|Puntos a considerar/)
  expect(screen.getByText('Predicador por confirmar.')).toBeTruthy()
})

const withLyrics = () => view({ version: 'CONGREGATION', services: [{
  date: '2026-12-04', slot: 'SINGLE',
  setlist: [
    { kind: 'SONG', title: 'Canción de ejemplo', author: 'Autora Uno', lyrics: [
      { name: 'Verso 1', text: 'Estrofa inventada', repeat: 1 },
      { name: 'Coro', text: 'Línea uno\nLínea dos', repeat: 2 },
      { name: 'Puente', text: '// Ya viene marcada //', repeat: 2 },
      { name: 'Final', text: 'Última línea', repeat: 5 },
    ] },
    { kind: 'SONG', title: 'Himno sin letra', author: '' },
    { kind: 'SONG', title: 'Himno ficticio', author: '', lyrics: [{ name: 'Coro', text: 'Otro coro', repeat: 3 }] },
  ],
}] })

test('like a hymnal, each song with lyrics opens its own page; one without lyrics is only listed', async () => {
  serve(200, withLyrics())
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Canción de ejemplo' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Canción de ejemplo' })).toBeTruthy()
  expect(screen.getByText('Autora Uno')).toBeTruthy()
  expect(screen.getByText('Estrofa inventada')).toBeTruthy()
  expect(screen.queryByRole('list', { name: 'Cantos' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Letra más grande' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Índice' }))
  expect(screen.getByRole('list', { name: 'Cantos' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Himno sin letra' })).toBeNull()
  expect(screen.queryByText('Estrofa inventada')).toBeNull()
})

test('the whole line of a song is the button: its number, its author and the empty space open it too', async () => {
  serve(200, withLyrics())
  open()
  const row = await screen.findByRole('button', { name: 'Canción de ejemplo' })
  // Una capa ::after sobre la fila no sirve: al presionar, el botón se encoge y la capa se reduce al título.
  expect(row.parentElement!.tagName).toBe('LI')
  expect(row.parentElement!.children).toHaveLength(1)
  fireEvent.click(within(row).getByText('Autora Uno'))
  expect(screen.getByRole('heading', { level: 1, name: 'Canción de ejemplo' })).toBeTruthy()
})

test('a link of one service is titled with its date; one of several dates keeps the general title', async () => {
  const one = withLyrics()
  serve(200, one)
  open()
  expect((await screen.findByRole('heading', { level: 1 })).textContent).toMatch(/de \w+/)
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  cleanup()
  serve(200, { ...one, services: [...one.services, { ...one.services[0]!, date: '2026-12-11' }] })
  open()
  expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('Alabanza')
  expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(2)
})

test('repeats are drawn with slashes, without doubling the ones already written in the lyrics', async () => {
  serve(200, withLyrics())
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Canción de ejemplo' }))
  const part = (text: RegExp) => screen.getByText(text).closest('p')!.textContent
  expect(part(/Estrofa inventada/)).toBe('Estrofa inventada')
  expect(part(/Línea uno/)).toBe('// Línea uno\nLínea dos // Se canta 2 veces')
  expect(part(/Ya viene marcada/)).toBe('// Ya viene marcada //')
  expect(part(/Última línea/)).toBe('// Última línea // ×5 Se canta 5 veces')
})

test('the next and previous buttons turn the page between the songs that have lyrics', async () => {
  serve(200, withLyrics())
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Canción de ejemplo' }))
  fireEvent.click(screen.getByRole('button', { name: 'Siguiente: Himno ficticio' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Himno ficticio' })).toBeTruthy()
  expect(screen.getByText(/Otro coro/).closest('p')!.textContent).toBe('/// Otro coro /// Se canta 3 veces')
  expect(screen.queryByRole('button', { name: /^Siguiente/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Anterior: Canción de ejemplo' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Canción de ejemplo' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Índice' }))
  expect(screen.getByRole('list', { name: 'Cantos' })).toBeTruthy()
})

test('the congregation page buttons say only «Siguiente» and «Anterior»; a ministry link names the song', async () => {
  for (const [version, extra] of [['CONGREGATION', false], ['FULL', true]] as const) {
    serve(200, { ...withLyrics(), version })
    open()
    fireEvent.click(await screen.findByRole('button', { name: /Canción de ejemplo/ }))
    const next = screen.getByRole('button', { name: /^Siguiente/ })
    expect(next.textContent, version).toBe(extra ? 'Himno ficticio' : 'Siguiente')
    fireEvent.click(next)
    expect(screen.getByRole('button', { name: /^Anterior/ }).textContent, version).toBe(extra ? 'Canción de ejemplo' : 'Anterior')
    cleanup()
    window.history.replaceState(null, '', '/')
  }
})

test('a person without account saves the link and reads it again when it cannot be reached', async () => {
  serve(200, view())
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Guardar para leer sin conexión' }))
  expect(await screen.findByRole('button', { name: /Guardado en este dispositivo/ })).toBeTruthy()
  cleanup()

  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
  open()
  expect(await screen.findByText('Copia guardada en este dispositivo')).toBeTruthy()
  expect(screen.getByText('Canción de ejemplo')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Guardar para leer sin conexión' })).toBeNull()
  localStorage.clear()
})

test('without a saved copy an unreachable link still looks unavailable', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
  open()
  expect(await screen.findByText('Este enlace no está disponible')).toBeTruthy()
})

test('a moment and the songs that belong to it read as one block, «Ofrenda · 2 cantos», in every version', async () => {
  for (const version of ['FULL', 'CONGREGATION'] as const) {
    serve(200, view({ version, blocks: { keys: true, notes: false, people: true }, services: [{
      date: '2026-12-04', slot: 'SINGLE', setlist: [
        { kind: 'SONG', title: 'Canción de ejemplo', author: 'Autora Uno', key: 'G' }, { kind: 'MOMENT', name: 'Ofrenda' },
        { kind: 'SONG', title: 'Himno ficticio', author: 'Autor Dos', key: 'D', inMoment: true }, { kind: 'SONG', title: 'Tema inventado', author: '', inMoment: true },
        { kind: 'SONG', title: 'Otro canto', author: '' },
      ],
    }] }))
    open()
    const card = (await screen.findByRole('heading', { name: /viernes,? 4 de diciembre/ })).closest('li')!
    const block = within(card).getByRole('list', { name: 'Cantos de Ofrenda' })
    expect(within(card).getByText('Ofrenda · 2 cantos')).toBeTruthy()
    expect(within(block).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['2Himno ficticioAutor DosD', '3Tema inventado'])
    const setlist = within(card).getByRole('list', { name: 'Cantos' })
    expect([...setlist.children].map((item) => item.firstElementChild?.textContent)).toEqual(['1Canción de ejemploAutora UnoG', 'Ofrenda · 2 cantos', '4Otro canto'])
    cleanup()
  }
})
