import { days } from '../src/content/days'
import { mergeSaves } from '../src/state/merge'
import { emptySave, type DayProgress, type SaveData } from '../src/state/progress'
import { totalScore } from '../src/state/score'
import { defaultSettings, sanitizeSettings, type Settings } from '../src/state/settings'
import { migrate } from '../src/state/storage'
import {
  hashPin,
  hashToken,
  isValidPin,
  newToken,
  nicknameKey,
  normalizeNickname,
  verifyPin,
  type PinHash,
} from './identity'
import { StoreConflictError, updateJson, type JsonStore } from './store'

/** Ennyi hibás PIN után a becenévvel egy ideig nem lehet belépni. */
export const MAX_FAILURES = 5
export const LOCK_MS = 15 * 60_000
/** Egy játékos legfeljebb ennyi eszközön lehet egyszerre belépve. */
export const MAX_TOKENS = 5
export const LEADERBOARD_SIZE = 20
const MAX_BODY_BYTES = 64 * 1024

/**
 * A kalendárium éve (lib/dates.ts YEAR). Itt külön áll, hogy a függvény ne húzza be a React-függő
 * dátummodult. Decemberben Budapest UTC+1: a nap helyi éjfélkor, azaz előző nap 23:00 UTC-kor nyílik.
 */
const YEAR = 2026
function unlockTime(day: number): number {
  return Date.UTC(YEAR, 11, day) - 60 * 60_000
}

export interface PlayerRecord {
  nickname: string
  pin: PinHash
  /** A belépett eszközök munkamenet-tokenjeinek hash-e, a legújabb elöl. */
  tokens: string[]
  lock: { failures: number; until: number | null }
  save: SaveData
  settings: Settings | null
  points: number
  ornaments: number
  createdAt: string
  updatedAt: string
}

export interface LeaderboardEntry {
  nickname: string
  points: number
  ornaments: number
  updatedAt: string
}

interface Leaderboard {
  entries: Record<string, LeaderboardEntry>
}

export interface RankedEntry extends LeaderboardEntry {
  rank: number
}

export interface ApiDeps {
  store: JsonStore
  now?: () => Date
  /** Titok a PIN-hash-hez (PIN_PEPPER környezeti változó). */
  pepper?: string
  /** Az előnézeten minden nap nyitható, ott a szerver sem dobja el a „jövőbeli” napokat. */
  unlockAll?: boolean
}

const playerKey = (key: string) => `players/${key}`
const BOARD_KEY = 'leaderboard'

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

const unauthorized = () => json(401, { error: 'unauthorized' })

/**
 * A böngészőből jövő mentést ellenőrzi: ismeretlen formátumra üres mentés, a még nem nyitható
 * vagy nem létező napok kimaradnak, a tartalomnál hosszabb tömbök levágódnak. A pontot mindig
 * a szerver számolja ebből, a böngésző által küldött számot nem fogadja el.
 */
function sanitizeSave(raw: unknown, now: Date, unlockAll: boolean): SaveData {
  const save = migrate(raw) ?? emptySave()
  const result: Record<number, DayProgress> = {}
  for (const content of days) {
    const day = save.days[content.day]
    if (!day) continue
    if (!unlockAll && now.getTime() < unlockTime(content.day)) continue
    result[content.day] = {
      ...day,
      quiz: { ...day.quiz, answers: day.quiz.answers.slice(0, content.quiz.length) },
      emoji: day.emoji.slice(0, content.emoji.length),
    }
  }
  return { version: 1, days: result }
}

function sanitizeSettingsOrNull(raw: unknown): Settings | null {
  return typeof raw === 'object' && raw !== null ? sanitizeSettings(raw, defaultSettings('hu')) : null
}

function scored(record: PlayerRecord, save: SaveData, now: Date): PlayerRecord {
  const score = totalScore(days, save)
  return {
    ...record,
    save,
    points: score.points,
    ornaments: score.ornaments,
    updatedAt: now.toISOString(),
  }
}

async function updateLeaderboard(store: JsonStore, key: string, record: PlayerRecord | null) {
  await updateJson<Leaderboard>(store, BOARD_KEY, (current) => {
    const entries = { ...(current?.entries ?? {}) }
    // Akinek nincs megnyitott napja (pl. törölte az előrehaladást), az kikerül a rangsorból.
    if (!record || record.ornaments === 0) {
      if (!(key in entries)) return null
      delete entries[key]
    } else {
      entries[key] = {
        nickname: record.nickname,
        points: record.points,
        ornaments: record.ornaments,
        updatedAt: record.updatedAt,
      }
    }
    return { entries }
  })
}

/** Pont szerint csökkenő, egyenlőségnél több dísz, majd aki előbb érte el. Holtversenyben közös hely. */
export function rankEntries(entries: Record<string, LeaderboardEntry>): (RankedEntry & { key: string })[] {
  const sorted = Object.entries(entries)
    .map(([key, entry]) => ({ key, ...entry }))
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.ornaments - a.ornaments ||
        a.updatedAt.localeCompare(b.updatedAt) ||
        a.nickname.localeCompare(b.nickname),
    )
  let rank = 0
  return sorted.map((entry, index) => {
    const previous = sorted[index - 1]
    if (!previous || previous.points !== entry.points || previous.ornaments !== entry.ornaments) {
      rank = index + 1
    }
    return { ...entry, rank }
  })
}

async function readBody(request: Request): Promise<Record<string, unknown> | 'too-large' | null> {
  const text = await request.text()
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return 'too-large'
  try {
    const parsed: unknown = JSON.parse(text)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

async function register(body: Record<string, unknown>, deps: Required<ApiDeps>): Promise<Response> {
  const nickname = normalizeNickname(body.nickname)
  if (!nickname) return json(400, { error: 'nickname' })
  if (!isValidPin(body.pin)) return json(400, { error: 'pin' })

  const now = deps.now()
  const key = nicknameKey(nickname)
  const token = newToken()
  const record = scored(
    {
      nickname,
      pin: await hashPin(body.pin, deps.pepper),
      tokens: [hashToken(token)],
      lock: { failures: 0, until: null },
      save: emptySave(),
      settings: sanitizeSettingsOrNull(body.settings),
      points: 0,
      ornaments: 0,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    },
    sanitizeSave(body.save, now, deps.unlockAll),
    now,
  )

  const created = await deps.store.set(playerKey(key), record, { onlyIfNew: true })
  if (!created) return json(409, { error: 'taken' })
  await updateLeaderboard(deps.store, key, record)
  return json(201, { nickname, token, save: record.save, settings: record.settings })
}

async function login(body: Record<string, unknown>, deps: Required<ApiDeps>): Promise<Response> {
  const nickname = normalizeNickname(body.nickname)
  const pin = isValidPin(body.pin) ? body.pin : null
  if (!nickname || !pin) return unauthorized()

  const key = nicknameKey(nickname)
  const existing = await deps.store.get<PlayerRecord>(playerKey(key))
  const now = deps.now()
  if (!existing) {
    // Ugyanannyi ideig tartson, mint egy létező becenévnél, hogy az időből se derüljön ki.
    await hashPin(pin, deps.pepper)
    return unauthorized()
  }

  const lockedFor = (until: number | null) =>
    until !== null && until > now.getTime() ? Math.ceil((until - now.getTime()) / 1000) : 0
  const locked = (seconds: number) => json(429, { error: 'locked', retryAfter: seconds })

  if (lockedFor(existing.value.lock.until) > 0) return locked(lockedFor(existing.value.lock.until))

  if (!(await verifyPin(pin, existing.value.pin, deps.pepper))) {
    const updated = await updateJson<PlayerRecord>(deps.store, playerKey(key), (current) => {
      if (!current) return null
      const failures = current.lock.failures + 1
      return failures >= MAX_FAILURES
        ? { ...current, lock: { failures: 0, until: now.getTime() + LOCK_MS } }
        : { ...current, lock: { failures, until: current.lock.until } }
    })
    const seconds = lockedFor(updated?.lock.until ?? null)
    return seconds > 0 ? locked(seconds) : unauthorized()
  }

  const token = newToken()
  const incoming = sanitizeSave(body.save, now, deps.unlockAll)
  const record = await updateJson<PlayerRecord>(deps.store, playerKey(key), (current) => {
    if (!current) return null
    return scored(
      {
        ...current,
        tokens: [hashToken(token), ...current.tokens].slice(0, MAX_TOKENS),
        lock: { failures: 0, until: null },
        // Ha a szerveren még nincs beállítás, az eszközé kerül fel; egyébként a szerveré érvényes.
        settings: current.settings ?? sanitizeSettingsOrNull(body.settings),
      },
      mergeSaves(days, current.save, incoming),
      now,
    )
  })
  if (!record) return unauthorized()
  await updateLeaderboard(deps.store, key, record)
  return json(200, { nickname: record.nickname, token, save: record.save, settings: record.settings })
}

/** Belépett eszköz kérése: a becenév és a token együtt azonosít. */
function tokenMatches(record: PlayerRecord, token: unknown): boolean {
  return typeof token === 'string' && record.tokens.includes(hashToken(token))
}

async function progress(body: Record<string, unknown>, deps: Required<ApiDeps>): Promise<Response> {
  const nickname = normalizeNickname(body.nickname)
  if (!nickname) return unauthorized()
  const key = nicknameKey(nickname)
  const now = deps.now()
  const incoming = sanitizeSave(body.save, now, deps.unlockAll)
  const settings = sanitizeSettingsOrNull(body.settings)

  let allowed = false
  const record = await updateJson<PlayerRecord>(deps.store, playerKey(key), (current) => {
    allowed = current !== null && tokenMatches(current, body.token)
    if (!current || !allowed) return null
    // Induláskor összefésül (a másik eszközön szerzett napok is megjönnek), utána felülír,
    // hogy például az előrehaladás törlése a szerveren is érvényes legyen.
    const save = body.merge === true ? mergeSaves(days, current.save, incoming) : incoming
    return scored({ ...current, settings: settings ?? current.settings }, save, now)
  })
  if (!record || !allowed) return unauthorized()
  await updateLeaderboard(deps.store, key, record)
  return json(200, { save: record.save, settings: record.settings })
}

async function logout(body: Record<string, unknown>, deps: Required<ApiDeps>): Promise<Response> {
  const nickname = normalizeNickname(body.nickname)
  if (!nickname || typeof body.token !== 'string') return unauthorized()
  const hash = hashToken(body.token)
  await updateJson<PlayerRecord>(deps.store, playerKey(nicknameKey(nickname)), (current) =>
    current?.tokens.includes(hash)
      ? { ...current, tokens: current.tokens.filter((t) => t !== hash) }
      : null,
  )
  return json(200, { ok: true })
}

async function leaderboard(url: URL, deps: Required<ApiDeps>): Promise<Response> {
  const board = await deps.store.get<Leaderboard>(BOARD_KEY)
  const ranked = rankEntries(board?.value.entries ?? {})
  const strip = ({ key: _key, ...entry }: RankedEntry & { key: string }): RankedEntry => entry
  const nickname = normalizeNickname(url.searchParams.get('nickname'))
  const mine = nickname ? ranked.find((entry) => entry.key === nicknameKey(nickname)) : undefined
  return json(200, {
    entries: ranked.slice(0, LEADERBOARD_SIZE).map(strip),
    total: ranked.length,
    me: mine ? strip(mine) : null,
  })
}

/** Az /api/* kérések kezelője. A tárolót és az időt kívülről kapja, így tesztelhető. */
export async function handleApi(request: Request, options: ApiDeps): Promise<Response> {
  const deps: Required<ApiDeps> = {
    now: () => new Date(),
    pepper: '',
    unlockAll: false,
    ...options,
  }
  const url = new URL(request.url)
  const route = url.pathname.replace(/^\/api\/?/, '').replace(/\/$/, '')

  try {
    if (route === 'leaderboard') {
      return request.method === 'GET' ? await leaderboard(url, deps) : json(405, { error: 'method' })
    }
    const handlers: Record<string, typeof register> = { register, login, progress, logout }
    const handler = handlers[route]
    if (!handler) return json(404, { error: 'not-found' })
    if (request.method !== 'POST') return json(405, { error: 'method' })

    const body = await readBody(request)
    if (body === 'too-large') return json(413, { error: 'too-large' })
    if (!body) return json(400, { error: 'bad-request' })
    return await handler(body, deps)
  } catch (error) {
    if (error instanceof StoreConflictError) return json(503, { error: 'busy' })
    console.error(error)
    return json(500, { error: 'server' })
  }
}
