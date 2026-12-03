import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { Toaster, showToast } from './Toaster'

afterEach(() => { cleanup(); vi.useRealTimers() })

function Screen() {
  const [open, setOpen] = useState(true)
  return open ? <button type="button" onClick={() => { showToast('Letra guardada'); setOpen(false) }}>Guardar</button> : <p>Otra pantalla</p>
}

test('a notice shown just before leaving a screen stays on the next one and goes away by itself', () => {
  vi.useFakeTimers()
  render(<><Screen /><Toaster /></>)
  act(() => screen.getByRole('button', { name: 'Guardar' }).click())
  expect(screen.getByText('Otra pantalla')).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Letra guardada')
  act(() => { vi.advanceTimersByTime(6000) })
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('a newer notice replaces the one on screen, and without a Toaster nothing breaks', () => {
  render(<Toaster />)
  act(() => { showToast('Primero'); showToast('Cambios guardados') })
  expect(screen.getAllByRole('status')).toHaveLength(1)
  expect(screen.getByRole('status')).toHaveTextContent('Cambios guardados')
  cleanup()
  expect(() => showToast('Sin dónde mostrarse')).not.toThrow()
})
