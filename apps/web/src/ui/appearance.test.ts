import { beforeEach, expect, test } from 'vitest'
import { accents, applyAppearance, readAppearance, saveAppearance, setChurchAccent } from './appearance'

beforeEach(() => { localStorage.clear(); delete document.documentElement.dataset.accent; delete document.documentElement.dataset.mode; delete document.documentElement.dataset.font })

test('defaults to the sage accent following the system, and ignores corrupt storage', () => {
  expect(readAppearance()).toEqual({ accent: 'azul', mode: 'system', byChurch: false, font: 'amigable' })
  localStorage.setItem('plan-lyrics.appearance', '{"accent":"rojo","mode":"x"}')
  expect(readAppearance()).toEqual({ accent: 'azul', mode: 'system', byChurch: false, font: 'amigable' })
  localStorage.setItem('plan-lyrics.appearance', 'no-json')
  expect(readAppearance()).toEqual({ accent: 'azul', mode: 'system', byChurch: false, font: 'amigable' })
})

test('saving applies the choice to <html> and keeps it for the next visit', () => {
  saveAppearance({ accent: 'granate', mode: 'dark', byChurch: false, font: 'amigable' })
  expect(document.documentElement.dataset.accent).toBe('granate')
  expect(document.documentElement.dataset.mode).toBe('dark')
  expect(readAppearance()).toEqual({ accent: 'granate', mode: 'dark', byChurch: false, font: 'amigable' })
  applyAppearance({ accent: 'azul', mode: 'light', byChurch: false, font: 'amigable' })
  expect(document.documentElement.dataset.mode).toBe('light')
})

test('with a fixed color the church color is only remembered, never applied', () => {
  saveAppearance({ accent: 'ocre', mode: 'light', byChurch: false, font: 'amigable' })
  setChurchAccent('salvia')
  expect(document.documentElement.dataset.accent).toBe('ocre')
})

test('by church, the app takes the last church color, and falls back to the fixed one before any is known', () => {
  saveAppearance({ accent: 'ocre', mode: 'light', byChurch: true, font: 'amigable' })
  expect(document.documentElement.dataset.accent).toBe('ocre')
  setChurchAccent('salvia')
  expect(document.documentElement.dataset.accent).toBe('salvia')
  setChurchAccent('granate')
  expect(document.documentElement.dataset.accent).toBe('granate')
  expect(readAppearance().byChurch).toBe(true)
})

test('the chosen typeface is applied to <html> and kept, and an unknown one falls back', () => {
  saveAppearance({ ...readAppearance(), font: 'clasica' })
  expect(document.documentElement.dataset.font).toBe('clasica')
  expect(readAppearance().font).toBe('clasica')
  // «Original» ya no se ofrece: quien la tenía pasa a la predeterminada.
  for (const gone of ['original', 'comic']) {
    localStorage.setItem('plan-lyrics.appearance', JSON.stringify({ font: gone }))
    expect(readAppearance().font).toBe('amigable')
  }
})

test('every color offered is applied and kept', () => {
  for (const { value } of accents) {
    saveAppearance({ ...readAppearance(), accent: value })
    expect(readAppearance().accent).toBe(value)
    expect(document.documentElement.dataset.accent).toBe(value)
  }
  expect(accents.map((accent) => accent.value)).toContain('grafito')
})
