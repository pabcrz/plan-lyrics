import { useState } from 'react'
import { Button, Icon, Notice, Sheet } from '../ui'
import { ApiError } from '../calendar/api'
import { Address, linkUrl, useDeliver } from '../share/LinkSheets'
import { shortDate } from './proposal-api'
import { useProposalActions, useProposalLinks, type ProposalLink } from './proposal-links-api'

/** Hoja del editor: el enlace para el director y la propuesta que envió, para ajustarla y aceptarla. */
export function ProposalSheet({ serviceId, onClose }: { serviceId: string; onClose: () => void }) {
  const links = useProposalLinks(serviceId)
  const actions = useProposalActions(serviceId)
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const hasWorking = (links.data ?? []).some((link) => link.status === 'ACTIVE')

  async function create() {
    setBusy(true); setFailure('')
    try { await actions.create() } catch (caught) {
      setFailure(caught instanceof ApiError && caught.status === 400 ? 'Este servicio ya pasó: no se puede crear un enlace.' : 'No se pudo crear el enlace. Inténtalo de nuevo.')
    } finally { setBusy(false) }
  }

  return (
    <Sheet open onClose={onClose} title="Propuesta del director">
      <div className="grid gap-4">
        <p className="m-0 text-[0.9375rem] text-text-2">Comparte un enlace con quien dirige para que proponga los cantos de este servicio, viendo cuáles están disponibles. Nada llega al setlist hasta que aceptes la propuesta.</p>
        {links.isPending && <p role="status" className="m-0 text-text-2">Cargando…</p>}
        {links.isError && <Notice tone="warn" icon="alert" role="alert" title="No se pudieron cargar los enlaces">Revisa tu conexión e inténtalo de nuevo.</Notice>}
        {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}
        {links.data?.map((link) => <LinkCard key={`${link.id}.${link.proposal?.sentAt ?? ''}`} link={link} serviceId={serviceId} revoke={actions.revoke} accept={actions.accept} />)}
        {links.data && !hasWorking && <Button block loading={busy} onClick={() => void create()}><Icon name="link" />Crear enlace</Button>}
        <Button variant="quiet" block onClick={onClose}>Cerrar</Button>
      </div>
    </Sheet>
  )
}

function LinkCard({ link, revoke, accept }: { link: ProposalLink; serviceId: string; revoke: (id: string) => Promise<unknown>; accept: (id: string, songIds: string[], sentAt: string) => Promise<unknown> }) {
  const url = link.path ? linkUrl(link.path) : ''
  const [copied, setCopied] = useState(false)
  const deliver = useDeliver(url, () => setCopied(true))
  const [confirming, setConfirming] = useState(false)
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const proposal = link.proposal
  const original = proposal?.songs ?? []
  const [songs, setSongs] = useState(original)
  const move = (index: number, by: number) => setSongs((current) => { const next = [...current]; [next[index], next[index + by]] = [next[index + by]!, next[index]!]; return next })

  async function run(action: () => Promise<unknown>, onError: (caught: unknown) => string) {
    setBusy(true); setFailure('')
    try { await action(); return true } catch (caught) { setFailure(onError(caught)); return false } finally { setBusy(false) }
  }
  const revokeNow = async () => { if (await run(() => revoke(link.id), () => 'No se pudo revocar el enlace. Inténtalo de nuevo.')) setConfirming(false) }
  const acceptNow = () => run(() => accept(link.id, songs.map((song) => song.id), proposal!.sentAt), (caught) => {
    if (caught instanceof ApiError && caught.status === 409 && caught.code === 'Song rules') {
      const titles = new Map(original.map((song) => [song.id, song.title]))
      return `Algunos cantos chocan con la regla de repetición: ${caught.blocked.map((item) => `${titles.get(item.songId) ?? 'Un canto'} (se cantó el ${shortDate(item.date)})`).join(', ')}. Quítalos y acepta de nuevo.`
    }
    if (caught instanceof ApiError && caught.status === 409) return caught.code === 'Setlist full' ? 'El setlist no tiene espacio para estos cantos.' : caught.code === 'Proposal changed' ? 'El director envió otra propuesta mientras la revisabas. Ya se muestra la nueva.' : 'Esta propuesta ya no se puede aceptar.'
    return 'No se pudo aceptar la propuesta. Inténtalo de nuevo.'
  })

  return (
    <section aria-label="Enlace del director" className="grid gap-3 rounded-lg border border-line bg-surface p-3">
      {link.status === 'ACTIVE' && url && (
        <>
          <Address url={url} />
          {deliver.failure && <Notice tone="warn" icon="alert" role="alert">{deliver.failure}</Notice>}
          {copied && <p role="status" className="m-0 text-[0.8125rem] font-medium text-accent-soft-text">Enlace copiado</p>}
          {confirming ? (
            <>
              <p className="m-0 text-[0.9375rem]">Quien tenga este enlace dejará de poder proponer cantos. Lo que ya envió se conserva.</p>
              <Button block loading={busy} onClick={() => void revokeNow()}>Revocar enlace</Button>
              <Button variant="quiet" block onClick={() => setConfirming(false)}>No revocar</Button>
            </>
          ) : (
            <>
              <Button block onClick={() => void deliver.copy()}><Icon name="copy" />Copiar enlace</Button>
              <Button variant="quiet" block onClick={() => setConfirming(true)}>Revocar enlace</Button>
            </>
          )}
        </>
      )}
      {link.status !== 'ACTIVE' && <p className="m-0 text-[0.9375rem] text-text-2">{link.status === 'REVOKED' ? 'Enlace revocado.' : 'Enlace vencido.'}</p>}
      {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}

      {proposal?.state === 'ACCEPTED' && <Notice icon="check" title="Propuesta aceptada">Los cantos ya están en el setlist del servicio.</Notice>}
      {proposal?.state === 'SENT' && (
        <div className="grid gap-2">
          <h3 className="m-0 text-base font-bold">Propuesta del director</h3>
          {proposal.missing > 0 && <Notice tone="warn" icon="alert">{proposal.missing === 1 ? '1 canto de la propuesta ya no existe en la biblioteca.' : `${proposal.missing} cantos de la propuesta ya no existen en la biblioteca.`}</Notice>}
          <ol aria-label="Propuesta recibida" className="m-0 grid list-none gap-2 p-0">
            {songs.map((song, index) => (
              <li key={song.id} className="flex items-center gap-2 rounded-lg border border-line p-2 pl-3">
                <span className="w-5 text-[0.8125rem] text-text-3 tabular-nums">{index + 1}</span>
                <span className="min-w-0 flex-1"><b className="block [overflow-wrap:anywhere]">{song.title}</b>{song.author && <span className="block text-[0.8125rem] text-text-2">{song.author}</span>}</span>
                <Button variant="quiet" icon aria-label={`Subir ${song.title}`} disabled={index === 0} onClick={() => move(index, -1)}><Icon name="down" className="rotate-180" /></Button>
                <Button variant="quiet" icon aria-label={`Bajar ${song.title}`} disabled={index === songs.length - 1} onClick={() => move(index, 1)}><Icon name="down" /></Button>
                <Button variant="quiet" icon aria-label={`Quitar ${song.title}`} onClick={() => setSongs((current) => current.filter((other) => other.id !== song.id))}><Icon name="x" /></Button>
              </li>
            ))}
          </ol>
          <Button block loading={busy} onClick={() => void acceptNow()}>Aceptar propuesta</Button>
        </div>
      )}
    </section>
  )
}
