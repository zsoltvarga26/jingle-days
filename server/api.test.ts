// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { getDay } from '../src/content/days'
import type { DayProgress, SaveData } from '../src/state/progress'
import { handleApi, LOCK_MS, MAX_FAILURES, type PlayerRecord } from './api'
import { memoryStore } from './store'

/** 2026. december 10., délelőtt: az 1–10. nap nyitható. */
const NOW = new Date('2026-12-10T10:00:00Z')

function setup(options: { unlockAll?: boolean } = {}) {
  const store = memoryStore()
  let now = NOW
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await handleApi(
      new Request(`https://advent.example/api/${path}`, {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      { store, now: () => now, pepper: 'teszt', unlockAll: options.unlockAll ?? false },
    )
    return { status: response.status, body: await response.json() }
  }
  return {
    store,
    call,
    post: (path: string, body: unknown) => call('POST', path, body),
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms)
    },
    player: (key: string) => store.dump()[`players/${key}`] as PlayerRecord | undefined,
  }
}

/** Egy nap mentése: hány kérdésre válaszolt helyesen, hány rejtvényt fejtett meg. */
function day(n: number, correct: number, solved = 0): DayProgress {
  const content = getDay(n)
  return {
    openedAt: '2026-12-01T09:00:00.000Z',
    quiz: {
      answers: content.quiz.map((q, i) => (i < correct ? q.correctIndex : null)),
      status: 'pending',
    },
    emoji: content.emoji.map((_, i) => ({
      hintsRevealed: 0 as const,
      attempts: 0,
      status: i < solved ? ('done' as const) : ('pending' as const),
    })),
    quoteSeen: false,
    ornamentShown: true,
  }
}

const save = (days: Record<number, DayProgress>): SaveData => ({ version: 1, days })

describe('regisztráció', () => {
  test('létrehozza a játékost; a PIN-t csak hash-ként tárolja, a pontot a szerver számolja', async () => {
    const { post, player } = setup()
    const result = await post('register', {
      nickname: '  Mázli ',
      pin: '0420',
      save: save({ 1: day(1, 2, 1), 2: day(2, 1) }),
      settings: { lang: 'en', catName: 'Cirmi', points: 9999 },
      points: 9999,
    })

    expect(result.status).toBe(201)
    expect(result.body.nickname).toBe('Mázli')
    expect(typeof result.body.token).toBe('string')
    expect(Object.keys(result.body.save.days)).toEqual(['1', '2'])
    expect(result.body.settings).toMatchObject({ lang: 'en', catName: 'Cirmi' })

    const stored = player('m%C3%A1zli')!
    expect(stored.points).toBe(4)
    expect(stored.ornaments).toBe(2)
    expect(JSON.stringify(stored)).not.toContain('0420')
    expect(JSON.stringify(stored)).not.toContain(result.body.token)
  })

  test('a foglalt becenév (kis- és nagybetűtől függetlenül) nem regisztrálható újra', async () => {
    const { post } = setup()
    await post('register', { nickname: 'Mázli', pin: '1111' })
    const again = await post('register', { nickname: 'MÁZLI', pin: '2222' })
    expect(again).toEqual({ status: 409, body: { error: 'taken' } })
  })

  test('hibás becenévre vagy PIN-re megmondja, melyik mező rossz', async () => {
    const { post } = setup()
    expect((await post('register', { nickname: 'ab', pin: '1234' })).body).toEqual({ error: 'nickname' })
    expect((await post('register', { nickname: 'Mázli', pin: '12a4' })).body).toEqual({ error: 'pin' })
  })

  test('a még nem nyitható napokat eldobja, az előnézeten (unlockAll) nem', async () => {
    const future = save({ 1: day(1, 1), 15: day(15, 3) })
    const live = await setup().post('register', { nickname: 'Élő', pin: '1234', save: future })
    expect(Object.keys(live.body.save.days)).toEqual(['1'])

    const preview = await setup({ unlockAll: true }).post('register', {
      nickname: 'Előnézet',
      pin: '1234',
      save: future,
    })
    expect(Object.keys(preview.body.save.days)).toEqual(['1', '15'])
  })

  test('a hibás szerkezetű mentést egészében elutasítja (üres mentéssel regisztrál)', async () => {
    const broken = { version: 1, days: { 1: day(1, 1), 30: day(1, 1) } }
    const result = await setup().post('register', { nickname: 'Hibás', pin: '1234', save: broken })
    expect(result.status).toBe(201)
    expect(result.body.save).toEqual({ version: 1, days: {} })
  })
})

describe('belépés', () => {
  test('ismeretlen becenévre és rossz PIN-re ugyanazt a választ adja', async () => {
    const { post } = setup()
    await post('register', { nickname: 'Mázli', pin: '1111' })
    const unknown = await post('login', { nickname: 'Senki', pin: '1111' })
    const wrong = await post('login', { nickname: 'Mázli', pin: '2222' })
    expect(unknown).toEqual({ status: 401, body: { error: 'unauthorized' } })
    expect(wrong).toEqual(unknown)
  })

  test(`${MAX_FAILURES} hibás PIN után ${LOCK_MS / 60_000} percre zárol, utána újra lehet`, async () => {
    const { post, advance } = setup()
    await post('register', { nickname: 'Mázli', pin: '1111' })
    for (let i = 1; i < MAX_FAILURES; i++) {
      expect((await post('login', { nickname: 'Mázli', pin: '0000' })).status).toBe(401)
    }
    const locked = await post('login', { nickname: 'Mázli', pin: '0000' })
    expect(locked).toEqual({ status: 429, body: { error: 'locked', retryAfter: LOCK_MS / 1000 } })

    // Zárolás alatt a helyes PIN-nel sem lehet belépni.
    advance(60_000)
    const stillLocked = await post('login', { nickname: 'Mázli', pin: '1111' })
    expect(stillLocked.status).toBe(429)
    expect(stillLocked.body.retryAfter).toBe(LOCK_MS / 1000 - 60)

    advance(LOCK_MS)
    expect((await post('login', { nickname: 'Mázli', pin: '1111' })).status).toBe(200)
  })

  test('a sikeres belépés lenullázza a hibás próbálkozásokat', async () => {
    const { post, player } = setup()
    await post('register', { nickname: 'Mázli', pin: '1111' })
    await post('login', { nickname: 'Mázli', pin: '0000' })
    await post('login', { nickname: 'Mázli', pin: '1111' })
    expect(player('m%C3%A1zli')!.lock).toEqual({ failures: 0, until: null })
  })

  test('az eszköz mentése összefésülődik a szerverével; a szerver beállításai érvényesek', async () => {
    const { post } = setup()
    await post('register', {
      nickname: 'Mázli',
      pin: '1111',
      save: save({ 1: day(1, 3), 2: day(2, 0) }),
      settings: { catName: 'Szerver' },
    })
    const result = await post('login', {
      nickname: 'mázli',
      pin: '1111',
      save: save({ 2: day(2, 2), 3: day(3, 1) }),
      settings: { catName: 'Eszköz' },
    })

    expect(result.status).toBe(200)
    expect(result.body.nickname).toBe('Mázli')
    expect(Object.keys(result.body.save.days)).toEqual(['1', '2', '3'])
    // A 2. napból a több pontot érő (az eszközé) maradt.
    expect(result.body.save.days[2].quiz.answers.filter((a: number | null) => a !== null)).toHaveLength(2)
    expect(result.body.settings.catName).toBe('Szerver')
  })
})

describe('mentés belépve', () => {
  async function loggedIn() {
    const ctx = setup()
    const registered = await ctx.post('register', { nickname: 'Mázli', pin: '1111', save: save({ 1: day(1, 1) }) })
    return { ...ctx, token: registered.body.token as string }
  }

  test('érvényes tokennel felülírja a mentést és a beállításokat', async () => {
    const { post, token, player } = await loggedIn()
    const result = await post('progress', {
      nickname: 'Mázli',
      token,
      save: save({ 2: day(2, 3, 1) }),
      settings: { catCoat: 'ginger' },
    })
    expect(result.status).toBe(200)
    expect(Object.keys(result.body.save.days)).toEqual(['2'])
    expect(result.body.settings.catCoat).toBe('ginger')
    expect(player('m%C3%A1zli')!.points).toBe(4)
  })

  test('merge kérésre összefésül', async () => {
    const { post, token } = await loggedIn()
    const result = await post('progress', { nickname: 'Mázli', token, save: save({ 2: day(2, 1) }), merge: true })
    expect(Object.keys(result.body.save.days)).toEqual(['1', '2'])
  })

  test('rossz vagy kijelentkezett tokennel nem ír', async () => {
    const { post, token, player } = await loggedIn()
    const bad = await post('progress', { nickname: 'Mázli', token: 'hamis', save: save({}) })
    expect(bad).toEqual({ status: 401, body: { error: 'unauthorized' } })

    await post('logout', { nickname: 'Mázli', token })
    const afterLogout = await post('progress', { nickname: 'Mázli', token, save: save({}) })
    expect(afterLogout.status).toBe(401)
    expect(player('m%C3%A1zli')!.ornaments).toBe(1)
  })
})

describe('rangsor', () => {
  test('pont szerint csökkenő; holtversenyben közös hely; az üres mentésű kimarad', async () => {
    const { post, call } = setup()
    await post('register', { nickname: 'Anna', pin: '1111', save: save({ 1: day(1, 3, 1) }) })
    await post('register', { nickname: 'Bence', pin: '1111', save: save({ 1: day(1, 1) }) })
    await post('register', { nickname: 'Cili', pin: '1111', save: save({ 1: day(1, 1) }) })
    await post('register', { nickname: 'Dóri', pin: '1111' })

    const result = await call('GET', 'leaderboard?nickname=cili')
    expect(result.status).toBe(200)
    expect(result.body.total).toBe(3)
    expect(result.body.entries.map((e: { nickname: string; rank: number }) => [e.rank, e.nickname])).toEqual([
      [1, 'Anna'],
      [2, 'Bence'],
      [2, 'Cili'],
    ])
    expect(result.body.me).toMatchObject({ nickname: 'Cili', rank: 2, points: 1 })
    // A rangsorban nincs PIN, token vagy mentés.
    expect(JSON.stringify(result.body)).not.toMatch(/pin|token|save/i)
  })

  test('az előrehaladás törlése után kikerül a rangsorból', async () => {
    const { post, call } = setup()
    const { body } = await post('register', { nickname: 'Anna', pin: '1111', save: save({ 1: day(1, 1) }) })
    await post('progress', { nickname: 'Anna', token: body.token, save: save({}) })
    expect((await call('GET', 'leaderboard')).body.total).toBe(0)
  })
})

describe('kérések', () => {
  test('ismeretlen útvonal, rossz metódus, hibás vagy túl nagy törzs', async () => {
    const { call } = setup()
    expect((await call('POST', 'semmi', {})).status).toBe(404)
    expect((await call('GET', 'login')).status).toBe(405)
    expect((await call('POST', 'leaderboard', {})).status).toBe(405)
    expect((await call('POST', 'login', 'szöveg')).status).toBe(400)
    expect((await call('POST', 'register', { nickname: 'x'.repeat(70_000) })).status).toBe(413)
  })
})
