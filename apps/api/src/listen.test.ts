import { afterEach, expect, test, vi } from 'vitest'
import { listenIds, youtubeList } from './listen.js'

afterEach(() => { vi.restoreAllMocks() })

const [a, b] = ['aaaaaaaaaaa', 'bbbbbbb-_B1']
const answer = (location?: string) => vi.fn(async () => new Response(null, { status: 303, headers: location ? { Location: location } : {} }))

test('only well-formed video ids are accepted, up to 50, so nothing else can travel to YouTube', () => {
  expect(listenIds(`${a},${b}`)).toEqual([a, b])
  expect(listenIds(Array(50).fill(a).join(','))).toHaveLength(50)
  for (const value of [undefined, '', 'short', `${a},`, `${a}&list=x`, `${a},../../etc`, Array(51).fill(a).join(',')]) expect(listenIds(value)).toBeNull()
})

test('the list is the one YouTube answers for those videos, in the same order', async () => {
  const fetcher = answer(`https://www.youtube.com/watch?v=${a}&list=TLGGabc-_123456`)
  expect(await youtubeList([a, b], fetcher)).toBe('TLGGabc-_123456')
  expect(fetcher).toHaveBeenCalledWith(`https://www.youtube.com/watch_videos?video_ids=${a},${b}`, expect.objectContaining({ redirect: 'manual' }))
})

test('without a usable list there is none: no redirect, another site, a strange list or no network', async () => {
  for (const location of [undefined, 'https://consent.youtube.com/m?continue=x', `https://evil.example/watch?list=TLGGabc123456`, 'https://www.youtube.com/watch?list=%3Cscript%3E']) {
    expect(await youtubeList([a], answer(location))).toBeNull()
  }
  expect(await youtubeList([a], vi.fn(async () => { throw new Error('offline') }))).toBeNull()
})

test('a refusal of YouTube leaves a trace with the status and the site, never the whole address', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  await youtubeList([a], answer('https://www.google.com/sorry/index?continue=x&q=token'))
  expect(JSON.parse(log.mock.calls[0][0])).toEqual({ event: 'youtube_list_unavailable', status: 303, host: 'www.google.com' })
  await youtubeList([a], vi.fn(async () => { throw new DOMException('late', 'TimeoutError') }))
  expect(JSON.parse(log.mock.calls[1][0])).toEqual({ event: 'youtube_list_unavailable', reason: 'TimeoutError' })
  await youtubeList([a], answer(`https://www.youtube.com/watch?v=${a}&list=TLGGabc123456`))
  expect(log).toHaveBeenCalledTimes(2)
})
