import { useState } from 'react'
import { Button, Icon, Notice, Sheet } from '../ui'
import { ApiError } from '../calendar/api'
import { Address, linkUrl, useDeliver } from '../share/LinkSheets'
import { useProposalActions, useProposalLinks, type ProposalLink } from './proposal-links-api'

/** Hoja del editor: el enlace con el que quien dirige arma la lista sobre el borrador. Fuera de borrador solo sirve para consultar o revocar. */
export function ProposalSheet({ serviceId, draft, onClose }: { serviceId: string; draft: boolean; onClose: () => void }) {
  const links = useProposalLinks(serviceId)
  const actions = useProposalActions(serviceId)
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const hasWorking = (links.data ?? []).some((link) => link.status === 'ACTIVE')

  async function create() {
    setBusy(true); setFailure('')
    try { await actions.create() } catch (caught) {
      setFailure(caught instanceof ApiError && caught.status === 400 ? 'Este servicio ya pasó: no se puede crear un enlace.' : caught instanceof ApiError && caught.code === 'Service published' ? 'El servicio ya se publicó: no se puede crear un enlace.' : 'No se pudo crear el enlace. Inténtalo de nuevo.')
    } finally { setBusy(false) }
  }

  return (
    <Sheet open onClose={onClose} title="Propuesta del director">
      <div className="grid gap-4">
        <p className="m-0 text-[0.9375rem] text-text-2">{draft
          ? 'Comparte un enlace con quien dirige para que arme la lista de cantos. Lo que envía entra directo a este borrador, y con el mismo enlace puede cambiarlo hasta que publiques el servicio.'
          : 'Este servicio ya no está en borrador: con el enlace solo se puede consultar la lista.'}</p>
        {links.isPending && <p role="status" className="m-0 text-text-2">Cargando…</p>}
        {links.isError && <Notice tone="warn" icon="alert" role="alert" title="No se pudieron cargar los enlaces">Revisa tu conexión e inténtalo de nuevo.</Notice>}
        {failure && <Notice tone="warn" icon="alert" role="alert">{failure}</Notice>}
        {links.data?.map((link) => <LinkCard key={link.id} link={link} revoke={actions.revoke} />)}
        {draft && links.data && !hasWorking && <Button block loading={busy} onClick={() => void create()}><Icon name="link" />Crear enlace</Button>}
        <Button variant="quiet" block onClick={onClose}>Cerrar</Button>
      </div>
    </Sheet>
  )
}

function LinkCard({ link, revoke }: { link: ProposalLink; revoke: (id: string) => Promise<unknown> }) {
  const url = link.path ? linkUrl(link.path) : ''
  const [copied, setCopied] = useState(false)
  const deliver = useDeliver(url, () => setCopied(true))
  const [confirming, setConfirming] = useState(false)
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  async function revokeNow() {
    setBusy(true); setFailure('')
    try { await revoke(link.id); setConfirming(false) } catch { setFailure('No se pudo revocar el enlace. Inténtalo de nuevo.') } finally { setBusy(false) }
  }

  return (
    <section aria-label="Enlace del director" className="grid gap-3 rounded-lg border border-line bg-surface p-3">
      {link.status === 'ACTIVE' && url && (
        <>
          <Address url={url} />
          {deliver.failure && <Notice tone="warn" icon="alert" role="alert">{deliver.failure}</Notice>}
          {copied && <p role="status" className="m-0 text-[0.8125rem] font-medium text-accent-soft-text">Enlace copiado</p>}
          {confirming ? (
            <>
              <p className="m-0 text-[0.9375rem]">Quien tenga este enlace dejará de poder ver y cambiar la lista. Lo que ya envió se queda en el servicio.</p>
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
    </section>
  )
}
