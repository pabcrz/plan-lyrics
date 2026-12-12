export const DAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
export const DAY_NAMES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

/** Selector múltiple de días de la semana; `0` es domingo. `full` deshabilita los que faltan por elegir. */
export function WeekdayPicker({ selected, onToggle, full = false }: {
  selected: readonly number[]
  onToggle: (weekday: number) => void
  full?: boolean
}) {
  return (
    <div className="grid grid-cols-7 gap-1.5">
      {DAYS.map((label, weekday) => (
        <button key={label} type="button" aria-label={DAY_NAMES[weekday]} aria-pressed={selected.includes(weekday)} disabled={full && !selected.includes(weekday)} onClick={() => onToggle(weekday)}
          className="min-h-touch-lg cursor-pointer rounded-lg border-2 border-transparent bg-surface px-0 text-sm font-bold enabled:hover:bg-accent-soft aria-pressed:border-accent aria-pressed:bg-accent-soft disabled:cursor-not-allowed disabled:text-text-3">
          {label}
        </button>
      ))}
    </div>
  )
}
