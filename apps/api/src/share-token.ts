import { createHash, createHmac, randomBytes } from 'node:crypto'

/**
 * Link tokens. The database stores a random `nonce` and the SHA-256 hash of the token, never the token. The token
 * is the HMAC of the nonce under a server secret (`SHARE_LINK_SECRET`), so people who manage links can copy an
 * existing link again, while a copy of the database alone reveals no usable link. Links are looked up by that hash:
 * rotating the secret does NOT invalidate them (copying one again would then give an address that does not open); to turn a link off, revoke it.
 */

const SECRET_MIN = 32
// 12 URL-safe characters = 72 bits: short enough to type or read aloud, far beyond what the public route's rate limit lets anyone guess.
const TOKEN_LENGTH = 12
const SHAPE = new RegExp(`^[A-Za-z0-9_-]{${TOKEN_LENGTH}}$`)

export const secretIsUsable = (secret: string | undefined): secret is string => typeof secret === 'string' && secret.length >= SECRET_MIN
export const newNonce = () => randomBytes(16).toString('base64url')
/** The first 12 URL-safe characters of the HMAC of the nonce. */
export const tokenFor = (secret: string, nonce: string) => createHmac('sha256', secret).update(`share-link:${nonce}`).digest('base64url').slice(0, TOKEN_LENGTH)
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')
/** Cheap check before touching the database: anything else cannot be a token. */
export const isTokenShape = (value: string) => SHAPE.test(value)
