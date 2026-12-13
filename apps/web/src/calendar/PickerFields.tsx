import { useState } from 'react'
import { Button, Field, Icon, Sheet, TimeWheel, format12h, from24h, inputClass, to24h, type Time12 } from '../ui'
import { formatDay, formatLongDay, monthOf, monthTitle, shiftMonth, todayIn } from './dates'
import { MonthGrid } from './MonthGrid'

/** Flechas y nombre del mes sobre un calendario; `first` es el primer mes al que se puede volver. */
export function MonthNav({ month, onMonth, first }: { month: string; onMonth: (month: string) => void; first?: string }) {
  return (
    <div className="flex items-center justify-between px-2 pt-1">
      <Button variant="quiet" icon aria-label="Mes anterior" disabled={first !== undefined && month <= first} onClick={() => onMonth(shiftMonth(month, -1))}><Icon name="right" className="-scale-x-100" /></Button>
      <span className="font-semibold">{monthTitle(month)}</span>
      <Button variant="quiet" icon aria-label="Mes siguiente" onClick={() => onMonth(shiftMonth(month, 1))}><Icon name="right" /></Button>
    </div>
  )
}

/** Campo de fecha: un botón que abre el calendario de la app en lugar del selector del sistema. */
export function DateField({ label, value, onChange, error }: { label: string; value: string; onChange: (date: string) => void; error?: string }) {
  const [month, setMonth] = useState<string | null>(null) // con mes, el calendario está abierto
  const text = value ? `${formatDay(value)} ${value.slice(0, 4)}` : 'Elegir'
  return (
    <>
      <Field label={label} error={error}>
        {(control) => (
          <button type="button" {...control} aria-label={`${label}: ${value ? formatLongDay(value) : 'sin elegir'}`} className={`${inputClass} cursor-pointer text-left`} onClick={() => setMonth(monthOf(value || todayIn()))}>{text}</button>
        )}
      </Field>
      <Sheet open={month !== null} onClose={() => setMonth(null)} title={label}>
        {month !== null && (
          <>
            <MonthNav month={month} onMonth={setMonth} />
            <MonthGrid month={month} today={todayIn()} services={[]} closed={[]}
              picker={{ selected: value, loading: false, blocked: () => null, onPick: (date) => { onChange(date); setMonth(null) } }} />
          </>
        )}
      </Sheet>
    </>
  )
}

/** Hora de inicio con la rueda; `null` es «Sin hora fija». `initial` es donde arranca la rueda sin hora elegida. */
export function TimeField({ value, onChange, initial, meridiems, help }: {
  value: string | null; onChange: (time: string | null) => void; initial: string
  meridiems?: ReadonlyArray<'am' | 'pm'>; help?: string
}) {
  const [wheel, setWheel] = useState<Time12 | null>(null)
  const text = value ? format12h(from24h(value)) : 'Sin hora fija'
  return (
    <>
      <Field label="Hora de inicio" help={help}>
        {(control) => (
          <button type="button" {...control} aria-label={`Hora de inicio: ${text}`} className={`${inputClass} cursor-pointer text-left`} onClick={() => setWheel(from24h(value ?? initial))}>{text}</button>
        )}
      </Field>
      <Sheet open={Boolean(wheel)} onClose={() => setWheel(null)} title="Hora de inicio">
        {wheel && (
          <div className="grid gap-3">
            <TimeWheel value={wheel} onChange={setWheel} meridiems={meridiems} />
            <Button variant="primary" block onClick={() => { onChange(to24h(wheel)); setWheel(null) }}>Listo</Button>
            <Button variant="quiet" block onClick={() => { onChange(null); setWheel(null) }}>Sin hora fija</Button>
          </div>
        )}
      </Sheet>
    </>
  )
}
