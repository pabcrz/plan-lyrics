import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ProductRoutes } from '../calendar/ProductRoutes'
import { church, mount, stubApi } from '../calendar/test-utils'
import { guideSeen } from './guide-seen'

vi.mock('@clerk/react', () => ({ useAuth: () => ({ getToken: async () => 'token-ficticio' }), UserButton: () => <button>Cuenta</button> }))

beforeEach(() => { localStorage.clear(); guideSeen.refresh() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const member = { ...church, canEdit: false, canConfigure: false }

test('invites a newcomer to the guide from home, opens the basics and does not invite again', async () => {
  stubApi({ church: member })
  mount(<ProductRoutes />)
  fireEvent.click(await screen.findByRole('link', { name: 'Ver la guía' }))
  fireEvent.click(await screen.findByRole('link', { name: /Lo básico/ }))
  expect(await screen.findByRole('heading', { name: 'Usar el modo en vivo' })).toBeTruthy()
  fireEvent.click(screen.getByRole('link', { name: 'Ir a Inicio' }))
  await screen.findByRole('heading', { level: 1, name: 'Inicio' })
  expect(screen.queryByRole('link', { name: 'Ver la guía' })).toBeNull()
})

test('the invitation can be closed and stays closed on this device', async () => {
  stubApi({ church: member })
  mount(<ProductRoutes />)
  fireEvent.click(await screen.findByRole('button', { name: 'Cerrar la invitación a la guía' }))
  expect(screen.queryByRole('link', { name: 'Ver la guía' })).toBeNull()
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
  ['Administrador', { canEdit: true, canConfigure: true }, true, true],
  ['Editor de servicios', { canEdit: true, canConfigure: false }, true, false],
  ['Integrante', { canEdit: false, canConfigure: false }, false, false],
])('tells an %s their role and only what it allows', async (label, access, edits, configures) => {
  stubApi({ church: { ...church, ...access } })
  mount(<ProductRoutes />, '/guia')
  const card = within(await screen.findByRole('region', { name: `Tu rol: ${label}` }))
  expect(card.getByText(/Ver los servicios/)).toBeTruthy()
  expect(card.queryByText(/Crear y editar servicios/) !== null).toBe(edits)
  expect(card.queryByText(/Administrar las personas/) !== null).toBe(configures)
})

const editor = { ...church, canEdit: true, canConfigure: false }
const EDITING = ['Crear y editar un servicio', 'Setlist y canciones', 'Compartir']
const ADMIN = ['Personas', 'Administración']

test.each([
  ['an administrator', church, ['Lo básico', ...EDITING, ...ADMIN]],
  ['a service editor', editor, ['Lo básico', ...EDITING]],
  ['a member', member, ['Lo básico']],
])('lists for %s only the parts their role can use', async (_who, current, titles) => {
  stubApi({ church: current })
  mount(<ProductRoutes />, '/guia')
  const list = await screen.findByRole('list', { name: 'Partes de la guía' })
  expect(within(list).getAllByRole('link').map((link) => link.querySelector('b')!.textContent)).toEqual(titles)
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
