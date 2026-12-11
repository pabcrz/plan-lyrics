import { useState } from 'react'
import { Button, Notice } from '../ui'
import { usePush } from './push'

/** Cada persona activa los avisos una vez en cada dispositivo. */
export function PushToggle() {
  const { state, enable, disable } = usePush()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setFailed(false)
    await action().catch(() => setFailed(true))
    setBusy(false)
  }
  if (state === 'loading' || state === 'unsupported') return null
  const help = 'm-0 text-[0.8125rem] text-text-3'
  if (state === 'ios-browser') return <p className={help}>Para recibir avisos en iPhone, agrega la aplicación a tu pantalla de inicio.</p>
  if (state === 'denied') return <p className={help}>Los avisos están bloqueados. Puedes permitirlos en los ajustes de tu navegador.</p>
  return (
    <div className="grid justify-items-start gap-1.5">
      {state === 'off' ? (
        <>
          <Button variant="secondary" loading={busy} onClick={() => void run(enable)}>Activar avisos</Button>
          <p className={help}>Te avisamos cuando se publique o cambie un servicio en el que participas.</p>
        </>
      ) : <Button variant="quiet" loading={busy} onClick={() => void run(disable)}>Desactivar avisos</Button>}
      {failed && <Notice tone="warn" icon="alert" role="alert">No se pudo cambiar los avisos. Inténtalo de nuevo.</Notice>}
    </div>
  )
}
