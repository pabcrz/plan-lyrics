import { useState } from 'react'
import { cx } from './cx'

const KEY = 'plan-lyrics.text-size'
const SCALES = [0.9, 1, 1.15, 1.3, 1.5]

const read = () => {
  let saved: string | null = null
  try { saved = localStorage.getItem(KEY) } catch { /* sin almacenamiento: tamaño normal */ }
  const step = SCALES.indexOf(Number(saved))
  return step < 0 ? 1 : step
}

const apply = (step: number) => document.documentElement.style.setProperty('--lyrics-scale', String(SCALES[step]))

export function initTextSize() {
  apply(read())
}

/**
 * Tamaño de la letra de los cantos, en este dispositivo; vale en toda la app y en las páginas públicas.
 * `around` envuelve el cambio, para quien necesita conservar la posición de lectura.
 */
export function TextSize({ around = (change) => change(), className }: { around?: (change: () => void) => void; className?: string }) {
  const [step, setStep] = useState(read)
  const set = (next: number) => around(() => {
    setStep(next)
    apply(next)
    try { localStorage.setItem(KEY, String(SCALES[next])) } catch { /* vale hasta salir */ }
  })
  const button = 'min-h-touch flex-1 cursor-pointer border-0 bg-transparent px-3 font-bold text-text disabled:cursor-default disabled:opacity-40'
  return (
    <div role="group" aria-label="Tamaño de la letra" className={cx('flex items-center rounded-full bg-surface-2', className)}>
      <button type="button" aria-label="Letra más chica" disabled={step === 0} onClick={() => set(step - 1)} className={cx(button, 'text-sm')}>A−</button>
      <button type="button" aria-label="Letra más grande" disabled={step === SCALES.length - 1} onClick={() => set(step + 1)} className={cx(button, 'text-lg')}>A+</button>
    </div>
  )
}
