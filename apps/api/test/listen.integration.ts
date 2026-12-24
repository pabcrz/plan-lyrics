import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest'
import { createApp } from '../src/app.js'
import { connectDatabase } from '../src/database.ts'
import { seedFixtures } from './fixtures.ts'
import { sessionFixture } from './session-fixture.mjs'

const url = process.env.TEST_DATABASE_URL
if (!url || !/^postgresql:\/\/planlyrics_fixture@127\.0\.0\.1:\d+\/plan_lyrics_access_fixture$/.test(url)) throw new Error('Use pnpm test:db')
const db = connectDatabase(url)
const fixture = sessionFixture()
const api = createApp(fixture.config, db)
beforeAll(() => seedFixtures(db))
afterEach(() => { vi.unstubAllGlobals() })
afterAll(() => db.$disconnect())

const get = (subject: string | undefined, ids: string) =>
  api.request(`/api/youtube-list?ids=${ids}`, { headers: subject ? { Authorization: `Bearer ${fixture.token(`fixture-${subject}`)}` } : {} })

test('any member gets the list of YouTube; without a session or a valid id nothing is asked', async () => {
  const youtube = vi.fn(async () => new Response(null, { status: 303, headers: { Location: 'https://www.youtube.com/watch?v=aaaaaaaaaaa&list=TLGGficticio1' } }))
  vi.stubGlobal('fetch', youtube)
  expect((await get(undefined, 'aaaaaaaaaaa')).status).toBe(401)
  expect((await get('member', 'nope')).status).toBe(400)
  expect(youtube).not.toHaveBeenCalled()
  const response = await get('member', 'aaaaaaaaaaa')
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ list: 'TLGGficticio1' })
  vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 200 })))
  expect((await get('member', 'aaaaaaaaaaa')).status).toBe(502)
})
