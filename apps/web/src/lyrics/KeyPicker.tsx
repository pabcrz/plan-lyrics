import { Button, Sheet } from '../ui'
import { useState } from 'react'
import { Icon, Segmented } from '../ui'
import { keysOfMode, parseKey } from './chords'
import type { Lyrics } from './lyrics-model'
import { sameMode } from './transpose'

/** Tonalidad base de la canción, plegada: modo y nota. Tocar de nuevo la elegida la quita. */
export function KeyPicker({ value, onChange }: { value: string | null; onChange: (key: string | null) => void }) {
  const [minor, setMinor] = useState(parseKey(value ?? '')?.minor ?? false)
  return (
    <details className="group rounded-lg border border-line bg-surface">
      <summary className="flex min-h-touch-lg cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        <span className="flex-1">Tonalidad base de la canción</span>
        <b className="text-[0.9375rem] font-medium">{value ?? 'sin definir'}</b>
        <Icon name="down" className="text-text-3 transition-transform group-open:rotate-180" />
      </summary>
      <div role="group" aria-label="Tonalidad base de la canción" className="grid gap-2 px-4 pb-4">
        <Segmented label="Modo" value={minor ? 'minor' : 'major'} onChange={(mode) => setMinor(mode === 'minor')} options={[{ value: 'major', label: 'Mayor' }, { value: 'minor', label: 'Menor' }]} />
        <div className="grid grid-cols-4 gap-1.5">
          {keysOfMode(minor).map((name) => (
            <button key={name} type="button" aria-pressed={value === name} onClick={() => onChange(value === name ? null : name)}
              className={`min-h-touch cursor-pointer rounded-md border text-[0.9375rem] font-semibold ${value === name ? 'border-accent bg-accent text-on-accent' : 'border-line-strong bg-surface'}`}>{name}</button>
          ))}
        </div>
        <p className="m-0 text-[0.8125rem] text-text-3">Toca de nuevo la tonalidad elegida para quitarla. Es un dato interno: la congregación nunca la ve.</p>
      </div>
    </details>
  )
}

/** ¿Cambiar de `from` a `to` puede mover acordes? Solo con acordes guardados y entre tonos del mismo modo. */
export const canTranspose = (lyrics: Pick<Lyrics, 'sections'>, from: string | null, to: string | null): boolean =>
  Boolean(from && to && from !== to && sameMode(from, to) && lyrics.sections.some((section) => section.chordPro))

/** Cambiar el tono base de una canción con acordes puede ser mover la canción o corregir una etiqueta equivocada: se pregunta. */
export function TransposeSheet({ open, from, to, onClose, onChoose }: {
  open: boolean; from: string | null; to: string | null; onClose: () => void; onChoose: (transpose: boolean) => void
}) {
  return (
    <Sheet open={open} onClose={onClose} title="¿Mover también los acordes?">
      <div className="grid gap-3">
        <p className="m-0 text-[0.9375rem] text-text-2">{`El tono base cambia de ${from} a ${to}. Transportar reescribe los acordes para todos; corrige solo el tono si los acordes ya están en ${to}.`}</p>
        <Button block onClick={() => onChoose(true)}>Transportar los acordes</Button>
        <Button variant="secondary" block onClick={() => onChoose(false)}>Solo corregir el tono</Button>
        <Button variant="quiet" block onClick={onClose}>Seguir editando</Button>
      </div>
    </Sheet>
  )
}
