import type { SaveData } from '../state/progress'
import type { Settings } from '../state/settings'
import type { CloudSession } from '../state/storage'

/** A szerver hibakódjai, és a böngésző oldali „nem értem el a szervert”. */
export type CloudError =
  | 'taken'
  | 'nickname'
  | 'pin'
  | 'unauthorized'
  | 'locked'
  | 'network'
  | 'server'

export type CloudResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: CloudError; /** Zárolásnál ennyi másodperc múlva lehet újra. */ retryAfter?: number }

export interface AccountData {
  nickname: string
  token: string
  save: SaveData
  /** A szerveren tárolt beállítások; null, ha még nem volt mentve. */
  settings: Settings | null
}

export interface SyncData {
  save: SaveData
  settings: Settings | null
}

export interface RankedEntry {
  rank: number
  nickname: string
  points: number
  ornaments: number
}

export interface LeaderboardData {
  entries: RankedEntry[]
  total: number
  me: RankedEntry | null
}

const KNOWN_ERRORS: readonly CloudError[] = ['taken', 'nickname', 'pin', 'unauthorized', 'locked']

async function request<T>(path: string, init?: RequestInit): Promise<CloudResult<T>> {
  let response: Response
  try {
    response = await fetch(`/api/${path}`, init)
  } catch {
    return { ok: false, error: 'network' }
  }
  const body: unknown = await response.json().catch(() => null)
  if (response.ok && body !== null) return { ok: true, data: body as T }

  const record = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>
  const code = KNOWN_ERRORS.find((known) => known === record.error) ?? 'server'
  const retryAfter = typeof record.retryAfter === 'number' ? record.retryAfter : undefined
  return { ok: false, error: code, ...(retryAfter !== undefined ? { retryAfter } : {}) }
}

const post = <T>(path: string, body: unknown) =>
  request<T>(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

/** Új szerveres mentés becenévvel és PIN-nel; az eszköz eddigi eredménye is felkerül. */
export function register(nickname: string, pin: string, save: SaveData, settings: Settings) {
  return post<AccountData>('register', { nickname, pin, save, settings })
}

/** Belépés; az eszköz eredménye összefésülődik a szerveren lévővel. */
export function login(nickname: string, pin: string, save: SaveData, settings: Settings) {
  return post<AccountData>('login', { nickname, pin, save, settings })
}

/**
 * Az eszköz állapota a szerverre. `merge`: induláskor összefésül (a másik eszközön szerzett napok
 * is megjönnek); egyébként felülír, így például az előrehaladás törlése a szerveren is érvényes.
 */
export function pushProgress(session: CloudSession, save: SaveData, settings: Settings, merge: boolean) {
  return post<SyncData>('progress', { ...session, save, settings, merge })
}

export function logout(session: CloudSession) {
  return post<{ ok: true }>('logout', session)
}

export function fetchLeaderboard(nickname?: string) {
  const query = nickname ? `?nickname=${encodeURIComponent(nickname)}` : ''
  return request<LeaderboardData>(`leaderboard${query}`)
}

/**
 * Az állapot összehasonlítható lenyomata: a kulcsok sorrendjétől független JSON. Ezzel dönti el
 * a szinkron, hogy változott-e valami a legutóbbi mentés óta.
 */
export function snapshot(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    typeof item === 'object' && item !== null && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
      : item,
  )
}
