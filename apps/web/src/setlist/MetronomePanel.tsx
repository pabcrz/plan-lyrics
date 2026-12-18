import { useEffect, useRef, useState } from 'react'
import { Button, Icon } from '../ui'
import { cx } from '../ui/cx'
import { clampBpm, createMetronome, readTempo } from './metronome'

/**
 * El metrónomo de una canción: arranca detenido en el BPM de la biblioteca. Lo que se mueva aquí es temporal: vive solo
 * mientras el componente existe, se detiene al cambiar de canción o de pantalla y nunca se guarda.
 */
export function useMetronome(songBpm: number | null | undefined) {
  const engine = useRef<ReturnType<typeof createMetronome>>(undefined)
  const [bpm, setTempo] = useState<number | null>(songBpm ?? null)
  const [running, setRunning] = useState(false)
  const [beat, setBeat] = useState(0)
  const player = () => (engine.current ??= createMetronome())

  // Otra canción: vuelve a su tempo y deja de sonar (el estado se ajusta al renderizar; el motor se detiene en el efecto).
  const [seen, setSeen] = useState(songBpm)
  if (seen !== songBpm) { setSeen(songBpm); setTempo(songBpm ?? null); setRunning(false) }
  useEffect(() => { player().stop() }, [songBpm])
  useEffect(() => () => player().stop(), [])

  const stop = () => { player().stop(); setRunning(false) }
  /** Cerrar el panel: calla y vuelve al tempo de la biblioteca. */
  const reset = () => { stop(); setTempo(songBpm ?? null) }
  const setBpm = (value: number) => { const next = clampBpm(value); setTempo(next); player().setBpm(next) }
  const toggle = () => {
    if (running) return stop()
    if (bpm === null) return
    player().start(bpm, () => setBeat((count) => count + 1))
    setRunning(true)
  }
  return { bpm, setBpm, running, beat, toggle, stop, reset }
}

type Metronome = ReturnType<typeof useMetronome>

const step = 'grid min-h-touch min-w-11 flex-none cursor-pointer place-items-center rounded-md border border-line-strong bg-surface px-2 text-[0.9375rem] font-bold hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-45'

export function MetronomePanel({ metronome: { bpm, setBpm, running, beat, toggle }, label }: { metronome: Metronome; label: string }) {
  // Mientras se escribe, el campo muestra lo escrito; al salir vuelve al último tempo válido.
  const [draft, setDraft] = useState<string | null>(null)
  const move = (by: number) => { setDraft(null); setBpm((bpm ?? 0) + by) }
  return (
    <div role="group" aria-label={`Metrónomo de ${label}`} className="grid gap-2 rounded-lg bg-surface-2 p-3">
      <div className="flex items-center justify-between gap-1">
        <button type="button" className={step} aria-label="Bajar 5 BPM" disabled={bpm === null} onClick={() => move(-5)}>−5</button>
        <button type="button" className={step} aria-label="Bajar 1 BPM" disabled={bpm === null} onClick={() => move(-1)}><Icon name="minus" width={16} height={16} /></button>
        <input aria-label="BPM" inputMode="numeric" autoComplete="off" maxLength={3} disabled={bpm === null}
          className="min-h-touch w-14 min-w-0 flex-1 rounded-md border border-line-strong bg-surface text-center font-display text-xl font-extrabold tabular-nums"
          value={draft ?? (bpm === null ? '' : String(bpm))}
          onChange={(event) => { setDraft(event.target.value); const tempo = readTempo(event.target.value); if (tempo !== null) setBpm(tempo) }}
          onBlur={() => setDraft(null)} />
        <button type="button" className={step} aria-label="Subir 1 BPM" disabled={bpm === null} onClick={() => move(1)}><Icon name="plus" width={16} height={16} /></button>
        <button type="button" className={step} aria-label="Subir 5 BPM" disabled={bpm === null} onClick={() => move(5)}>+5</button>
      </div>
      <div className="flex items-center gap-3">
        <Button variant={running ? 'secondary' : 'primary'} block disabled={bpm === null} onClick={toggle}>{running ? 'Detener' : 'Iniciar'}</Button>
        <span aria-hidden className={cx('size-4 flex-none rounded-full bg-accent transition-opacity duration-(--t-fast) motion-reduce:transition-none', running && beat % 2 === 0 ? 'opacity-100' : 'opacity-25')} />
      </div>
      <p role="status" className="sr-only">{running ? `Sonando a ${bpm} BPM` : 'Detenido'}</p>
    </div>
  )
}
