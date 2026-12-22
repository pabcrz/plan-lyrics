import { expect, test } from 'vitest'
import { playingKeys } from './shown-lyrics'

test('sounds in the service key when it has one, and in the base key otherwise', () => {
  expect(playingKeys('G', 'A')).toEqual({ sounds: 'A', plays: 'A', capo: 0 })
  expect(playingKeys('G', null)).toEqual({ sounds: 'G', plays: 'G', capo: 0 })
  expect(playingKeys('G', undefined)).toEqual({ sounds: 'G', plays: 'G', capo: 0 })
})

test('your key is only how you play it: it never changes how it sounds, and the capo takes it there', () => {
  // Base G, sin tono de servicio, tocas en E: suena en G, capo 3.
  expect(playingKeys('G', null, 'E')).toEqual({ sounds: 'G', plays: 'E', capo: 3 })
  // Base G, servicio A, tocas en E: suena en A (manda el servicio), capo 5.
  expect(playingKeys('G', 'A', 'E')).toEqual({ sounds: 'A', plays: 'E', capo: 5 })
  expect(playingKeys('G', 'A', 'A')).toEqual({ sounds: 'A', plays: 'A', capo: 0 })
})

test('a key of another mode is ignored, and without a base key nothing is computed', () => {
  expect(playingKeys('G', 'Am')).toEqual({ sounds: 'G', plays: 'G', capo: 0 })
  expect(playingKeys('G', null, 'Em')).toEqual({ sounds: 'G', plays: 'G', capo: 0 })
  expect(playingKeys(null, 'A', 'E')).toEqual({ sounds: null, plays: null, capo: 0 })
})
