import { Button } from '../ui'

/** La barra de la selección múltiple: cuántos cantos van marcados y lo que se puede hacer con ellos. */
export function SelectionBar({ count, busy, onSelectAll, onAdd, onCancel }: { count: number; busy: boolean; onSelectAll: () => void; onAdd: () => void; onCancel: () => void }) {
  return (
    <div className="sticky bottom-2 z-10 grid gap-2 rounded-lg border border-line bg-surface p-3 shadow-lg">
      <div className="flex items-center gap-3">
        <p aria-live="polite" className="m-0 flex-1 text-sm font-semibold">{count} {count === 1 ? 'seleccionado' : 'seleccionados'}</p>
        <Button variant="quiet" onClick={onSelectAll} disabled={busy}>Seleccionar todo</Button>
        <Button variant="quiet" onClick={onCancel} disabled={busy}>Cancelar</Button>
      </div>
      <Button variant="primary" block disabled={count === 0} loading={busy} onClick={onAdd}>Agregar a Mi iglesia</Button>
    </div>
  )
}
