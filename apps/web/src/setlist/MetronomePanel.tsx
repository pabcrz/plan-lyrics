import { useEffect, useRef, useState } from 'react'
import { Button, Icon } from '../ui'
import { cx } from '../ui/cx'
import { clampBpm, createMetronome, readTempo } from './metronome'

/** El tempo con el que arranca el metrónomo mientras ninguna canción pone el suyo. */
export const DEFAULT_BPM = 80

export type MetronomeSong = { id: string; title: string; bpm?: number | null }

/**
 * Un solo metrónomo, temporal: cada vez que cambia la canción se detiene y toma el BPM de la nueva; si la nueva no tiene,
 * se queda en el que había (al principio, 80). Lo que se mueva a mano vive solo mientras el componente exista: nunca se guarda.
 */
export function useMetronome(song?: Pick<MetronomeSong, 'id' | 'bpm'>) {
  const engine = useRef<ReturnType<typeof createMetronome>>(undefined)
  const [bpm, setTempo] = useState(song?.bpm ?? DEFAULT_BPM)
  const [running, setRunning] = useState(false)
  const [beat, setBeat] = useState(0)
  const player = () => (engine.current ??= createMetronome())

  // Otra canción: calla y toma su tempo (el estado se ajusta al renderizar; el motor se detiene en el efecto).
  const [seen, setSeen] = useState(song?.id)
  if (seen !== song?.id) {
    setSeen(song?.id)
    setRunning(false)
    if (song?.bpm != null) setTempo(song.bpm)
  }
  useEffect(() => { player().stop() }, [song?.id])
  useEffect(() => () => player().stop(), [])

  const stop = () => { player().stop(); setRunning(false) }
  const setBpm = (value: number) => { const next = clampBpm(value); setTempo(next); player().setBpm(next) }
  const toggle = () => {
    if (running) return stop()
    player().start(bpm, () => setBeat((count) => count + 1))
    setRunning(true)
  }
  return { bpm, setBpm, running, beat, toggle, stop }
}

type Metronome = ReturnType<typeof useMetronome>

const step = 'grid min-h-touch min-w-11 flex-none cursor-pointer place-items-center rounded-md border border-line-strong bg-surface px-2 text-[0.9375rem] font-bold hover:bg-surface-2'

/** Los controles: tempo con −5, −1, +1, +5 o escrito, y Iniciar/Detener con un destello por pulso. */
export function MetronomePanel({ metronome: { bpm, setBpm, running, beat, toggle } }: { metronome: Metronome }) {
  // Mientras se escribe, el campo muestra lo escrito; al salir vuelve al último tempo válido.
  const [draft, setDraft] = useState<string | null>(null)
  const move = (by: number) => { setDraft(null); setBpm(bpm + by) }
  return (
    <div role="group" aria-label="Metrónomo" className="grid gap-2">
      <div className="flex items-center justify-between gap-1">
        <button type="button" className={step} aria-label="Bajar 5 BPM" onClick={() => move(-5)}>−5</button>
        <button type="button" className={step} aria-label="Bajar 1 BPM" onClick={() => move(-1)}><Icon name="minus" width={16} height={16} /></button>
        <input aria-label="BPM" inputMode="numeric" autoComplete="off" maxLength={3}
          className="min-h-touch w-14 min-w-0 flex-1 rounded-md border border-line-strong bg-surface text-center font-display text-xl font-extrabold tabular-nums"
          value={draft ?? String(bpm)}
          onChange={(event) => { setDraft(event.target.value); const tempo = readTempo(event.target.value); if (tempo !== null) setBpm(tempo) }}
          onBlur={() => setDraft(null)} />
        <button type="button" className={step} aria-label="Subir 1 BPM" onClick={() => move(1)}><Icon name="plus" width={16} height={16} /></button>
        <button type="button" className={step} aria-label="Subir 5 BPM" onClick={() => move(5)}>+5</button>
      </div>
      <div className="flex items-center gap-3">
        <Button variant={running ? 'secondary' : 'primary'} block onClick={toggle}>{running ? 'Detener' : 'Iniciar'}</Button>
        <Dot running={running} beat={beat} />
      </div>
      <p role="status" className="sr-only">{running ? `Sonando a ${bpm} BPM` : 'Detenido'}</p>
    </div>
  )
}

function Dot({ running, beat }: { running: boolean; beat: number }) {
  return <span aria-hidden className={cx('size-4 flex-none rounded-full bg-accent transition-opacity duration-(--t-fast) motion-reduce:transition-none', running && beat % 2 === 0 ? 'opacity-100' : 'opacity-25')} />
}

/**
 * El metrónomo de la pantalla: un botón fijo, siempre en el mismo lugar sea cual sea la canción, que abre su panel.
 * `song` es la canción de la que toma el tempo; con `songs` y `onPick` el panel deja elegirla. `className` coloca el botón
 * (abajo, por encima de la barra de la pantalla).
 */
export function FloatingMetronome({ song, songs, onPick, className }: { song?: MetronomeSong; songs?: MetronomeSong[]; onPick?: (id: string) => void; className?: string }) {
  const metronome = useMetronome(song)
  const [open, setOpen] = useState(false)
  return (
    <div className={cx('fixed right-3 z-20 flex flex-col items-end gap-2', className)}>
      {open && (
        <div className="grid w-[min(21rem,calc(100vw-1.5rem))] gap-3 rounded-lg bg-surface p-3 shadow-3">
          {songs && onPick && (
            <select aria-label="Canción del metrónomo" value={song?.id ?? ''} onChange={(event) => onPick(event.target.value)}
              className="min-h-touch w-full min-w-0 rounded-md border border-line-strong bg-surface px-2 text-[0.9375rem]">
              {songs.map((item) => <option key={item.id} value={item.id}>{item.title} · {item.bpm != null ? `${item.bpm} BPM` : 'sin BPM'}</option>)}
            </select>
          )}
          <MetronomePanel metronome={metronome} />
        </div>
      )}
      <button type="button" aria-expanded={open} aria-label={metronome.running ? `Metrónomo, sonando a ${metronome.bpm} BPM` : `Metrónomo, ${metronome.bpm} BPM`} onClick={() => setOpen(!open)}
        className="flex min-h-touch-lg cursor-pointer items-center gap-2 rounded-full border-0 bg-accent px-5 font-display text-lg font-extrabold text-on-accent shadow-3">
        <Icon name="clock" width={20} height={20} />
        <span className="tabular-nums">{metronome.bpm}</span>
        {metronome.running && <Dot running beat={metronome.beat} />}
      </button>
    </div>
  )
}
