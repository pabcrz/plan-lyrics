import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Button, Icon, Notice, Switch, Toast, type IconName } from '../ui'
import { ChurchGate, PageHeader, TopBar } from '../calendar/ChurchGate'
import { ApiError, useSaveChurch } from '../calendar/api'
import type { Church } from '../calendar/model'
import { ChurchSongs } from './ChurchSongsPage'
import { LinkSheet } from './LinkSheets'
import { useShareLinks } from './share-api'
import { LINK_DAYS, customContents, expiryNote, scopeLabel, versionLabel, type ShareLink } from './share-model'

export function SharePage() {
  return <ChurchGate>{(church) => (church.canEdit ? <Home church={church} /> : <ReadOnly church={church} />)}</ChurchGate>
}

function ReadOnly({ church }: { church: Church }) {
  return (
    <main className="mx-auto max-w-[480px] sm:max-w-[720px]">
      <TopBar name={church.name} />
      <PageHeader title="Compartir" />
      <div className="p-4"><Notice title="Solo para quien edita">Crear y gestionar lo que se comparte requiere administrar o editar servicios en tu iglesia.</Notice></div>
    </main>
  )
}

function Pill({ active }: { active: boolean }) {
  return active
    ? <span className="inline-flex min-h-7 items-center gap-1 rounded-full border border-pub-bd bg-pub-bg py-0 pr-3 pl-2 text-[0.8125rem] font-medium text-pub-fg"><Icon name="check" width={14} height={14} />Activo</span>
    : <span className="inline-flex min-h-7 items-center gap-1 rounded-full border border-line-strong bg-surface-2 py-0 pr-3 pl-2 text-[0.8125rem] font-medium text-text-2"><Icon name="lock" width={14} height={14} />Desactivado</span>
}

function LinkRow({ link, onOpen }: { link: ShareLink; onOpen: () => void }) {
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex min-h-16 w-full cursor-pointer items-center gap-3 border-0 bg-transparent px-4 py-2 text-left hover:bg-surface-2">
        <span className="flex-1 font-semibold">{versionLabel[link.version]} · {scopeLabel(link.scope)}<small className="block font-normal text-text-3">{link.version === 'CUSTOM' && <span className="block first-letter:uppercase">{customContents(link.blocks)}</span>}{expiryNote(link)}</small></span>
        <Pill active={link.status === 'ACTIVE'} />
      </button>
    </li>
  )
}

function LinkList({ links, onOpen }: { links: ShareLink[]; onOpen: (id: string) => void }) {
  return <ul className="m-0 grid list-none divide-y divide-line overflow-hidden rounded-lg bg-surface p-0">{links.map((link) => <LinkRow key={link.id} link={link} onOpen={() => onOpen(link.id)} />)}</ul>
}

function CreateRow({ icon, title, hint, to }: { icon: IconName; title: string; hint: string; to: string }) {
  const navigate = useNavigate()
  return (
    <button type="button" onClick={() => void navigate(to)} className="flex min-h-16 w-full cursor-pointer items-center gap-3 border-0 bg-transparent px-4 py-2 text-left hover:bg-surface-2">
      <span className="grid size-11 flex-none place-items-center rounded-full bg-accent-soft text-accent-soft-text"><Icon name={icon} /></span>
      <span className="flex-1 font-semibold">{title}<small className="block font-normal text-text-3">{hint}</small></span>
      <Icon name="right" />
    </button>
  )
}

/** Lo que el enlace de alabanza enseña a la congregación; mostrar predicador y tema es un ajuste de la iglesia. */
function Congregation({ church, onDone }: { church: Church; onDone: (message: string) => void }) {
  const save = useSaveChurch()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  async function change(on: boolean) {
    setBusy(true)
    setFailure('')
    try {
      await save({ name: church.name, sundayDouble: church.sundayDouble, usesPreaching: church.usesPreaching, days: church.days, congregationShowsPreacher: on })
      onDone(on ? 'Los congregantes verán predicador y tema' : 'Los congregantes ya no ven predicador ni tema')
    } catch (error) {
      setFailure(error instanceof ApiError && error.status === 403 ? 'Solo quien administra la iglesia puede cambiarlo.' : 'No se pudo guardar el cambio. Inténtalo de nuevo.')
    } finally { setBusy(false) }
  }
  return (
    <section aria-labelledby="congregantes" className="grid gap-2">
      <h2 id="congregantes" className="m-0 font-display text-xl font-extrabold">Qué ve la congregación</h2>
      {church.usesPreaching ? (
        <div className="rounded-lg bg-surface p-4">
          <Switch checked={church.congregationShowsPreacher} onCheckedChange={(on) => void change(on)} disabled={busy || !church.canConfigure}
            label="Mostrar predicador y tema" description="Sin notas ni citas. Nunca muestra directores, equipos ni listas de personas." />
          {!church.canConfigure && <p className="m-0 mt-2 text-[0.8125rem] text-text-3">Solo quien administra la iglesia puede cambiarlo.</p>}
        </div>
      ) : (
        <p className="m-0 text-[0.8125rem] text-text-3">Tu iglesia no usa la predicación, así que el enlace de alabanza solo muestra los cantos.</p>
      )}
      {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}
    </section>
  )
}

function Home({ church }: { church: Church }) {
  const links = useShareLinks(true)
  const [openId, setOpenId] = useState<string | null>(null)
  const [toast, setToast] = useState('')
  // La hoja lee el enlace de la lista viva: tras revocar o reactivar muestra siempre lo que dice el servidor.
  const active = links.data?.filter((link) => link.status === 'ACTIVE') ?? []
  const older = links.data?.filter((link) => link.status !== 'ACTIVE') ?? []
  const open = links.data?.find((link) => link.id === openId) ?? null
  return (
    <div className="mx-auto flex min-h-dvh max-w-[480px] sm:max-w-[720px] flex-col">
      <TopBar name={church.name} settings={church.canConfigure} />
      <PageHeader title="Compartir" backLabel="Cerrar y volver al calendario" />
      <main className="grid flex-1 content-start gap-5 p-4">
        <p className="m-0 text-text-2">Quien lo recibe no necesita una cuenta. Elige qué compartir.</p>
        <section aria-labelledby="nuevo" className="grid gap-2">
          <h2 id="nuevo" className="m-0 font-display text-xl font-extrabold">Enlaces</h2>
          <div className="grid divide-y divide-line overflow-hidden rounded-lg bg-surface">
            <CreateRow icon="music" title="Alabanza" hint="Para la congregación: los cantos con su letra." to="/compartir/enlace?para=alabanza" />
            {church.usesPreaching && <CreateRow icon="doc" title="Predicaciones" hint="Para quienes predican: tema, citas y notas por fecha." to="/compartir/enlace?para=predicaciones" />}
            <CreateRow icon="users" title="Ministerio" hint="Para pastores y líderes: el rol de quién dirige y predica por fecha." to="/compartir/enlace?para=ministerio" />
            <CreateRow icon="settings" title="Personalizado" hint="Para una excepción: eliges qué incluir." to="/compartir/enlace?para=personalizado" />
          </div>
        </section>
        <ChurchSongs church={church} onDone={setToast} />
        <section aria-labelledby="crear" className="grid gap-2">
          <h2 id="crear" className="m-0 font-display text-xl font-extrabold">Imágenes y PDF</h2>
          <div className="grid divide-y divide-line overflow-hidden rounded-lg bg-surface">
          <CreateRow icon="image" title="Alabanza en imagen" hint="La fecha, quién dirige y las canciones numeradas, con su autor." to="/compartir/documento/imagen" />
          <CreateRow icon="doc" title="Alabanza en PDF" hint="Las letras del servicio, solo letra o con acordes. Para imprimir." to="/compartir/documento/letras" />
          <CreateRow icon="mic" title="Lista mensual de dirección" hint="«Rol alabanza» del mes, en imagen o PDF." to="/compartir/documento/rol" />
          {church.usesPreaching && <CreateRow icon="doc" title="PDF de predicaciones" hint="Fechas, quién predica, tema, citas y puntos. Para imprimir." to="/compartir/documento/predicaciones" />}
          </div>
        </section>
        <section aria-labelledby="enlaces" className="grid gap-2">
          <h2 id="enlaces" className="m-0 font-display text-xl font-extrabold">Enlaces activos</h2>
          {links.isPending && <p role="status" className="m-0 text-text-2">Cargando enlaces…</p>}
          {links.isError && (
            <>
              <Notice tone="warn" icon="alert" role="alert" title="No se pudieron cargar los enlaces">Revisa tu conexión e inténtalo de nuevo.</Notice>
              <Button variant="quiet" onClick={() => void links.refetch()}>Reintentar</Button>
            </>
          )}
          {links.data?.length === 0 && <p className="m-0 text-text-2">Aún no hay enlaces. Los que crees aparecerán aquí.</p>}
          {active.length > 0 ? <LinkList links={active} onOpen={setOpenId} /> : older.length > 0 && <p className="m-0 text-text-2">No hay enlaces activos.</p>}
          <p className="m-0 text-[0.8125rem] text-text-3">El de un servicio vence {LINK_DAYS.service} días después; el de varias fechas, {LINK_DAYS.range} días después de la última. Puedes revocarlos cuando quieras.</p>
          {older.length > 0 && (
            <details className="group">
              <summary className="flex min-h-touch cursor-pointer list-none items-center gap-3 font-semibold [&::-webkit-details-marker]:hidden">
                <span className="flex-1">Anteriores ({older.length})</span>
                <Icon name="down" className="flex-none text-text-3 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
              </summary>
              <LinkList links={older} onOpen={setOpenId} />
              <p className="mt-2 mb-0 text-[0.8125rem] text-text-3">Los que vencieron o revocaste en los últimos 30 días.</p>
            </details>
          )}
        </section>
        <Congregation church={church} onDone={setToast} />
      </main>
      {toast !== '' && <div className="px-4 pb-4"><Toast message={toast} onDismiss={() => setToast('')} /></div>}
      <LinkSheet link={open} onClose={() => setOpenId(null)} onDone={setToast} />
    </div>
  )
}
