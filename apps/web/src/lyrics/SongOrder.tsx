import { useEffect, useRef } from 'react'
import { Button, Icon, Notice } from '../ui'
import { useDragReorder, type Rect } from '../setlist/reorder'
import { limits, moveItem, newKey, sectionNames, type DraftEntry, type DraftSection } from './lyrics-model'

/** El orden en que se canta: se arma tocando las etiquetas; cada sección se escribe una sola vez. */
export function SongOrder({ sections, order, onChange, empty = 'Sin orden, se muestra cada sección una vez.' }: {
  sections: Array<Pick<DraftSection, 'key' | 'typeName' | 'label'>>; order: DraftEntry[]; onChange: (next: DraftEntry[], said: string) => void
  /** Qué pasa si el orden queda vacío. */
  empty?: string
}) {
  const names = sectionNames(sections)
  const nameOf = (key: string) => names[sections.findIndex((section) => section.key === key)] ?? ''
  const outside = names.filter((_, index) => !order.some((entry) => entry.section === sections[index]!.key))
  const times = (at: number, value: number) => onChange(order.map((entry, index) => (index === at ? { ...entry, times: value } : entry)), `${nameOf(order[at]!.section)}: ${value} veces`)
  const rows = useRef(new Map<string, HTMLLIElement>())
  const grips = useRef(new Map<string, HTMLButtonElement>())
  const focusAfter = useRef<string | null>(null)
  const { drag, gripProps, rowStyle } = useDragReorder({
    count: order.length,
    rowRects: () => order.map((entry): Rect => {
      const box = rows.current.get(entry.id)?.getBoundingClientRect()
      return { top: (box?.top ?? 0) + window.scrollY, height: box?.height ?? 0 }
    }),
    onMove(from, to) {
      focusAfter.current = order[from]!.id
      onChange(moveItem(order, from, to), `${nameOf(order[from]!.section)}, posición ${to + 1} de ${order.length}`)
    },
  })
  // Tras mover una entrada, el foco vuelve a su asa (el elemento puede haberse recolocado en el DOM).
  useEffect(() => {
    const target = focusAfter.current
    if (!target) return
    focusAfter.current = null
    grips.current.get(target)?.focus()
  }, [order])

  return (
    <section aria-label="Orden del canto" className="grid gap-3 rounded-lg border border-line bg-surface p-4">
      <h2 className="m-0 font-display text-lg font-bold">Orden del canto</h2>
      {order.length === 0 && <p className="m-0 text-[0.8125rem] text-text-3">{empty}</p>}
      <ol className="m-0 grid list-none gap-1 p-0">
        {order.map((entry, index) => (
          <li key={entry.id} ref={(node) => { if (node) rows.current.set(entry.id, node); else rows.current.delete(entry.id) }} style={rowStyle(index)}
            className={`relative flex items-center gap-0.5 rounded-md border-t border-dashed border-line py-1 transition-transform duration-(--t-fast) ease-out first:border-t-0 ${drag?.from === index ? 'z-10 bg-accent-soft shadow-2' : 'bg-surface'}`}>
            <span className="min-w-0 flex-1 text-[0.9375rem] font-semibold [overflow-wrap:anywhere]">{index + 1}. {nameOf(entry.section)}</span>
            <Button variant="quiet" icon aria-label={`Menos veces: entrada ${index + 1}`} disabled={entry.times <= 1} onClick={() => times(index, entry.times - 1)}><Icon name="minus" /></Button>
            <output className="min-w-8 text-center font-mono text-[0.9375rem] font-semibold">×{entry.times}</output>
            <Button variant="quiet" icon aria-label={`Más veces: entrada ${index + 1}`} disabled={entry.times >= limits.maxRepeat} onClick={() => times(index, entry.times + 1)}><Icon name="plus" /></Button>
            <Button variant="quiet" icon aria-label={`Quitar entrada ${index + 1}`} onClick={() => onChange(order.filter((_, at) => at !== index), `${nameOf(entry.section)} fuera del orden`)}><Icon name="x" /></Button>
            {order.length > 1 && (
              <button type="button" ref={(node) => { if (node) grips.current.set(entry.id, node); else grips.current.delete(entry.id) }} {...gripProps(index)}
                aria-label={`Mover entrada ${index + 1}. Posición ${index + 1} de ${order.length}. Usa las flechas arriba y abajo.`}
                className="grid size-touch cursor-grab touch-none place-items-center rounded-md border-0 bg-transparent text-text-3 hover:bg-surface-2 hover:text-text">
                <Icon name="grip" />
              </button>
            )}
          </li>
        ))}
      </ol>
      <div role="group" aria-label="Agregar al orden" className="flex flex-wrap gap-2">
        {sections.map((section, index) => (
          <button key={section.key} type="button" disabled={order.length >= limits.maxOrder} aria-label={`Agregar ${names[index]} al orden`}
            onClick={() => onChange([...order, { id: newKey(), section: section.key, times: 1 }], `${names[index]} agregada al orden`)}
            className="min-h-touch cursor-pointer rounded-full border border-line-strong bg-surface px-4 text-[0.9375rem] font-semibold hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-60">
            + {names[index]}
          </button>
        ))}
      </div>
      {order.length > 0 && outside.length > 0 && <Notice tone="warn" icon="alert">Fuera del orden, no se mostrará: {outside.join(', ')}.</Notice>}
    </section>
  )
}
