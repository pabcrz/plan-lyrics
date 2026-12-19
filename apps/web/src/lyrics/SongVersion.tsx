import { Navigate, useLocation } from 'react-router'
import { Notice } from '../ui'

/** La iglesia ya tiene su versión de este canto de General: quien edita pasa a ella, en la misma pantalla. */
export function ToVersion({ id, screen }: { id: string; screen: 'letra' | 'editar' | 'letra/editar' }) {
  return <Navigate replace to={`/canciones/${encodeURIComponent(id)}/${screen}`} state={useLocation().state} />
}

export function CopyNotice() {
  return <Notice tone="info" icon="info">Es un canto de General. Al guardar un cambio se crea la versión de tu iglesia; General no cambia.</Notice>
}
