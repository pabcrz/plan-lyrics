import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useNavigate } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { ScrollToTop } from './ScrollToTop'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function Driver() {
  const go = useNavigate()
  return (
    <>
      <button type="button" onClick={() => void go('/canciones/c1/letra/editar')}>Abrir</button>
      <button type="button" onClick={() => void go(-1)}>Atrás</button>
      <button type="button" onClick={() => void go('/canciones/c1/letra', { replace: true })}>Reemplazar</button>
    </>
  )
}

test('opening a screen starts at the top; going back keeps where the person was', () => {
  const scrollTo = vi.fn()
  vi.stubGlobal('scrollTo', scrollTo)
  render(<MemoryRouter initialEntries={['/canciones/c1/editar']}><ScrollToTop /><Driver /></MemoryRouter>)
  scrollTo.mockClear()
  fireEvent.click(screen.getByRole('button', { name: 'Abrir' }))
  expect(scrollTo).toHaveBeenCalledWith(0, 0)
  scrollTo.mockClear()
  fireEvent.click(screen.getByRole('button', { name: 'Atrás' }))
  expect(scrollTo).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Reemplazar' }))
  expect(scrollTo).toHaveBeenCalledWith(0, 0)
})
