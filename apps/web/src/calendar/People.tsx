import type { Person } from './service-summary'

/** Quién dirige y quién predica, en grande; el equipo se ve al abrir el servicio. */
export function People({ people }: { people: Person[] }) {
  return (
    <span className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-2 [overflow-wrap:anywhere]">
      {people.map(({ role, name }) => (
        <span key={role} className="grid min-w-0 content-start">
          <span className="text-xs font-semibold tracking-wide text-text-2 uppercase">{role}<span className="sr-only">: </span></span>
          <span className="font-bold">{name}</span>
        </span>
      ))}
    </span>
  )
}
