import { useEffect, useState } from 'react'
import { Toast } from './Toast'

type Shown = { id: number; message: string }
let show: ((message: string) => void) | null = null
let next = 0

/**
 * Muestra un aviso breve que sobrevive al cambio de pantalla (por ejemplo, «Letra guardada» al volver del editor). Lo dibuja
 * el único `Toaster` de la app; uno nuevo reemplaza al anterior. Sin `Toaster` montado no hace nada.
 */
export function showToast(message: string) {
  show?.(message)
}

/** Lugar fijo de los avisos de `showToast`, encima de las barras inferiores. Va una sola vez, en la raíz de la app. */
export function Toaster() {
  const [shown, setShown] = useState<Shown | null>(null)
  useEffect(() => {
    const own = (message: string) => setShown({ id: ++next, message })
    show = own
    return () => { if (show === own) show = null }
  }, [])
  if (!shown) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-50 mx-auto max-w-[480px] px-4 [&>*]:pointer-events-auto">
      <Toast key={shown.id} message={shown.message} onDismiss={() => setShown((current) => (current?.id === shown.id ? null : current))} />
    </div>
  )
}
