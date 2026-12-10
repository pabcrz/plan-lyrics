import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import { App } from './App'

afterEach(cleanup)

test('the home page presents the product and lets you change the appearance', () => {
  render(<App />)

  expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('¿Qué cantamos este domingo?')
  expect(screen.queryByText(/pendiente de configurar/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Apariencia' }))
  fireEvent.click(screen.getByRole('button', { name: 'Granate' }))
  expect(document.documentElement.dataset.accent).toBe('granate')
})
