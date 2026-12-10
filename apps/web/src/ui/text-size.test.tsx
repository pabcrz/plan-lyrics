import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import { initTextSize, TextSize } from './text-size'

const scale = () => document.documentElement.style.getPropertyValue('--lyrics-scale')
const bigger = () => screen.getByRole('button', { name: 'Letra más grande' })
const smaller = () => screen.getByRole('button', { name: 'Letra más chica' })

afterEach(() => { cleanup(); localStorage.clear(); document.documentElement.style.removeProperty('--lyrics-scale') })

test('the lyrics size changes step by step, is remembered and stops at both ends', () => {
  render(<TextSize />)
  fireEvent.click(bigger())
  expect(scale()).toBe('1.15')
  fireEvent.click(bigger())
  fireEvent.click(bigger())
  expect(scale()).toBe('1.5')
  expect(bigger()).toBeDisabled()
  for (let step = 0; step < 4; step++) fireEvent.click(smaller())
  expect(scale()).toBe('0.9')
  expect(smaller()).toBeDisabled()
  cleanup()
  document.documentElement.style.removeProperty('--lyrics-scale')
  initTextSize()
  expect(scale()).toBe('0.9')
})

test('a broken saved value falls back to the normal size', () => {
  localStorage.setItem('plan-lyrics.text-size', 'enorme')
  initTextSize()
  expect(scale()).toBe('1')
})
