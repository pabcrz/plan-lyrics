import { useEffect, useRef, useState, type FormEvent } from 'react'
import { PageHeader } from '../calendar/ChurchGate'
import { ApiError } from '../calendar/api'
import { useDragReorder, moveItem, type Rect } from '../setlist/reorder'
import { useSectionTypeActions, useSectionTypes, type SectionTypeBody } from '../lyrics/lyrics-api'
import type { SectionType } from '../lyrics/lyrics-model'
import { Button, Icon, Notice, Sheet, TextField, fold } from '../ui'
import { useLibraryAccess } from './songs-api'

const sections = (count: number) => `${count} ${count === 1 ? 'sección' : 'secciones'}`
const words = (text: string) => text.split(',').map((word) => word.trim()).filter(Boolean)

/**
 * Nombre y palabras de un tipo, para agregarlo o editarlo. Los conflictos que el servidor detecta (un nombre o una
 * palabra que ya reconoce a otro tipo) se muestran en su campo.
 */
function TypeForm({ catalog, editing, submit, onSave }: {
  catalog: SectionType[]; editing?: SectionType; submit: string; onSave: (body: SectionTypeBody) => Promise<unknown>
}) {
  const [name, setName] = useState(editing?.name ?? '')
  const [keywords, setKeywords] = useState(editing?.keywords.join(', ') ?? '')
  const [errors, setErrors] = useState<{ name?: string; keywords?: string; form?: string }>({})
  const [sending, setSending] = useState(false)

  async function save(event: FormEvent) {
    event.preventDefault()
    const body = { name: name.trim(), keywords: words(keywords) }
    if (!body.name) return setErrors({ name: 'Escribe el nombre del tipo.' })
    setSending(true)
    setErrors({})
    try {
      await onSave(body)
      if (!editing) { setName(''); setKeywords('') }
    } catch (caught) {
      const code = caught instanceof ApiError ? caught.code : ''
      if (code === 'Name taken') setErrors({ name: 'Ya hay un tipo con ese nombre.' })
      else if (code === 'Keyword taken') {
        // El servidor dice cuál, pero el cliente ya tiene el catálogo para encontrarla.
        const taken = new Set(catalog.filter((type) => type.id !== editing?.id).flatMap((type) => [type.name, ...type.keywords].map(fold)))
        const word = body.keywords.find((item) => taken.has(fold(item)))
        setErrors({ keywords: word ? `«${word}» ya reconoce a otro tipo.` : 'Una de las palabras ya reconoce a otro tipo.' })
      } else if (caught instanceof ApiError && caught.status === 400) setErrors({ form: 'Revisa los datos: nombre de hasta 40 caracteres y hasta 20 palabras de hasta 30.' })
      else setErrors({ form: 'No se pudo guardar. Inténtalo de nuevo.' })
    } finally {
      setSending(false)
    }
  }

  return (
    <form noValidate onSubmit={(event) => void save(event)} className="grid gap-3">
      <TextField label="Nombre" value={name} maxLength={40} autoComplete="off" error={errors.name} onChange={(event) => setName(event.target.value)} />
      <TextField label="Palabras para reconocerlo" value={keywords} autoComplete="off" error={errors.keywords}
        help="Separadas por comas. Se usan al pegar o importar un canto." onChange={(event) => setKeywords(event.target.value)} />
      {errors.form && <Notice tone="warn" icon="alert" role="alert">{errors.form}</Notice>}
      <Button type="submit" block loading={sending}>{submit}</Button>
    </form>
  )
}

/** El catálogo de tipos de sección de la biblioteca: lo administra quien puede editarla. */
export function SectionTypesPage() {
  const access = useLibraryAccess()
  const query = useSectionTypes()
  const canEdit = Boolean(access.data?.canCreate)

  return (
    <div className="mx-auto flex min-h-dvh max-w-[480px] flex-col lg:max-w-[720px]">
      <PageHeader title="Tipos de sección" back="/canciones" backLabel="Volver a canciones" />
      <main className="grid content-start gap-4 p-4">
        <p className="m-0 text-[0.9375rem] text-text-2">Con ellos se nombran las secciones de cada letra («Verso 1», «Coro»), en este orden en el selector.</p>
        {(access.isPending || (canEdit && query.isPending)) && <p role="status" className="m-0 text-text-2">Cargando…</p>}
        {access.data && !canEdit && <Notice icon="lock">Solo quien edita la biblioteca puede cambiar los tipos de sección.</Notice>}
        {canEdit && query.isError && (
          <>
            <Notice tone="warn" icon="alert" role="alert" title="No se pudieron cargar los tipos">Revisa tu conexión e inténtalo de nuevo.</Notice>
            <Button variant="secondary" onClick={() => void query.refetch()}>Reintentar</Button>
          </>
        )}
        {canEdit && query.data && <Catalog types={query.data} />}
      </main>
    </div>
  )
}

function Catalog({ types }: { types: SectionType[] }) {
  const actions = useSectionTypeActions()
  const [editing, setEditing] = useState<SectionType | null>(null)
  const [removing, setRemoving] = useState<SectionType | null>(null)
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState('')
  const [said, setSaid] = useState('')
  const rows = useRef(new Map<string, HTMLLIElement>())
  const grips = useRef(new Map<string, HTMLButtonElement>())
  const focusAfter = useRef<string | null>(null)
  const { drag, gripProps, rowStyle } = useDragReorder({
    count: types.length,
    rowRects: () => types.map((type): Rect => {
      const box = rows.current.get(type.id)?.getBoundingClientRect()
      return { top: (box?.top ?? 0) + window.scrollY, height: box?.height ?? 0 }
    }),
    onMove(from, to) {
      focusAfter.current = types[from]!.id
      setFailure('')
      setSaid(`${types[from]!.name}, posición ${to + 1} de ${types.length}`)
      actions.reorder(moveItem(types, from, to)).catch(() => setFailure('No se pudo guardar el orden. Inténtalo de nuevo.'))
    },
  })
  // Tras mover un tipo, el foco vuelve a su asa (el elemento puede haberse recolocado en el DOM).
  useEffect(() => {
    const target = focusAfter.current
    if (!target) return
    focusAfter.current = null
    grips.current.get(target)?.focus()
  }, [types])

  async function remove(type: SectionType) {
    setSending(true)
    setFailure('')
    try {
      await actions.remove(type.id)
      setRemoving(null)
      setSaid(`${type.name} quitado`)
    } catch (caught) {
      setFailure(caught instanceof ApiError && caught.code === 'Type in use' ? `No se puede quitar: «${type.name}» ya está en uso.` : 'No se pudo quitar el tipo. Inténtalo de nuevo.')
      setRemoving(null)
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      <p aria-live="polite" className="sr-only">{said}</p>
      {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}
      <ol aria-label="Tipos de sección" className="m-0 grid list-none gap-1 rounded-lg border border-line bg-surface p-2">
        {types.map((type, index) => {
          const uses = type.uses ?? 0
          const blocked = type.system ? 'Verso y Coro no se pueden quitar' : uses > 0 ? `Está en ${sections(uses)}` : ''
          const reasonId = `type-${type.id}-reason`
          return (
            <li key={type.id} ref={(node) => { if (node) rows.current.set(type.id, node); else rows.current.delete(type.id) }} style={rowStyle(index)}
              className={`relative flex items-center gap-0.5 rounded-md border-t border-dashed border-line py-1 pl-2 transition-transform duration-(--t-fast) ease-out first:border-t-0 ${drag?.from === index ? 'z-10 bg-accent-soft shadow-2' : 'bg-surface'}`}>
              <div className="grid min-w-0 flex-1 gap-0.5 py-1">
                <span className="text-[0.9375rem] font-semibold [overflow-wrap:anywhere]">{type.name}</span>
                {type.keywords.length > 0 && <span className="text-[0.8125rem] text-text-3 [overflow-wrap:anywhere]">{type.keywords.join(', ')}</span>}
                {uses > 0 && <span className="text-[0.8125rem] text-text-2">En {sections(uses)}</span>}
                {blocked && <span id={reasonId} className="sr-only">{blocked}</span>}
              </div>
              <Button variant="quiet" icon aria-label={`Editar ${type.name}`} onClick={() => setEditing(type)}><Icon name="edit" /></Button>
              <Button variant="quiet" icon aria-label={`Quitar ${type.name}`} disabled={Boolean(blocked)} title={blocked || undefined}
                aria-describedby={blocked ? reasonId : undefined} onClick={() => setRemoving(type)}><Icon name="x" /></Button>
              {types.length > 1 && (
                <button type="button" ref={(node) => { if (node) grips.current.set(type.id, node); else grips.current.delete(type.id) }} {...gripProps(index)}
                  aria-label={`Mover ${type.name}. Posición ${index + 1} de ${types.length}. Usa las flechas arriba y abajo.`}
                  className="grid size-touch cursor-grab touch-none place-items-center rounded-md border-0 bg-transparent text-text-3 hover:bg-surface-2 hover:text-text">
                  <Icon name="grip" />
                </button>
              )}
            </li>
          )
        })}
      </ol>
      <p className="m-0 text-[0.8125rem] text-text-3">Verso y Coro no se pueden quitar; un tipo que usa alguna sección, tampoco.</p>
      <section aria-labelledby="new-type" className="grid gap-3 rounded-lg border border-line bg-surface p-4">
        <h2 id="new-type" className="m-0 font-display text-lg font-bold">Agregar tipo</h2>
        <TypeForm catalog={types} submit="Agregar tipo" onSave={async (body) => { await actions.create(body); setSaid(`${body.name} agregado`) }} />
      </section>
      <Sheet open={editing !== null} onClose={() => setEditing(null)} title={editing ? `Editar «${editing.name}»` : ''}>
        {editing && <TypeForm key={editing.id} catalog={types} editing={editing} submit="Guardar cambios"
          onSave={async (body) => { await actions.update(editing.id, body); setEditing(null); setSaid(`${body.name} guardado`) }} />}
      </Sheet>
      <Sheet open={removing !== null} onClose={() => setRemoving(null)} title={removing ? `¿Quitar «${removing.name}»?` : ''}>
        {removing && (
          <div className="grid gap-3">
            <p className="m-0 text-[0.9375rem] text-text-2">Ya no se podrá elegir en las letras ni se reconocerá al pegar o importar.</p>
            <Button variant="danger" block loading={sending} onClick={() => void remove(removing)}>Quitar tipo</Button>
            <Button variant="quiet" block onClick={() => setRemoving(null)}>Cancelar</Button>
          </div>
        )}
      </Sheet>
    </>
  )
}
