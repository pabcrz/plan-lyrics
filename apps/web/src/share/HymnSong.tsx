import { useEffect, type ReactNode } from 'react'
import { Icon, TextSize } from '../ui'
import { useSwipe } from '../ui/use-swipe'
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
export function HymnSong({ entry, previous, next, onGo, onIndex, pending, plainTurns = false }: {
  entry: HymnEntry; previous?: HymnEntry; next?: HymnEntry; onGo: (id: string) => void; onIndex: () => void
  /** Lo que se muestra mientras la letra no está. */
  pending?: ReactNode
  /** Los botones de pasar dicen «Anterior» y «Siguiente» en vez del nombre del canto. */
  plainTurns?: boolean
}) {
  const { song, number } = entry
  useEffect(() => { document.documentElement.scrollTop = 0 }, [entry.id])
  const swipe = useSwipe(next && (() => onGo(next.id)), previous && (() => onGo(previous.id)))
  let verses = 0
  const turn = 'flex min-h-touch min-w-0 max-w-[calc(50%-0.25rem)] cursor-pointer items-center gap-1.5 rounded-full border-0 font-sans text-base font-bold'
  return (
    <main className="flex min-h-dvh flex-col bg-surface" {...swipe}>
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-surface px-3 py-1.5">
        <button type="button" onClick={onIndex} className="flex min-h-touch cursor-pointer items-center gap-1 border-0 bg-transparent pr-3 pl-1 font-bold text-accent"><Icon name="right" className="-scale-x-100" />Índice</button>
        <TextSize className="w-32" />
      </div>
      <article className="mx-auto grid w-full max-w-[480px] flex-1 content-start gap-6 px-6 py-6 sm:max-w-[720px]">
        <header className="mb-1 text-center">
          <p className="m-0 font-hymn text-[2rem] leading-none font-bold text-accent lining-nums">{number}</p>
          <h1 className="m-0 mt-1 font-hymn text-[1.75rem] leading-tight font-bold text-balance [overflow-wrap:anywhere]">{song.title}</h1>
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
          <div className="mx-auto flex max-w-[456px] justify-between gap-2 sm:max-w-[696px]">
            {previous && (
              <button type="button" aria-label={`Anterior: ${previous.song.title}`} onClick={() => onGo(previous.id)} className={`${turn} bg-surface-2 pr-5 pl-3 text-text`}>
                <Icon name="right" className="flex-none -scale-x-100" /><span className="truncate">{plainTurns ? 'Anterior' : previous.song.title}</span>
              </button>
            )}
            {next && (
              <button type="button" aria-label={`Siguiente: ${next.song.title}`} onClick={() => onGo(next.id)} className={`${turn} ml-auto bg-accent pr-3 pl-5 text-on-accent`}>
                <span className="truncate">{plainTurns ? 'Siguiente' : next.song.title}</span><Icon name="right" className="flex-none" />
              </button>
            )}
          </div>
        </nav>
      )}
    </main>
  )
}
