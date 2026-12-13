import { useState } from 'react'
import { format12h, from24h } from '../ui'
import { useClosedDates, useServices } from './api'
import { formatDay, monthOf, todayIn, weekdayOf } from './dates'
import { closedOn, MonthGrid } from './MonthGrid'
import { MonthNav } from './PickerFields'
import { freeSlots, type Church, type ClosedDate, type Service } from './model'

/** Las fechas que se ofrecen al crear o mover un servicio: los días habituales de la iglesia y, aparte, «Otra fecha». */
export function DateOptions({ church, options, choice, loading, services, closed, current, onPick, onOther }: {
  church: Pick<Church, 'days' | 'sundayDouble'>; options: string[]; choice: string; loading: boolean
  services: ReadonlyArray<Service>; closed: ReadonlyArray<ClosedDate>
  /** La fecha que ya tiene el servicio que se edita: siempre se puede conservar. */
  current?: string
  onPick: (date: string) => void; onOther: () => void
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {options.map((option) => {
        const off = !loading && option !== current && closed.some((item) => item.date === option)
        const busy = off || (!loading && option !== current && freeSlots(church, option, services).length === 0)
        const habitual = church.days.filter((day) => day.weekday === weekdayOf(option))
        return (
          <button key={option} type="button" disabled={loading || busy} aria-pressed={choice === option} onClick={() => onPick(option)}
            className={`grid min-h-16 cursor-pointer content-center justify-items-start rounded-lg border-2 px-4 text-left aria-pressed:border-accent aria-pressed:bg-accent-soft ${busy ? 'cursor-not-allowed border-dashed border-line-strong text-text-3 line-through' : 'border-transparent bg-surface'}`}>
            <span className="font-semibold">{formatDay(option)}</span>
            <span className="text-[0.8125rem] text-text-2">{off ? 'No hay culto' : busy ? 'Completo' : option === current ? 'Fecha actual' : habitual.map((day) => format12h(from24h(day.time))).join(' · ')}</span>
          </button>
        )
      })}
      <button type="button" aria-pressed={choice === 'other'} onClick={onOther}
        className="min-h-16 cursor-pointer rounded-lg border-2 border-transparent bg-surface px-4 text-left font-semibold aria-pressed:border-accent aria-pressed:bg-accent-soft">
        Otra fecha
        <span className="block text-[0.8125rem] font-normal text-text-2">Servicio especial</span>
      </button>
    </div>
  )
}

/** El calendario del inicio para elegir «Otra fecha»: no se ofrecen días pasados, sin culto ni completos. */
export function MonthPicker({ church, value, current, ignore, onPick }: {
  church: Pick<Church, 'days' | 'sundayDouble'>; value: string; current?: string
  /** Id del servicio que se mueve: no cuenta como ocupación. */
  ignore?: string
  onPick: (date: string) => void
}) {
  const today = todayIn()
  const [month, setMonth] = useState(monthOf(value || current || today))
  const services = useServices([month])
  const closed = useClosedDates([month])
  const loading = services.loading || closed.loading
  const taken = services.services.filter((service) => service.id !== ignore)
  const blocked = (date: string) => {
    if (date === current) return null
    if (date < today) return 'fecha pasada'
    if (loading) return 'cargando'
    if (closedOn(closed.closed, date)) return 'no hay culto'
    return freeSlots(church, date, taken).length === 0 ? 'completo' : null
  }
  return (
    <div className="rounded-lg bg-surface pb-3">
      <MonthNav month={month} onMonth={setMonth} first={monthOf(today)} />
      <MonthGrid month={month} today={today} services={services.services} closed={closed.closed} picker={{ selected: value, loading, blocked, onPick }} />
    </div>
  )
}
