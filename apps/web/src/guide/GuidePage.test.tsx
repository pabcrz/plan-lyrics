import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ProductRoutes } from '../calendar/ProductRoutes'
import { church, mount, stubApi } from '../calendar/test-utils'
import { guideSeen } from './guide-seen'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))

beforeEach(() => { localStorage.clear(); guideSeen.refresh() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const member = { ...church, canEdit: false, canConfigure: false }

test('invites a newcomer to the guide from home, shows the basics right away and does not invite again', async () => {
  stubApi({ church: member })
  mount(<ProductRoutes />)
  fireEvent.click(await screen.findByRole('link', { name: /Ver la guía/ }))
  // A member has a single part, so there is no list to choose from and no button back to Inicio.
  expect(await screen.findByRole('heading', { name: 'Usar el modo en vivo' })).toBeTruthy()
  expect(screen.queryByRole('list', { name: 'Partes de la guía' })).toBeNull()
  expect(screen.queryByRole('link', { name: 'Ir a Inicio' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Volver al inicio' }))
  await screen.findByRole('heading', { level: 1, name: 'Inicio' })
  expect(screen.queryByRole('link', { name: /Ver la guía/ })).toBeNull()
})

test('the invitation can be closed and stays closed on this device', async () => {
  stubApi({ church: member })
  mount(<ProductRoutes />)
  fireEvent.click(await screen.findByRole('button', { name: 'Cerrar la invitación a la guía' }))
  expect(screen.queryByRole('link', { name: /Ver la guía/ })).toBeNull()
  guideSeen.refresh()
  expect(guideSeen.get()).toBe(true)
})

test('a member finds the guide under «Más»', async () => {
  stubApi({ church: member })
  mount(<ProductRoutes />)
  fireEvent.click(within(await screen.findByRole('navigation', { name: 'Principal' })).getByRole('button', { name: 'Más' }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Más' })).getByRole('button', { name: 'Guía' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Guía' })).toBeTruthy()
})

test.each([
  ['Administrador', { canEdit: true, canConfigure: true }, /administras las personas/],
  ['Editor de servicios', { canEdit: true, canConfigure: false }, /armas servicios/],
  ['Integrante', { canEdit: false, canConfigure: false }, /Consultas los servicios/],
])('tells an %s their role in one line', async (label, access, summary) => {
  stubApi({ church: { ...church, ...access } })
  mount(<ProductRoutes />, '/guia')
  const card = within(await screen.findByRole('region', { name: `Tu rol: ${label}` }))
  expect(card.getByText(summary)).toBeTruthy()
  expect(card.queryAllByRole('listitem')).toHaveLength(0)
})

const editor = { ...church, canEdit: true, canConfigure: false }
const EDITING = ['Crear y editar un servicio', 'Setlist y canciones', 'Compartir']
const ADMIN = ['Personas', 'Administración']

test.each([
  ['an administrator', church, ['Lo básico', ...EDITING, ...ADMIN]],
  ['a service editor', editor, ['Lo básico', ...EDITING]],
])('lists for %s only the parts their role can use', async (_who, current, titles) => {
  stubApi({ church: current })
  mount(<ProductRoutes />, '/guia')
  const list = await screen.findByRole('list', { name: 'Partes de la guía' })
  expect(within(list).getAllByRole('link').map((link) => link.querySelector('b')!.textContent)).toEqual(titles)
})

test('the parts of a topic are folded: only the first one is open', async () => {
  stubApi({})
  mount(<ProductRoutes />, '/guia/servicios')
  await screen.findByRole('heading', { level: 1, name: 'Crear y editar un servicio' })
  const parts = [...document.querySelectorAll('details')]
  expect(parts.map((part) => part.querySelector('h2')!.textContent)).toEqual(['Crear un servicio', 'Crear todo un mes', 'Cambiar un servicio'])
  expect(parts.map((part) => part.open)).toEqual([true, false, false])
})

test('a part the role cannot use sends back to the list', async () => {
  stubApi({ church: member })
  mount(<ProductRoutes />, '/guia/personas')
  expect(await screen.findByRole('heading', { level: 1, name: 'Guía' })).toBeTruthy()
})

test.each([
  ['servicios', 'Crear y editar un servicio', 'Crear todo un mes'],
  ['canciones', 'Setlist y canciones', 'Escribir la letra y los acordes'],
  ['compartir', 'Compartir', 'Con la congregación'],
  ['personas', 'Personas', 'Agregar una persona'],
  ['administracion', 'Administración', 'Ajustes de la iglesia'],
])('shows the steps of %s', async (id, title, section) => {
  stubApi({})
  mount(<ProductRoutes />, `/guia/${id}`)
  expect(await screen.findByRole('heading', { level: 1, name: title })).toBeTruthy()
  expect(screen.getByRole('heading', { level: 2, name: section })).toBeTruthy()
})
