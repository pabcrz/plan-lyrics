import { useState, type ReactNode } from 'react'
import { useIsFetching } from '@tanstack/react-query'
import { Link, useParams, useSearchParams } from 'react-router'
import { Button, Field, Icon, Notice, Segmented, TextField, inputClass } from '../ui'
import { ChurchGate, PageHeader, TopBar } from '../calendar/ChurchGate'
import { useClosedDates, useServices } from '../calendar/api'
import { formatDay, monthOf, shiftMonth, todayIn } from '../calendar/dates'
import { compareSlots, type Church, type Service, type Slot } from '../calendar/model'
import { Notes } from '../calendar/PreachingSection'
import { useSetlist, type Entry } from '../setlist/setlist-api'
import { ChordLine, linesOf } from '../lyrics/ChordParts'
import { sectionName } from '../lyrics/lyrics-model'
import { useShownLyrics } from '../lyrics/shown-lyrics'
import { arrange, withOrder, wordsOnly } from '../lyrics/view-prefs'
import { docToPng, docToText, downloadBlob, fileName, periodLabel, praiseTitle, rotaDoc, setlistDoc, type PaperDoc } from './documents'
import { usePreachingDocument, type PreachingDocument } from './share-api'
import { lastDateOf, monthsBetween } from './share-model'
import { DateField } from '../calendar/PickerFields'

const SLOT = { SINGLE: '', MORNING: ' · mañana', AFTERNOON: ' · tarde' } as const

/** Los documentos son claros como impresos, sin importar el tema de la app: colores propios, no los del tema. */
function Paper({ children }: { children: ReactNode }) {
  return (
    <section aria-label="Vista previa del documento" className="print-area grid gap-3 rounded-lg border border-[#d4d4d4] bg-[#ffffff] p-5 text-[#111] print:rounded-none print:border-0 print:p-0">
      {children}
    </section>
  )
}

function PaperHead({ title, meta }: { title: string; meta: string }) {
  return (
    <header>
      <h3 className="m-0 text-2xl leading-tight font-bold">{title}</h3>
      <p className="m-0 text-sm text-[#555]">{meta}</p>
    </header>
  )
}

function ListPaper({ doc, empty }: { doc: PaperDoc; empty: string }) {
  return (
    <Paper>
      <PaperHead title={doc.title} meta={doc.meta} />
      {doc.rows.length === 0 ? <p className="m-0 text-[#555]">{empty}</p> : (
        <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-2">
          {doc.rows.map((row, index) => (
            <div key={index} className="contents">
              <dt className={`font-semibold ${row.muted ? 'text-[#6b6b6b]' : 'text-[#555]'}`}>{row.lead}</dt>
              <dd className={`m-0 ${row.muted ? 'text-[#6b6b6b]' : ''}`}>{row.text}</dd>
            </div>
          ))}
        </dl>
      )}
      {doc.foot && <p className="m-0 mt-2 text-[#555] italic">{doc.foot}</p>}
    </Paper>
  )
}

/** Abre la impresión del navegador con el nombre del documento como título, para que «Guardar como PDF» lo use. */
function printDocument(title: string) {
  const previous = document.title
  document.title = title
  const restore = () => { document.title = previous; window.removeEventListener('afterprint', restore) }
  window.addEventListener('afterprint', restore)
  window.print()
}

const canShareFiles = (file: File) => typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })

/** Marco común: opciones, vista previa y acciones; lo que no es la hoja no se imprime. */
function Frame({ church, title, intro, options, paper, actions }: { church: Church; title: string; intro: string; options: ReactNode; paper: ReactNode; actions: ReactNode }) {
  const fromService = useSearchParams()[0].get('servicio')
  return (
    <div className="mx-auto flex min-h-dvh max-w-[480px] sm:max-w-[720px] flex-col">
      <div className="no-print"><TopBar name={church.name} settings={church.canConfigure} /><PageHeader title={title} back={fromService ? `/servicios/${encodeURIComponent(fromService)}` : '/compartir'} backLabel={fromService ? 'Volver al servicio' : 'Volver a compartir'} /></div>
      <main className="grid flex-1 content-start gap-5 p-4">
        <div className="no-print grid gap-5">
          <p className="m-0 text-text-2">{intro}</p>
          {options}
          <h2 className="m-0 text-sm font-semibold">Vista previa</h2>
        </div>
        {paper}
      </main>
      <div className="no-print sticky bottom-0 grid gap-2 border-t border-line bg-bg px-4 py-3">{actions}</div>
    </div>
  )
}

function useDelivery() {
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(task: () => Promise<void>, error: string) {
    setBusy(true)
    setFailure('')
    try { await task() } catch (caught) {
      // Cerrar el menú de compartir no es un fallo.
      if (!(caught instanceof DOMException && caught.name === 'AbortError')) setFailure(error)
    } finally { setBusy(false) }
  }
  return { failure, busy, run }
}

/** Descargar la imagen o, si el navegador lo permite, compartirla como archivo. */
function ImageActions({ doc, name, ready }: { doc: PaperDoc; name: string; ready: boolean }) {
  const delivery = useDelivery()
  const [copied, setCopied] = useState('')
  const text = docToText(doc)
  return (
    <>
      {delivery.failure && <Notice tone="warn" icon="alert" role="alert">{delivery.failure}</Notice>}
      <Button block disabled={!ready} loading={delivery.busy} onClick={() => void delivery.run(async () => downloadBlob(await docToPng(doc), name), 'No se pudo crear la imagen en este navegador.')}>Descargar imagen</Button>
      <Button variant="quiet" block disabled={!ready || delivery.busy}
        onClick={() => void delivery.run(async () => { await navigator.clipboard.writeText(text); setCopied(text) }, 'No se pudo copiar. Selecciona el texto de la vista previa y cópialo a mano.')}><Icon name="copy" />{copied === text ? 'Texto copiado' : 'Copiar texto'}</Button>
      <Button variant="quiet" block disabled={!ready || delivery.busy}
        onClick={() => void delivery.run(async () => {
          const file = new File([await docToPng(doc)], name, { type: 'image/png' })
          if (!canShareFiles(file)) throw new Error('unsupported')
          await navigator.share({ files: [file], title: doc.title })
        }, 'Este navegador no puede compartir la imagen. Descárgala y compártela desde tus archivos.')}><Icon name="share" />Compartir</Button>
    </>
  )
}

function DateRange({ from, to, onFrom, onTo }: { from: string; to: string; onFrom: (value: string) => void; onTo: (value: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <DateField label="Desde" value={from} onChange={onFrom} />
      <DateField label="Hasta" value={to} onChange={onTo} error={from > to ? 'Debe ser posterior a «Desde».' : undefined} />
    </div>
  )
}

function LoadState({ loading, error }: { loading: boolean; error: boolean }) {
  if (error) return <Notice tone="warn" icon="alert" role="alert" title="No se pudieron cargar los datos">Revisa tu conexión e inténtalo de nuevo.</Notice>
  return loading ? <p role="status" className="m-0 text-text-2">Cargando…</p> : null
}

// ---------- Setlist: en imagen o en PDF con las letras ----------

type SetlistBody = (props: { church: Church; service: Service; select: ReactNode }) => ReactNode

/** Elige el servicio (el próximo por omisión) y deja el documento a `Body`. */
function SetlistPick({ church, title, intro, action, Body }: { church: Church; title: string; intro: string; action: string; Body: SetlistBody }) {
  const today = todayIn()
  const base = monthOf(today)
  const { services, loading, error } = useServices([shiftMonth(base, -1), base, shiftMonth(base, 1), shiftMonth(base, 2)])
  // Desde la pantalla de un servicio llega `?servicio=<id>`: ese servicio queda elegido.
  const [pick, setPick] = useState(useSearchParams()[0].get('servicio') ?? '')
  const options = services.filter((service) => service.status !== 'CANCELLED').sort((a, b) => a.date.localeCompare(b.date) || compareSlots(a.slot, b.slot))
  const chosen = options.find((service) => service.id === pick) ?? options.find((service) => service.date >= today) ?? options.at(-1)
  const select = (
    <Field label="Servicio" error={!loading && !error && options.length === 0 ? 'No hay servicios recientes ni próximos.' : undefined}>
      {(control) => (
        <select {...control} className={inputClass} value={chosen?.id ?? ''} onChange={(event) => setPick(event.target.value)} disabled={options.length === 0}>
          {options.map((service) => <option key={service.id} value={service.id}>{formatDay(service.date)}{SLOT[service.slot]} · {service.title}</option>)}
        </select>
      )}
    </Field>
  )
  if (!chosen) return <Frame church={church} title={title} intro={intro} options={<>{select}<LoadState loading={loading} error={Boolean(error)} /></>} paper={null} actions={<Button block disabled>{action}</Button>} />
  return <Body key={chosen.id} church={church} service={chosen} select={select} />
}

const IMAGE_INTRO = 'Una imagen con la fecha, quién dirige y las canciones numeradas, cada una con su autor entre paréntesis.'
const SetlistImage = ({ church }: { church: Church }) => <SetlistPick church={church} title="Alabanza en imagen" intro={IMAGE_INTRO} action="Descargar imagen" Body={SetlistFor} />

function SetlistFor({ church, service, select }: { church: Church; service: Service; select: ReactNode }) {
  const setlist = useSetlist(service.id)
  const doc = setlistDoc({ church: church.name, service, entries: setlist.data?.entries ?? [], director: service.director?.name })
  const name = fileName('alabanza', `${service.date}${SLOT[service.slot].replace(' · ', '-')}`)
  const ready = doc.rows.length > 0
  return (
    <Frame church={church} title="Alabanza en imagen" intro={IMAGE_INTRO}
      options={<>{select}<LoadState loading={setlist.isPending} error={setlist.isError} />
        {setlist.data && !ready && <Notice tone="warn" icon="alert" title="Este servicio aún no tiene canciones">Prepara el setlist para poder compartirlo en imagen.</Notice>}</>}
      paper={setlist.data ? <ListPaper doc={doc} empty="Sin canciones." /> : null}
      actions={<ImageActions doc={doc} name={name} ready={ready} />} />
  )
}

const LYRICS_INTRO = 'Las letras del servicio en su orden y en el tono del servicio, para imprimir: solo la letra o con los acordes.'
const SetlistLyrics = ({ church }: { church: Church }) => <SetlistPick church={church} title="Alabanza en PDF" intro={LYRICS_INTRO} action="Descargar PDF" Body={LyricsFor} />

function LyricsFor({ church, service, select }: { church: Church; service: Service; select: ReactNode }) {
  const setlist = useSetlist(service.id)
  const [mode, setMode] = useState<'words' | 'chords'>('words')
  // Se imprime solo con todas las letras ya cargadas.
  const loadingLyrics = useIsFetching({ queryKey: ['lyrics'] }) > 0
  const entries = setlist.data?.entries ?? []
  const ready = entries.some((entry) => entry.song) && !loadingLyrics
  const title = praiseTitle(service)
  return (
    <Frame church={church} title="Alabanza en PDF" intro={LYRICS_INTRO}
      options={<>{select}
        <Segmented label="Contenido" value={mode} onChange={setMode} options={[{ value: 'words', label: 'Solo letra' }, { value: 'chords', label: 'Con acordes' }]} />
        <LoadState loading={setlist.isPending} error={setlist.isError} />
        {setlist.data && !entries.some((entry) => entry.song) && <Notice tone="warn" icon="alert" title="Este servicio aún no tiene canciones">Prepara el setlist para poder imprimirlo.</Notice>}</>}
      paper={setlist.data ? (
        <Paper>
          <PaperHead title={title} meta={`${church.name}${service.director ? ` · Dirige: ${service.director.name}` : ''}`} />
          {entries.map((entry) => entry.song
            ? <PrintSong key={entry.id} entry={entry} chords={mode === 'chords'} />
            : <p key={entry.id} className="m-0 border-y border-[#d4d4d4] py-1 text-center text-sm font-semibold text-[#555]">{entry.moment}</p>)}
        </Paper>
      ) : null}
      actions={<>
        <Button block disabled={!ready} onClick={() => printDocument(`${title}${mode === 'chords' ? ' (acordes)' : ''}`)}>Descargar PDF</Button>
        <p className="m-0 text-center text-[0.8125rem] text-text-3">Se abre la impresión del navegador: elige «Guardar como PDF».</p>
      </>} />
  )
}

/** Un canto como en el modo en vivo (tono y orden del servicio), con los colores fijos de la hoja. */
function PrintSong({ entry, chords }: { entry: Entry; chords: boolean }) {
  const song = entry.song!
  const { query, stored, lyrics } = useShownLyrics(song.id, entry.key ?? undefined)
  const key = entry.key ?? stored?.key
  return (
    <article aria-label={song.title} className="grid gap-2 pt-2 [--lyrics-scale:0.94]">
      <header className="break-after-avoid">
        <h4 className="m-0 text-lg font-bold">{song.title}{key && <span className="ml-2 text-sm font-medium text-[#555]">Tono {key}</span>}</h4>
        {song.author && <p className="m-0 text-[0.8125rem] text-[#555]">{song.author}</p>}
      </header>
      {!stored && <p className="m-0 text-sm text-[#555]">{query.isError ? 'No se pudo cargar la letra.' : 'Cargando la letra…'}</p>}
      {lyrics && lyrics.sections.length === 0 && <p className="m-0 text-sm text-[#555]">Este canto todavía no tiene letra.</p>}
      {lyrics && arrange(withOrder(lyrics, entry.order), false).map(({ section, times }, index) => (
        <div key={index} className="break-inside-avoid">
          <p className="m-0 text-[0.8125rem] font-semibold text-[#555]">{sectionName(section)}{times > 1 && <span className="ml-1.5">×{times}</span>}</p>
          {chords && section.chordPro
            ? <div className="grid gap-1">{linesOf(section).map((line, at) => <ChordLine key={at} line={line} chordClass="text-[#111] font-bold" />)}</div>
            : <p className="m-0 leading-[1.6] whitespace-pre-line [overflow-wrap:anywhere]">{wordsOnly(section)}</p>}
        </div>
      ))}
    </article>
  )
}

// ---------- Lista mensual de dirección ----------

function Rota({ church }: { church: Church }) {
  const today = todayIn()
  const [format, setFormat] = useState<'img' | 'pdf'>('img')
  const [from, setFrom] = useState(`${monthOf(today)}-01`)
  const [to, setTo] = useState(lastDateOf(monthOf(today)))
  const [message, setMessage] = useState('')
  const months = monthsBetween(from, to)
  const { services, loading, error } = useServices(months)
  const closed = useClosedDates(months)
  const doc = rotaDoc({ from, to, services, closed: closed.closed, message })
  const reversed = from > to
  const name = fileName('rol-alabanza', from.slice(0, 7))
  const ready = !reversed && doc.rows.length > 0 && !loading && !closed.loading
  return (
    <Frame church={church} title="Lista mensual de dirección" intro="Un documento con el título «Rol alabanza», el mes y quién dirige cada fecha."
      options={<>
        <Segmented label="Formato" value={format} onChange={setFormat} options={[{ value: 'img', label: 'Imagen' }, { value: 'pdf', label: 'PDF' }]} />
        <DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />
        <TextField label="Mensaje o versículo al pie (opcional)" value={message} maxLength={200} onChange={(event) => setMessage(event.target.value)} autoComplete="off" />
        <LoadState loading={loading || closed.loading} error={Boolean(error || closed.error)} />
        {!ready && !loading && !closed.loading && !reversed && !error && <Notice tone="warn" icon="alert" title="No hay fechas en este rango">Elige otro rango.</Notice>}
      </>}
      paper={<ListPaper doc={doc} empty="No hay fechas en este rango." />}
      actions={<>
        {format === 'img' ? <ImageActions doc={doc} name={name} ready={ready} /> : (
          <>
            <Button block disabled={!ready} onClick={() => printDocument(`Rol alabanza ${periodLabel(from, to)}`)}>Descargar PDF</Button>
            <p className="m-0 text-center text-[0.8125rem] text-text-3">Se abre la impresión del navegador: elige «Guardar como PDF».</p>
          </>
        )}
      </>} />
  )
}

// ---------- PDF de predicaciones ----------

function PreachingPdf({ church }: { church: Church }) {
  const today = todayIn()
  const [from, setFrom] = useState(`${monthOf(today)}-01`)
  const [to, setTo] = useState(lastDateOf(monthOf(today)))
  const data = usePreachingDocument(from, to, church.usesPreaching)
  type Row = { kind: 'service'; date: string; order: Slot; item: PreachingDocument['services'][number] } | { kind: 'closed'; date: string; order: Slot; closed: PreachingDocument['closedDates'][number] }
  const rows: Row[] = data.data
    ? [...data.data.services.map((item): Row => ({ kind: 'service', date: item.date, order: item.slot, item })), ...data.data.closedDates.map((closed): Row => ({ kind: 'closed', date: closed.date, order: 'SINGLE' as const, closed }))]
      .sort((a, b) => a.date.localeCompare(b.date) || compareSlots(a.order, b.order))
    : []
  const ready = from <= to && rows.length > 0
  return (
    <Frame church={church} title="PDF de predicaciones" intro="Para entregarlo en papel: fechas, a quién le toca, tema, citas y puntos a considerar."
      options={<>
        {!church.usesPreaching ? <Notice tone="warn" icon="alert" title="Tu iglesia no usa la predicación">Actívala en Ajustes para generar este documento.</Notice> : <DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />}
        <LoadState loading={data.isPending && church.usesPreaching && from <= to} error={data.isError} />
        {data.data && rows.length === 0 && <Notice tone="warn" icon="alert" title="No hay predicaciones en estas fechas">Elige otro rango.</Notice>}
      </>}
      paper={data.data ? (
        <Paper>
          <PaperHead title="Predicaciones" meta={`${data.data.church} · ${periodLabel(from, to)}`} />
          {rows.length > 0 && (
            <table className="w-full border-collapse text-left text-[0.9375rem]">
              <thead><tr className="border-b border-[#bdbdbd] text-[0.8125rem] text-[#555]"><th className="py-1.5 pr-2 font-semibold">Fecha</th><th className="py-1.5 pr-2 font-semibold">Predica</th><th className="py-1.5 font-semibold">Tema y citas</th></tr></thead>
              <tbody>
                {rows.map((row) => row.kind === 'service' ? (
                  <tr key={`${row.date}-${row.order}`} className="break-inside-avoid border-b border-[#e5e5e5] align-top">
                    <td className="py-2 pr-2 font-semibold whitespace-nowrap">{formatDay(row.date)}{SLOT[row.item.slot]}</td>
                    <td className="py-2 pr-2">{row.item.preacher ?? '—'}</td>
                    <td className="py-2">
                      {row.item.topic && <b className="block">{row.item.topic}</b>}
                      {row.item.passages.length > 0 && <span className="block text-[0.8125rem] text-[#555]">{row.item.passages.join(' · ')}</span>}
                      {row.item.notes && <div className="mt-1"><Notes notes={row.item.notes} /></div>}
                    </td>
                  </tr>
                ) : (
                  <tr key={`closed-${row.date}`} className="border-b border-[#e5e5e5] text-[#6b6b6b]">
                    <td className="py-2 pr-2 font-semibold whitespace-nowrap">{formatDay(row.date)}</td>
                    <td className="py-2" colSpan={2}>No hay culto{row.closed.reason ? ` · ${row.closed.reason}` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Paper>
      ) : null}
      actions={<>
        <Button block disabled={!ready} onClick={() => printDocument(`Predicaciones ${periodLabel(from, to)}`)}>Descargar PDF</Button>
        <p className="m-0 text-center text-[0.8125rem] text-text-3">Se abre la impresión del navegador: elige «Guardar como PDF».</p>
      </>} />
  )
}

const kinds = { imagen: SetlistImage, letras: SetlistLyrics, rol: Rota, predicaciones: PreachingPdf } as const

/** `/compartir/documento/:kind`: imagen del setlist, setlist en PDF con letras, lista mensual de dirección o PDF de predicaciones. */
export function DocumentPage() {
  const { kind = '' } = useParams()
  const Screen = kind in kinds ? kinds[kind as keyof typeof kinds] : null
  return (
    <ChurchGate>
      {(church) => !church.canEdit ? (
        <main className="mx-auto max-w-[480px] sm:max-w-[720px]"><TopBar name={church.name} /><PageHeader title="Compartir" back="/compartir" backLabel="Volver a compartir" />
          <div className="p-4"><Notice title="Solo para quien edita">Crear documentos para compartir requiere administrar o editar servicios en tu iglesia.</Notice></div></main>
      ) : Screen ? <Screen church={church} /> : (
        <main className="mx-auto max-w-[480px] sm:max-w-[720px]"><TopBar name={church.name} /><PageHeader title="Compartir" back="/compartir" backLabel="Volver a compartir" />
          <div className="grid gap-3 p-4"><Notice title="No existe ese documento">Elige uno desde Compartir.</Notice><Link to="/compartir" className="text-accent">Volver a compartir</Link></div></main>
      )}
    </ChurchGate>
  )
}
