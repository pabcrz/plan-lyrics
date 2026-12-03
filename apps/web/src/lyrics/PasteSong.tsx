import { useState } from 'react'
import { Button, Field, Notice, Sheet, inputClass } from '../ui'
import { suffixToAccept } from './chords'
import { useAcceptChordSuffix, useChordSuffixes, useSectionTypes } from './lyrics-api'
import { entryFor, limits, newKey, sectionNames, type DraftEntry, type DraftSection } from './lyrics-model'
import { linesToPlain, parsePasted } from './plain-text'

/** Lo que parece un acorde y no se reconoce: se acepta para toda la biblioteca o se deja como letra; nunca se adivina. */
export function UnknownChords({ chords }: { chords: string[] }) {
  const accept = useAcceptChordSuffix()
  const [failure, setFailure] = useState('')
  if (chords.length === 0) return null
  return (
    <Notice tone="warn" icon="alert" role="status" title="Hay acordes que no se reconocen">
      Corrígelos o acéptalos. Si guardas así, su línea se guarda como letra.
      <span className="mt-2 flex flex-wrap gap-2">
        {chords.map((chord) => {
          const suffix = suffixToAccept(chord)
          return suffix === null ? <b key={chord} className="font-mono">{chord}</b> : (
            <Button key={chord} variant="secondary" onClick={() => { setFailure(''); void accept(suffix).catch(() => setFailure(`No se pudo aceptar «${chord}». Inténtalo de nuevo.`)) }}>
              Aceptar «{chord}» como acorde
            </Button>
          )
        })}
      </span>
      {failure && <span className="mt-2 block">{failure}</span>}
    </Notice>
  )
}

/** «Pegar canto completo»: convierte el texto y lo muestra antes de usarlo. Nada se guarda hasta «Guardar». */
export function PasteSheet({ current, onClose, onUse }: { current: number; onClose: () => void; onUse: (sections: DraftSection[], order: DraftEntry[]) => void }) {
  const [source, setSource] = useState('')
  const [confirming, setConfirming] = useState(false)
  const accepted = useChordSuffixes()
  const catalog = useSectionTypes().data ?? []
  const { sections, order, unknown } = parsePasted(source, accepted, catalog)
  const result = sections.map(({ type, typeName, label, lines }): DraftSection => ({ key: newKey(), type, typeName, label, text: linesToPlain(lines) }))
  const entries = order.map(({ index, times }) => entryFor(result[index]!, times))
  const names = sectionNames(result)
  const tooMany = result.length > limits.maxSections || entries.length > limits.maxOrder

  return (
    <Sheet open onClose={onClose} title="Pegar canto completo">
      <div className="grid gap-3">
        <Field label="Texto del canto" help="Con los acordes encima de la letra o solo la letra. Los encabezados con el nombre de un tipo, como «Coro», «Verso 2» o «Precoro:», separan las secciones.">
          {(control) => (
            <textarea {...control} value={source} onChange={(event) => { setSource(event.target.value); setConfirming(false) }} wrap="off" spellCheck={false} autoCapitalize="off"
              className={`${inputClass} min-h-[200px]! resize-y overflow-x-auto py-3 font-mono text-sm leading-normal whitespace-pre`} />
          )}
        </Field>
        <UnknownChords chords={unknown} />
        {result.length > 0 && (
          <>
            <p className="m-0 text-[0.9375rem]"><b>Orden: </b>{order.map(({ index, times }) => `${names[index]}${times > 1 ? ` ×${times}` : ''}`).join(' · ')}</p>
            <ol aria-label="Secciones detectadas" className="m-0 grid list-none gap-2 p-0">
              {result.map((section, index) => (
                <li key={section.key} className="grid gap-1 rounded-md border border-line bg-surface-2 p-3">
                  <b className="text-sm">{names[index]}</b>
                  <pre className="m-0 overflow-x-auto font-mono text-[0.8125rem]">{section.text}</pre>
                </li>
              ))}
            </ol>
          </>
        )}
        {tooMany && <Notice tone="warn" icon="alert" role="alert">Una letra admite hasta {limits.maxSections} secciones y {limits.maxOrder} entradas en el orden. Acorta el texto.</Notice>}
        {confirming && <Notice tone="warn" icon="alert" role="alert">Esto reemplaza las {current} secciones actuales. Puedes deshacerlo antes de guardar.</Notice>}
        <Button block disabled={result.length === 0 || tooMany} onClick={() => (current > 0 && !confirming ? setConfirming(true) : onUse(result, entries))}>
          {confirming ? 'Sí, reemplazar' : 'Usar este texto'}
        </Button>
        <Button variant="quiet" block onClick={onClose}>Cancelar</Button>
      </div>
    </Sheet>
  )
}
