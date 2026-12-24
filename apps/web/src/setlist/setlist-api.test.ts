import { expect, test } from 'vitest'
import { youtubeId } from './setlist-api'

test('the video of a link is read from every form YouTube shares', () => {
  for (const url of ['https://www.youtube.com/watch?v=aaaaaaaaa-_&list=x', 'https://m.youtube.com/watch?app=desktop&v=aaaaaaaaa-_', 'https://music.youtube.com/watch?v=aaaaaaaaa-_', 'https://youtu.be/aaaaaaaaa-_?si=x', 'https://youtube.com/shorts/aaaaaaaaa-_', 'https://www.youtube.com/live/aaaaaaaaa-_?t=1', 'https://www.youtube.com/embed/aaaaaaaaa-_']) {
    expect(youtubeId(url), url).toBe('aaaaaaaaa-_')
  }
  for (const url of ['https://www.youtube.com/playlist?list=aaaaaaaaaaa', 'https://www.youtube.com/@canal', 'https://open.spotify.com/track/aaaaaaaaaaa', 'https://youtu.be/corto', 'no es un enlace']) {
    expect(youtubeId(url), url).toBeNull()
  }
})
