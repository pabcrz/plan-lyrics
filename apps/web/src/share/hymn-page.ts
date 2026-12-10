import { useLocation, useNavigate, useSearchParams } from 'react-router'

/** El canto abierto vive en la dirección (`?canto=`): el botón «atrás» del teléfono regresa al índice. */
export function useHymnPage() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const fromIndex = (useLocation().state as { fromIndex?: boolean } | null)?.fromIndex === true
  return {
    wanted: params.get('canto'),
    open: (id: string) => setParams({ canto: id }, { state: { fromIndex: true } }),
    turnTo: (id: string) => setParams({ canto: id }, { replace: true, state: { fromIndex } }),
    toIndex: () => { if (fromIndex) void navigate(-1); else setParams({}, { replace: true }) },
  }
}
