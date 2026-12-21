import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

/** A becenév hossza (karakterben) a rangsorban és a belépéskor. */
export const NICKNAME_MIN = 3
export const NICKNAME_MAX = 16

/** Betű, szám, szóköz, aláhúzás, kötőjel, pont – és legalább egy betű vagy szám. */
const NICKNAME_ALLOWED = /^[\p{L}\p{M}\p{N} _.-]+$/u
const NICKNAME_HAS_CONTENT = /[\p{L}\p{N}]/u

/**
 * Beírt becenévből tárolható becenév: NFC-re hozva, a széleken levágva, a belső szóközöket
 * összevonva. Ha nem felel meg a szabályoknak (hossz, karakterek), null.
 */
export function normalizeNickname(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const cleaned = raw.normalize('NFC').replace(/\s+/g, ' ').trim()
  const length = Array.from(cleaned).length
  if (length < NICKNAME_MIN || length > NICKNAME_MAX) return null
  if (!NICKNAME_ALLOWED.test(cleaned) || !NICKNAME_HAS_CONTENT.test(cleaned)) return null
  return cleaned
}

/** A becenév kulcsa a tárolóban: kisbetűs, így a „Mazli” és a „mazli” ugyanaz a játékos. */
export function nicknameKey(nickname: string): string {
  return encodeURIComponent(nickname.toLowerCase())
}

export function isValidPin(raw: unknown): raw is string {
  return typeof raw === 'string' && /^\d{4}$/.test(raw)
}

export interface PinHash {
  salt: string
  hash: string
}

function derive(pin: string, salt: Buffer, pepper: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(`${pin}${pepper}`, salt, 32, (error, key) => (error ? reject(error) : resolve(key)))
  })
}

/**
 * A PIN-ből sózott scrypt-hash. A `pepper` egy titok a szerver környezeti változójából
 * (PIN_PEPPER): ha a tároló tartalma kiszivárogna, nélküle a PIN-ek nem próbálgathatók végig.
 */
export async function hashPin(pin: string, pepper: string): Promise<PinHash> {
  const salt = randomBytes(16)
  const key = await derive(pin, salt, pepper)
  return { salt: salt.toString('base64'), hash: key.toString('base64') }
}

export async function verifyPin(pin: string, stored: PinHash, pepper: string): Promise<boolean> {
  const expected = Buffer.from(stored.hash, 'base64')
  const actual = await derive(pin, Buffer.from(stored.salt, 'base64'), pepper)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

/** Új munkamenet-token: a játékos böngészője tárolja, a szerver csak a hash-ét. */
export function newToken(): string {
  return randomBytes(24).toString('base64url')
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}
