import { localStore } from '../calendar/external-store'

/** Si en este dispositivo ya se abrió la guía o se cerró su invitación. */
export const guideSeen = localStore('guide-seen', (raw) => raw === '1', (seen) => (seen ? '1' : null))
