import { useState } from 'react'
import { Button, Icon, Sheet } from '../ui'
import { PushPanel } from './PushToggle'
import { usePush } from './push'

/** Campanita de la barra superior (móvil) y de la barra lateral (escritorio): abre los avisos de este dispositivo. */
export function PushBell() {
  const push = usePush()
  const [open, setOpen] = useState(false)
  if (push.state === 'loading' || push.state === 'unsupported') return null
  return (
    <>
      <Button variant="quiet" icon aria-label="Avisos" title="Avisos" onClick={() => setOpen(true)}><Icon name="bell" /></Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Avisos"><PushPanel push={push} /></Sheet>
    </>
  )
}
