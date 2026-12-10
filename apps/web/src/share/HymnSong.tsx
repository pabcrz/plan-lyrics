import { useEffect, useRef, type ReactNode, type TouchEvent } from 'react'
import { TextSize } from '../ui'
import type { PublicSection, PublicSong } from './share-api'

export type HymnEntry = { id: string; number: number; song: PublicSong }

/** Quien ya escribió la repetición en la letra («// … //», «::») no la ve doble. */
const WRITTEN = /^\s*(\/\/|::|\|\|:|‖:)/

/**
 * Una parte del canto. La letra siempre va sangrada y con el mismo peso; a la izquierda, el número del verso o el
 * nombre de la parte («Coro», «Puente»), del mismo tamaño. La repetición se dibuja como en los cancioneros
 * («// … //»); la letra guardada no cambia.
 */
function Part({ section, verse }: { section: PublicSection; verse: string | null }) {
  const times = section.repeat
  const marked = times > 1 && !WRITTEN.test(section.text)
  const slashes = <span aria-hidden="true" className="font-bold whitespace-nowrap text-accent">{'/'.repeat(times > 3 ? 2 : times)}</span>
  const label = 'font-sans text-[0.8em] font-bold text-accent'
  return (
    <div className="grid grid-cols-[1.75rem_minmax(0,1fr)] items-baseline font-hymn text-hymn">
      {verse
        ? <p className={`col-start-1 row-start-1 m-0 ${label}`}><span className="sr-only">Verso </span>{verse}</p>
        : <p className={`col-span-2 m-0 ${label}`}>{section.name}</p>}
      {section.text && (
        <p className="col-start-2 m-0 whitespace-pre-line [overflow-wrap:anywhere]">
          {marked && <>{slashes} </>}
          {section.text}
          {marked && <> {slashes}{times > 3 && <> <span aria-hidden="true" className="text-accent">×{times}</span></>} <span className="sr-only">Se canta {times} veces</span></>}
        </p>
      )}
    </div>
  )
}

/** Un canto como una página del himnario: siempre empieza arriba y se pasa con los botones o deslizando el dedo. */
export function HymnSong({ entry, previous, next, onGo, onIndex, pending }: {
  entry: HymnEntry; previous?: HymnEntry; next?: HymnEntry; onGo: (id: string) => void; onIndex: () => void
  /** Lo que se muestra mientras la letra no está. */
  pending?: ReactNode
}) {
  const { song, number } = entry
  useEffect(() => { document.documentElement.scrollTop = 0 }, [entry.id])
  const from = useRef<{ x: number; y: number } | null>(null)
  const start = (event: TouchEvent) => { from.current = { x: event.touches[0]!.clientX, y: event.touches[0]!.clientY } }
  const end = (event: TouchEvent) => {
    if (!from.current) return
    const x = event.changedTouches[0]!.clientX - from.current.x
    const y = event.changedTouches[0]!.clientY - from.current.y
    from.current = null
    // Solo un gesto claramente horizontal pasa la página: al leer se desliza hacia arriba.
    if (Math.abs(x) < 80 || Math.abs(x) < Math.abs(y) * 2) return
    const to = x < 0 ? next : previous
    if (to) onGo(to.id)
  }
  let verses = 0
  const turn = 'min-h-14 min-w-0 cursor-pointer rounded-lg border-0 px-4 py-2'
  return (
    <main className="flex min-h-dvh flex-col bg-surface" onTouchStart={start} onTouchEnd={end}>
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-surface px-3 py-1.5">
        <button type="button" onClick={onIndex} className="min-h-touch cursor-pointer border-0 bg-transparent px-3 font-bold text-accent">Índice</button>
        <TextSize className="w-32" />
      </div>
      <article className="mx-auto grid w-full max-w-[480px] flex-1 content-start gap-6 px-6 py-6 sm:max-w-[720px]">
        <header className="mb-1 text-center">
          <p className="m-0 font-hymn text-[3.5rem] leading-none font-bold text-accent lining-nums">{number}</p>
          <h1 className="m-0 mt-2 font-hymn text-[1.625rem] leading-tight font-bold text-balance [overflow-wrap:anywhere]">{song.title}</h1>
          <p className="m-0 flex flex-wrap justify-center gap-x-3 text-sm text-text-2">
            {song.author && <span>{song.author}</span>}
            {song.key && <span>Tono {song.key}</span>}
            {song.bpm != null && <span>{song.bpm} BPM</span>}
          </p>
        </header>
        {!song.lyrics && pending}
        {song.lyrics?.map((section, index) => {
          const found = /^(?:verso|estrofa)\s*(\d*)$/i.exec(section.name)
          if (found) verses++
          return <Part key={index} section={section} verse={found ? found[1] || String(verses) : null} />
        })}
      </article>
      {(previous || next) && (
        <nav aria-label="Pasar de canto" className="sticky bottom-0 border-t border-line bg-surface px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))]">
          <div className="mx-auto grid max-w-[456px] sm:max-w-[696px] grid-cols-2 gap-2">
            {previous && (
              <button type="button" aria-label={`Anterior: ${previous.song.title}`} onClick={() => onGo(previous.id)} className={`${turn} bg-surface-2 text-left text-text`}>
                <span className="block text-xs text-text-2">Anterior</span><span className="block truncate font-bold">{previous.song.title}</span>
              </button>
            )}
            {next && (
              <button type="button" aria-label={`Siguiente: ${next.song.title}`} onClick={() => onGo(next.id)} className={`${turn} col-start-2 bg-accent text-right text-on-accent`}>
                <span className="block text-xs">Siguiente</span><span className="block truncate font-bold">{next.song.title}</span>
              </button>
            )}
          </div>
        </nav>
      )}
    </main>
  )
}
