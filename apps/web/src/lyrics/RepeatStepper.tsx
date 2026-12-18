import { Button, Icon } from '../ui'
import { limits } from './lyrics-model'

/** «− ×2 +»: cuántas veces se canta una entrada del orden, de 1 a `limits.maxRepeat`. */
export function RepeatStepper({ index, times, onChange }: { index: number; times: number; onChange: (value: number) => void }) {
  return (
    <div className="flex flex-none items-center rounded-full bg-surface-2">
      <Button variant="quiet" icon aria-label={`Menos veces: entrada ${index + 1}`} disabled={times <= 1} onClick={() => onChange(times - 1)}><Icon name="minus" /></Button>
      <output className="min-w-8 text-center text-[0.9375rem] font-semibold">×{times}</output>
      <Button variant="quiet" icon aria-label={`Más veces: entrada ${index + 1}`} disabled={times >= limits.maxRepeat} onClick={() => onChange(times + 1)}><Icon name="plus" /></Button>
    </div>
  )
}
