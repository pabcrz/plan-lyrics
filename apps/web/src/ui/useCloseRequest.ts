import { useEffect, useRef } from 'react'

type Watcher = { onclose: (() => void) | null; destroy: () => void }

/**
 * El «atrás» de Android cierra la ventana abierta en lugar de salir de la página. `CloseWatcher` lo entrega a la última
 * creada, así que con una sobre otra se cierra la de arriba. Donde no existe (Safari, Firefox) no cambia nada.
 */
export function useCloseRequest(open: boolean, onClose: () => void) {
  const latest = useRef(onClose)
  useEffect(() => { latest.current = onClose })
  useEffect(() => {
    const CloseWatcher = (window as unknown as { CloseWatcher?: new () => Watcher }).CloseWatcher
    if (!open || !CloseWatcher) return
    const watcher = new CloseWatcher()
    watcher.onclose = () => latest.current()
    return () => watcher.destroy()
  }, [open])
}
