import { afterEach, describe, expect, test, vi } from 'vitest'
import { emptySave } from '../state/progress'
import { defaultSettings } from '../state/settings'
import { fetchLeaderboard, login, pushProgress, register, snapshot } from './cloud'

function mockFetch(status: number, body: unknown) {
  const fetch = vi.fn(async () =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }),
  )
  vi.stubGlobal('fetch', fetch)
  return fetch
}

afterEach(() => {
  vi.unstubAllGlobals()
})

const settings = defaultSettings('hu')

describe('API-hívások', () => {
  test('a regisztráció POST-tal küldi a becenevet, a PIN-t, a mentést és a beállításokat', async () => {
    const data = { nickname: 'Mázli', token: 't', save: emptySave(), settings: null }
    const fetch = mockFetch(201, data)
    const result = await register('Mázli', '0420', emptySave(), settings)

    expect(result).toEqual({ ok: true, data })
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/register')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual({
      nickname: 'Mázli',
      pin: '0420',
      save: emptySave(),
      settings,
    })
  })

  test('a szerver hibakódját és a zárolás idejét visszaadja', async () => {
    mockFetch(429, { error: 'locked', retryAfter: 840 })
    expect(await login('Mázli', '0000', emptySave(), settings)).toEqual({
      ok: false,
      error: 'locked',
      retryAfter: 840,
    })
    mockFetch(409, { error: 'taken' })
    expect(await register('Mázli', '0000', emptySave(), settings)).toEqual({ ok: false, error: 'taken' })
  })

  test('ismeretlen hiba vagy nem JSON válasz: szerverhiba; elérhetetlen szerver: hálózati hiba', async () => {
    mockFetch(500, '<html>hiba</html>')
    expect(await login('Mázli', '0000', emptySave(), settings)).toEqual({ ok: false, error: 'server' })
    mockFetch(503, { error: 'busy' })
    expect(await login('Mázli', '0000', emptySave(), settings)).toEqual({ ok: false, error: 'server' })

    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))))
    expect(await login('Mázli', '0000', emptySave(), settings)).toEqual({ ok: false, error: 'network' })
  })

  test('a mentés a munkamenettel és a merge jelzővel megy', async () => {
    const fetch = mockFetch(200, { save: emptySave(), settings: null })
    await pushProgress({ nickname: 'Mázli', token: 't' }, emptySave(), settings, true)
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/progress')
    expect(JSON.parse(init.body as string)).toMatchObject({ nickname: 'Mázli', token: 't', merge: true })
  })

  test('a ranglista GET, a becenév kódolva kerül a címbe', async () => {
    const fetch = mockFetch(200, { entries: [], total: 0, me: null })
    await fetchLeaderboard('Mázli Manó')
    const [url] = fetch.mock.calls[0] as unknown as [string]
    expect(url).toBe('/api/leaderboard?nickname=M%C3%A1zli%20Man%C3%B3')
  })
})

describe('snapshot', () => {
  test('a kulcsok sorrendje nem számít, a tömbök sorrendje igen', () => {
    expect(snapshot({ a: 1, b: { c: 2, d: 3 } })).toBe(snapshot({ b: { d: 3, c: 2 }, a: 1 }))
    expect(snapshot({ a: [1, 2] })).not.toBe(snapshot({ a: [2, 1] }))
  })
})
