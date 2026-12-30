import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { service as calendarService, mount, pickDate } from '../calendar/test-utils'
import { DocumentPage } from './DocumentPage'
import { stubShare } from './share-test-utils'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-13T18:00:00Z') }) })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

const open = (kind: string) => mount(<Routes><Route path="/compartir/documento/:kind" element={<DocumentPage />} /><Route path="/compartir" element={<p>Compartir</p>} /></Routes>, `/compartir/documento/${kind}`)
const services = [
  calendarService({ id: 's1', title: 'Viernes 20', date: '2026-11-20', director: { id: 'p1', name: 'Ana Torres' } }),
  calendarService({ id: 's2', title: 'Viernes 27', date: '2026-11-27', director: { id: 'p2', name: 'Luis Ramírez' } }),
  calendarService({ id: 's3', date: '2026-11-29', status: 'CANCELLED' }),
]
const setlist = (entries: unknown[]) => ({ service: { id: 's1', title: 'Servicio', date: '2026-11-20', slot: 'SINGLE', time: '19:30', status: 'PUBLISHED' }, version: 1, canEdit: true, canCreateSongs: false, entries })
const song = (id: string, title: string, author: string) => ({ id, kind: 'SONG', song: { id, title, author }, moment: null, key: 'G', link: null })

/** Un canvas ficticio que registra lo dibujado: jsdom no trae canvas. */
function fakeCanvas() {
  const drawn: string[] = []
  const context = { font: '', fillStyle: '', textBaseline: '', measureText: (text: string) => ({ width: text.length * 10 }), fillRect: vi.fn(), fillText: (text: string) => { drawn.push(text) } }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (callback) { callback(new Blob(['png'], { type: 'image/png' })) })
  const create = vi.fn(() => 'blob:ficticio')
  Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() })
  const downloads: string[] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { downloads.push(this.download) })
  return { drawn, downloads, create }
}

test('the setlist image previews the date and the numbered songs with their author, and downloads a PNG', async () => {
  const canvas = fakeCanvas()
  stubShare({ services, extra: (url) => (url === '/api/services/s1/setlist' ? { body: setlist([song('a', 'Canción de ejemplo', 'Autora Uno'), { id: 'm', kind: 'MOMENT', song: null, moment: 'Ofrenda', key: null, link: null }, song('b', 'Himno ficticio', 'Autor Dos')]) } : undefined) })
  open('imagen')
  const paper = await screen.findByRole('region', { name: 'Vista previa del documento' })
  await waitFor(() => expect(paper.textContent).toContain('Canción de ejemplo (Autora Uno)'))
  expect(paper.textContent).toContain('Alabanza · vie 20 nov')
  expect(paper.textContent).toContain('Himno ficticio (Autor Dos)')
  expect(paper.textContent).not.toContain('Ofrenda')
  // The nearest upcoming service is chosen; a cancelled one is never offered.
  const select = screen.getByLabelText('Servicio') as HTMLSelectElement
  expect([...select.options].map((option) => option.value)).toEqual(['s1', 's2'])
  fireEvent.click(screen.getByRole('button', { name: 'Descargar imagen' }))
  await waitFor(() => expect(canvas.downloads).toEqual(['alabanza-2026-11-20.png']))
  expect(canvas.drawn).toEqual(['Alabanza · vie 20 nov', 'Betel · Dirige: Ana Torres', '1', 'Canción de ejemplo (Autora Uno)', '2', 'Himno ficticio (Autor Dos)'])
})

test('in the setlist image a moment with songs heads them, «Ofrenda · 2 cantos», and the numbers run straight through', async () => {
  const offering = { id: 'm', kind: 'MOMENT', song: null, moment: 'Ofrenda', key: null, link: null, momentId: null }
  const empty = { id: 'n', kind: 'MOMENT', song: null, moment: 'Anuncios', key: null, link: null, momentId: null }
  stubShare({ services, extra: (url) => (url === '/api/services/s1/setlist' ? { body: setlist([
    song('a', 'Canción de ejemplo', 'Autora Uno'), offering, { ...song('b', 'Himno ficticio', 'Autor Dos'), momentId: 'm' }, { ...song('c', 'Tema inventado', ''), momentId: 'm' }, empty, song('d', 'Otro canto', ''),
  ]) } : undefined) })
  open('imagen')
  const paper = await screen.findByRole('region', { name: 'Vista previa del documento' })
  await waitFor(() => expect(paper.textContent).toContain('Ofrenda · 2 cantos'))
  expect([...paper.querySelectorAll('dt, dd')].map((cell) => cell.textContent)).toEqual([
    '1', 'Canción de ejemplo (Autora Uno)', '', 'Ofrenda · 2 cantos', '2', 'Himno ficticio (Autor Dos)', '3', 'Tema inventado', '4', 'Otro canto',
  ])
})

test('a service without songs says so and cannot be turned into an image', async () => {
  stubShare({ services, extra: (url) => (url === '/api/services/s1/setlist' ? { body: setlist([{ id: 'm', kind: 'MOMENT', song: null, moment: 'Ofrenda', key: null, link: null }]) } : undefined) })
  open('imagen')
  expect(await screen.findByText('Este servicio aún no tiene canciones')).toBeTruthy()
  expect((screen.getByRole('button', { name: 'Descargar imagen' }) as HTMLButtonElement).disabled).toBe(true)
})

test('sharing the image needs a browser that can share files, and says so when it cannot', async () => {
  fakeCanvas()
  stubShare({ services, extra: (url) => (url === '/api/services/s1/setlist' ? { body: setlist([song('a', 'Canción de ejemplo', 'Autora Uno')]) } : undefined) })
  open('imagen')
  await screen.findByText(/Canción de ejemplo \(Autora Uno\)/)
  fireEvent.click(screen.getByRole('button', { name: 'Compartir' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Este navegador no puede compartir la imagen')
  cleanup()
  const share = vi.fn(async () => undefined)
  Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true })
  Object.defineProperty(navigator, 'share', { value: share, configurable: true })
  stubShare({ services, extra: (url) => (url === '/api/services/s1/setlist' ? { body: setlist([song('a', 'Canción de ejemplo', 'Autora Uno')]) } : undefined) })
  open('imagen')
  await screen.findByText(/Canción de ejemplo \(Autora Uno\)/)
  fireEvent.click(screen.getByRole('button', { name: 'Compartir' }))
  await waitFor(() => expect(share).toHaveBeenCalledWith(expect.objectContaining({ files: [expect.any(File)] })))
  Reflect.deleteProperty(navigator, 'canShare')
  Reflect.deleteProperty(navigator, 'share')
})

test('the setlist PDF prints the lyrics in the service order, with words only or with chords', async () => {
  const print = vi.fn()
  vi.stubGlobal('print', print)
  const lyrics = {
    version: 1, published: true, key: 'G', canEdit: true,
    sections: [
      { ref: 'v', type: 'verse', typeName: 'Estrofa', label: null, text: 'Primera línea\nSegunda línea', repeat: 1, chordPro: '[G]Primera línea\n[D]Segunda línea' },
      { ref: 'c', type: 'chorus', typeName: 'Coro', label: null, text: 'Coro de ejemplo', repeat: 1, chordPro: '[C]Coro de ejemplo' },
    ],
  }
  stubShare({ services, extra: (url) => (url === '/api/services/s1/setlist'
    ? { body: setlist([{ ...song('a', 'Canción de ejemplo', 'Autora Uno'), order: [{ ref: 'c', times: 2 }, { ref: 'v', times: 1 }] }, { id: 'm', kind: 'MOMENT', song: null, moment: 'Ofrenda', key: null, link: null }]) }
    : url === '/api/songs/a/lyrics' ? { body: lyrics } : undefined) })
  open('letras')
  const paper = await screen.findByRole('region', { name: 'Vista previa del documento' })
  await waitFor(() => expect(paper.textContent).toContain('Coro de ejemplo'))
  expect(paper.textContent).toContain('Alabanza · vie 20 nov')
  expect(paper.textContent).toContain('Dirige: Ana Torres')
  expect(paper.textContent).toContain('Ofrenda')
  // The service's own order: the chorus twice first, then the verse; no chords in «Solo letra».
  const article = within(paper).getByRole('article', { name: 'Canción de ejemplo' })
  expect(article.textContent).toMatch(/Coro×2Coro de ejemplo.*Estrofa/)
  expect(article.textContent).not.toMatch(/\bD\b/)
  fireEvent.click(screen.getByRole('button', { name: 'Con acordes' }))
  await waitFor(() => expect(within(article).getByText('D')).toBeTruthy())
  const button = screen.getByRole('button', { name: 'Descargar PDF' }) as HTMLButtonElement
  await waitFor(() => expect(button.disabled).toBe(false))
  print.mockImplementation(() => { expect(document.title).toBe('Alabanza · vie 20 nov (acordes)') })
  fireEvent.click(button)
  expect(print).toHaveBeenCalledTimes(1)
})

test.each(['imagen', 'letras'])('a special service gives its name to the title («%s»), as the links do', async (kind) => {
  stubShare({ services: [{ ...services[0]!, title: 'Navidad' }], extra: (url) => (url === '/api/services/s1/setlist' ? { body: setlist([song('a', 'Canción de ejemplo', 'Autora Uno')]) } : undefined) })
  open(kind)
  expect(await screen.findByRole('heading', { name: 'Alabanza Navidad · vie 20 nov' })).toBeTruthy()
})

test('on a double Sunday the image and its file say which service they are', async () => {
  const canvas = fakeCanvas()
  stubShare({ services: [{ ...services[0]!, title: 'Domingo 22 tarde', date: '2026-11-22', slot: 'AFTERNOON' }], extra: (url) => (url === '/api/services/s1/setlist' ? { body: setlist([song('a', 'Canción de ejemplo', 'Autora Uno')]) } : undefined) })
  open('imagen')
  expect(await screen.findByRole('heading', { name: 'Alabanza · dom 22 nov · tarde' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Descargar imagen' }))
  await waitFor(() => expect(canvas.downloads).toEqual(['alabanza-2026-11-22-tarde.png']))
})

test('the monthly rota shows «Rol alabanza», the month, a line per date, «No hay culto» and the message', async () => {
  const canvas = fakeCanvas()
  stubShare({ services, closed: [{ date: '2026-11-25', reason: 'Feriado' }] })
  open('rol')
  const paper = await screen.findByRole('region', { name: 'Vista previa del documento' })
  await waitFor(() => expect(paper.textContent).toContain('No hay culto · Feriado'))
  expect(paper.textContent).toContain('Ana Torres')
  expect(paper.textContent).toContain('Rol alabanza')
  expect(paper.textContent).toContain('Noviembre 2026')
  expect([...paper.querySelectorAll('dt')].map((node) => node.textContent)).toEqual(['vie 20 nov', 'mié 25 nov', 'vie 27 nov'])
  expect(paper.textContent).toContain('No hay culto · Feriado')
  fireEvent.change(screen.getByLabelText('Mensaje o versículo al pie (opcional)'), { target: { value: 'El Señor es mi luz' } })
  expect(paper.textContent).toContain('El Señor es mi luz')
  fireEvent.click(screen.getByRole('button', { name: 'Descargar imagen' }))
  await waitFor(() => expect(canvas.downloads).toEqual(['rol-alabanza-2026-11.png']))
  expect(canvas.drawn.at(-1)).toBe('El Señor es mi luz')
})

test('the rota image can be copied as plain text, and a clipboard failure is shown', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.assign(navigator, { clipboard: { writeText } })
  stubShare({ services, closed: [{ date: '2026-11-25', reason: 'Feriado' }] })
  open('rol')
  await screen.findByRole('region', { name: 'Vista previa del documento' })
  await waitFor(() => expect((screen.getByRole('button', { name: 'Copiar texto' }) as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(screen.getByRole('button', { name: 'Copiar texto' }))
  await screen.findByRole('button', { name: 'Texto copiado' })
  expect(writeText.mock.calls[0][0]).toContain('Rol alabanza\nNoviembre 2026\n\nvie 20 nov - Ana Torres')
  expect(writeText.mock.calls[0][0]).toContain('mié 25 nov - No hay culto · Feriado')
  writeText.mockRejectedValue(new Error('denied'))
  fireEvent.change(screen.getByLabelText('Mensaje o versículo al pie (opcional)'), { target: { value: 'Salmo 84:2' } })
  fireEvent.click(screen.getByRole('button', { name: 'Copiar texto' }))
  await screen.findByText(/No se pudo copiar/)
})

test('the PDF of the rota opens the browser print with the document as its title, and the image does not', async () => {
  const print = vi.fn()
  vi.stubGlobal('print', print)
  stubShare({ services })
  open('rol')
  await screen.findByText('Ana Torres')
  expect(screen.queryByRole('button', { name: 'Descargar PDF' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'PDF' }))
  expect(screen.getByText(/elige «Guardar como PDF»/)).toBeTruthy()
  const previous = document.title
  print.mockImplementation(() => { expect(document.title).toBe('Rol alabanza Noviembre 2026') })
  fireEvent.click(screen.getByRole('button', { name: 'Descargar PDF' }))
  expect(print).toHaveBeenCalledTimes(1)
  window.dispatchEvent(new Event('afterprint'))
  expect(document.title).toBe(previous)
})

test('only the paper prints: everything else carries the no-print class', async () => {
  stubShare({ services })
  open('rol')
  const paper = await screen.findByRole('region', { name: 'Vista previa del documento' })
  expect(paper.className).toContain('print-area')
  expect(paper.className).toContain('bg-[#ffffff]')
  const root = paper.closest('main')!.parentElement!
  const unprinted = [...root.children].filter((child) => child !== paper.closest('main'))
  expect(unprinted.length).toBeGreaterThan(0)
  for (const child of unprinted) expect(child.className).toContain('no-print')
  expect(paper.closest('main')!.querySelector(':scope > .no-print')).toBeTruthy()
})

test('a range without dates warns and offers nothing to download', async () => {
  stubShare({ services })
  open('rol')
  await screen.findByText('Ana Torres')
  await screen.findByRole('button', { name: /^Desde:/ })
  pickDate('Desde', '2027-03-01')
  await screen.findByRole('button', { name: /^Hasta:/ })
  pickDate('Hasta', '2027-03-31')
  expect(await screen.findByText('No hay fechas en este rango')).toBeTruthy()
  expect((screen.getByRole('button', { name: 'Descargar imagen' }) as HTMLButtonElement).disabled).toBe(true)
})

const preachingData = {
  church: 'Betel', from: '2026-11-01', to: '2026-11-30',
  services: [
    { date: '2026-11-20', slot: 'SINGLE', preacher: 'Ricardo Soto', topic: 'La fidelidad en la espera', passages: ['Salmos 27:1-6', 'Hebreos 10:23'], notes: '- Esperar no es **pasividad**' },
    { date: '2026-11-27', slot: 'SINGLE', preacher: null, topic: 'Por definir', passages: [], notes: '' },
  ],
  closedDates: [{ date: '2026-11-25', reason: 'Feriado' }],
}

test('the preaching PDF lists the morning service before the afternoon one', async () => {
  const day = { preacher: null, topic: 'Por definir', passages: [], notes: '' }
  stubShare({ church: { usesPreaching: true }, extra: (url) => (url.startsWith('/api/preaching-document')
    ? { body: { ...preachingData, services: [{ ...day, date: '2026-11-22', slot: 'AFTERNOON' }, { ...day, date: '2026-11-22', slot: 'MORNING' }], closedDates: [] } } : undefined) })
  open('predicaciones')
  const paper = await screen.findByRole('region', { name: 'Vista previa del documento' })
  await waitFor(() => expect(within(paper).getAllByRole('row').length).toBe(3))
  expect(within(paper).getAllByRole('row').slice(1).map((row) => row.firstElementChild?.textContent)).toEqual(['dom 22 nov · mañana', 'dom 22 nov · tarde'])
})

test('the preaching PDF lists date, preacher, topic, passages and the points, with «No hay culto», and prints', async () => {
  const print = vi.fn()
  vi.stubGlobal('print', print)
  const { calls } = stubShare({ church: { usesPreaching: true }, extra: (url) => (url.startsWith('/api/preaching-document') ? { body: preachingData } : undefined) })
  open('predicaciones')
  const paper = await screen.findByRole('region', { name: 'Vista previa del documento' })
  await waitFor(() => expect(paper.textContent).toContain('Ricardo Soto'))
  const rows = within(paper).getAllByRole('row').slice(1).map((row) => row.textContent)
  expect(rows).toEqual([
    expect.stringContaining('vie 20 novRicardo SotoLa fidelidad en la esperaSalmos 27:1-6 · Hebreos 10:23'),
    expect.stringContaining('mié 25 novNo hay culto · Feriado'),
    expect.stringContaining('vie 27 nov—Por definir'),
  ])
  expect(within(paper).getByText('pasividad').tagName).toBe('STRONG')
  expect(paper.textContent).toContain('Predicaciones')
  expect(calls).toBeDefined()
  fireEvent.click(screen.getByRole('button', { name: 'Descargar PDF' }))
  expect(print).toHaveBeenCalledTimes(1)
})

test('the preaching PDF is not offered when the church does not use preaching, and no data is requested', async () => {
  const requested = vi.fn()
  stubShare({ extra: (url) => { if (url.startsWith('/api/preaching-document')) requested(url); return undefined } })
  open('predicaciones')
  expect(await screen.findByText('Tu iglesia no usa la predicación')).toBeTruthy()
  expect((screen.getByRole('button', { name: 'Descargar PDF' }) as HTMLButtonElement).disabled).toBe(true)
  expect(requested).not.toHaveBeenCalled()
})

test('the preaching PDF asks the API for the chosen range', async () => {
  const requested = vi.fn()
  stubShare({ church: { usesPreaching: true }, extra: (url) => { if (url.startsWith('/api/preaching-document')) { requested(url); return { body: { ...preachingData, services: [], closedDates: [] } } } return undefined } })
  open('predicaciones')
  await waitFor(() => expect(requested).toHaveBeenCalledWith('/api/preaching-document?from=2026-11-01&to=2026-11-30'))
  expect(await screen.findByText('No hay predicaciones en estas fechas')).toBeTruthy()
  expect((screen.getByRole('button', { name: 'Descargar PDF' }) as HTMLButtonElement).disabled).toBe(true)
})

test('whoever cannot edit, and an unknown document, get a notice instead', async () => {
  stubShare({ church: { canEdit: false, canConfigure: false } })
  open('rol')
  expect(await screen.findByText('Solo para quien edita')).toBeTruthy()
  cleanup()
  stubShare({})
  open('otro')
  expect(await screen.findByText('No existe ese documento')).toBeTruthy()
})

test('opened from a service, the setlist image starts with that service and goes back to it', async () => {
  stubShare({ services })
  mount(<Routes><Route path="/compartir/documento/:kind" element={<DocumentPage />} /><Route path="/servicios/:serviceId" element={<p>Pantalla del servicio</p>} /></Routes>, '/compartir/documento/imagen?servicio=s2')
  await waitFor(() => expect((screen.getByLabelText('Servicio') as HTMLSelectElement).value).toBe('s2'))
  fireEvent.click(screen.getByRole('button', { name: 'Volver al servicio' }))
  expect(await screen.findByText('Pantalla del servicio')).toBeTruthy()
})
