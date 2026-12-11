import { afterEach, expect, test } from 'vitest'
import { markDevelopment } from './dev-mark'

const head = '<link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/icons/icon.svg"><link rel="apple-touch-icon" href="/icons/apple-touch-icon.png"><meta name="apple-mobile-web-app-title" content="Plan &amp; Lyrics">'
const attribute = (selector: string, name: string) => document.querySelector(selector)!.getAttribute(name)
const setup = () => { document.head.innerHTML = head; document.title = 'Plan & Lyrics' }
afterEach(() => { document.head.innerHTML = ''; document.body.innerHTML = '' })

test.each(['www.plan-lyrics.online', 'plan-lyrics.online'])('production (%s) is left as it is', (host) => {
  setup()
  markDevelopment(host)
  expect(document.title).toBe('Plan & Lyrics')
  expect(attribute('link[rel="icon"]', 'href')).toBe('/icons/icon.svg')
  expect(document.body.textContent).toBe('')
})

test.each(['dev.plan-lyrics.online', 'localhost'])('anywhere else (%s) says it is development: badge, tab, icon and installed name', (host) => {
  setup()
  markDevelopment(host)
  expect(document.body.textContent).toBe('Desarrollo')
  expect(document.title).toBe('DEV · Plan & Lyrics')
  expect(attribute('link[rel="icon"]', 'href')).toBe('/icons/dev-icon.svg')
  expect(attribute('link[rel="apple-touch-icon"]', 'href')).toBe('/icons/dev-apple-touch-icon.png')
  expect(attribute('link[rel="manifest"]', 'href')).toBe('/dev.webmanifest')
  expect(attribute('meta[name="apple-mobile-web-app-title"]', 'content')).toBe('P&L Dev')
})
