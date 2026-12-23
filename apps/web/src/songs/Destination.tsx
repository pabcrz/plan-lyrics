import { useState } from 'react'
import { useChurch } from '../calendar/api'
import { Segmented } from '../ui'
import { useLibraryAccess } from './songs-api'

/**
 * Para quién es un canto nuevo. Solo elige quien edita General y también esta iglesia; a los demás no se les pregunta y el
 * servidor decide. `body` es lo que se manda al crear: nada si va a General.
 */
export function useDestination() {
  const access = useLibraryAccess()
  const church = useChurch()
  const [value, setValue] = useState<'general' | 'church'>('general')
  const name = church.data?.name
  if (!access.data?.canChoose || !name) return { body: {}, field: null }
  return {
    body: value === 'church' ? { forChurch: true } : {},
    field: (
      <div className="grid gap-1.5">
        <span className="text-sm font-semibold">¿Para quién es?</span>
        <Segmented label="¿Para quién es?" value={value} onChange={setValue} options={[{ value: 'general', label: 'General' }, { value: 'church', label: 'Solo esta iglesia' }]} />
        <p role="status" className="m-0 text-[0.8125rem] text-text-3">{value === 'general' ? 'La verán todas las iglesias.' : `Solo la verá ${name}.`}</p>
      </div>
    ),
  }
}
