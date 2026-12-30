import { useNavigate } from 'react-router'
import { Button, Icon } from '../ui'
import { useSongProposals } from '../platform/song-proposals-api'
import { useAccess } from './access-api'

/** Entrada a «Cuentas», solo para el superadministrador y los gestores de cuentas (la API lo vuelve a comprobar). */
export function AccountsLink() {
  const navigate = useNavigate()
  const access = useAccess()
  if (!access.data?.owner && !access.data?.accountManager) return null
  return <Button variant="secondary" block onClick={() => void navigate('/cuentas')}>Gestionar cuentas<Icon name="right" /></Button>
}

/** Entrada a «Accesos» de la iglesia activa; la ofrece solo quien la administra. */
export function AccessLink() {
  const navigate = useNavigate()
  return <Button variant="secondary" block onClick={() => void navigate('/accesos')}>Accesos de la iglesia<Icon name="right" /></Button>
}

/** Entrada a «Todas las personas»: solo el superadministrador (la API lo vuelve a comprobar). */
export function AllPeopleLink() {
  const navigate = useNavigate()
  const access = useAccess()
  if (!access.data?.owner) return null
  return <Button variant="secondary" block onClick={() => void navigate('/todas-las-personas')}>Todas las personas<Icon name="right" /></Button>
}

/** Entrada a «Propuestas de cantos», con cuántas esperan: solo el superadministrador (la API lo vuelve a comprobar). */
export function SongProposalsLink() {
  const navigate = useNavigate()
  const access = useAccess()
  const waiting = useSongProposals(access.data?.owner === true).data?.length
  if (!access.data?.owner) return null
  return <Button variant="secondary" block onClick={() => void navigate('/propuestas-de-cantos')}>{waiting ? `Propuestas de cantos (${waiting})` : 'Propuestas de cantos'}<Icon name="right" /></Button>
}
