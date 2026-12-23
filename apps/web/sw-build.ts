import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

/** Escribe en el service worker los archivos de esta versión y un identificador que cambia cuando cambia cualquiera de ellos. */
export function stampServiceWorker(source: string, files: readonly string[], html: string) {
  const build = createHash('sha256').update(JSON.stringify([...files, html])).digest('hex').slice(0, 12)
  const stamped = source.replace("const BUILD = 'dev'", `const BUILD = '${build}'`).replace('const FILES = []', `const FILES = ${JSON.stringify(files.map((file) => `/${file}`))}`)
  if (!stamped.includes(build) || stamped.includes('const FILES = []')) throw new Error('public/sw.js perdió las marcas BUILD o FILES')
  return stamped
}

export const serviceWorkerBuild = (): Plugin => ({
  name: 'service-worker-build', apply: 'build',
  writeBundle({ dir }, bundle) {
    const path = join(dir!, 'sw.js')
    const files = Object.keys(bundle).filter((file) => file.startsWith('assets/')).sort()
    writeFileSync(path, stampServiceWorker(readFileSync(path, 'utf8'), files, readFileSync(join(dir!, 'index.html'), 'utf8')))
  },
})
