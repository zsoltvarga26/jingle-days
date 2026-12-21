import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { I18nProvider } from '../../i18n/I18nContext'
import { CloudProvider, SYNC_DELAY_MS } from '../../state/CloudContext'
import { emptySave, type SaveData } from '../../state/progress'
import { ProgressProvider } from '../../state/ProgressContext'
import { SettingsProvider } from '../../state/SettingsContext'
import { CLOUD_KEY, SAVE_KEY, SETTINGS_KEY } from '../../state/storage'
import { useProgress } from '../../state/useProgress'
import { AccountButtons } from './AccountButtons'

/** A szerver helyett: útvonalanként megadott válaszok, a kérések naplózva. */
function mockApi(routes: Record<string, (body: Record<string, unknown>) => [number, unknown]>) {
  const calls: { path: string; body: Record<string, unknown> }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = url.replace(/^\/api\//, '').replace(/\?.*$/, '')
      const body = init?.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : {}
      calls.push({ path, body })
      const handler = routes[path]
      if (!handler) return new Response('{}', { status: 404 })
      const [status, data] = handler(body)
      return new Response(JSON.stringify(data), { status })
    }),
  )
  return calls
}

/** Egy megnyitott nap a mentésben (a tartalma itt nem számít). */
const openedSave = (...days: number[]): SaveData => ({
  version: 1,
  days: Object.fromEntries(
    days.map((day) => [
      day,
      {
        openedAt: '2026-12-01T09:00:00.000Z',
        quiz: { answers: [null, null, null], status: 'pending' },
        emoji: [{ hintsRevealed: 0, attempts: 0, status: 'pending' }],
        quoteSeen: false,
        ornamentShown: true,
      },
    ]),
  ),
})

/** Kiírja, hány nap van megnyitva, és egy gombbal megnyit egy újat (mint az ajtó). */
function ProgressProbe() {
  const { state, dispatch } = useProgress()
  return (
    <>
      <output data-testid="opened">{Object.keys(state.days).join(',')}</output>
      <button
        type="button"
        onClick={() =>
          dispatch({ type: 'OPEN_DAY', day: 5, quizCount: 3, puzzleCount: 1, at: '2026-12-05T08:00:00.000Z' })
        }
      >
        nyit
      </button>
    </>
  )
}

function setup() {
  window.localStorage.setItem(
    SETTINGS_KEY,
    JSON.stringify({ lang: 'hu', sfx: false, music: false, musicVolume: 0.3 }),
  )
  return render(
    <SettingsProvider>
      <I18nProvider>
        <ProgressProvider>
          <CloudProvider>
            <ProgressProbe />
            <AccountButtons />
          </CloudProvider>
        </ProgressProvider>
      </I18nProvider>
    </SettingsProvider>,
  )
}

const opened = () => screen.getByTestId('opened').textContent
const OPEN_ACCOUNT = 'Mentés szerverre vagy belépés'
/** Kijelentkezve: a mentés ablaka; ha `login`, átvált a belépésre. */
const openAccount = (login = false) => {
  fireEvent.click(screen.getByRole('button', { name: OPEN_ACCOUNT }))
  if (login) {
    fireEvent.click(screen.getByRole('button', { name: 'Már van mentésem – belépek' }))
  }
  return screen.getByRole('dialog')
}
const fill = (dialog: HTMLElement, nickname: string, pin: string) => {
  fireEvent.change(within(dialog).getByLabelText('Becenév'), { target: { value: nickname } })
  fireEvent.change(within(dialog).getByLabelText('PIN-kód (4 számjegy)'), { target: { value: pin } })
}
/** A Node setImmediate-je (a böngészős típusok nem ismerik); a hamis időzítők nem érintik. */
const realImmediate = (globalThis as unknown as { setImmediate: (callback: () => void) => void })
  .setImmediate

/** Lefuttatja a lejárt időzítőket (pl. az induló szinkront), és megvárja a szerver válaszát. */
const flush = async () => {
  for (let round = 0; round < 4; round++) {
    await act(async () => {
      vi.advanceTimersByTime(0)
      // A setImmediate nincs hamisítva: ez egy valódi eseménykört vár ki (a válasz beolvasását).
      await new Promise((resolve) => realImmediate(() => resolve(undefined)))
    })
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  window.localStorage.clear()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('szerveres mentés', () => {
  test('kijelentkezve két ikongomb van: a ranglista és a mentés / belépés', () => {
    mockApi({})
    setup()
    expect(screen.getByRole('button', { name: 'Ranglista' })).toHaveAttribute('title', 'Ranglista')
    const account = screen.getByRole('button', { name: OPEN_ACCOUNT })
    expect(account).not.toHaveAttribute('data-signed-in')

    // A mentés ablakából át lehet váltani a belépésre.
    const dialog = openAccount()
    expect(dialog).toHaveAccessibleName('Mentés a szerverre')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Már van mentésem – belépek' }))
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Belépés')
  })

  test('regisztráció: felküldi az eszköz eredményét, elmenti a munkamenetet, a PIN-t nem', async () => {
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(openedSave(1, 2)))
    const calls = mockApi({
      register: (body) => [201, { nickname: 'Mázli', token: 'tok', save: body.save, settings: null }],
    })
    setup()
    const dialog = openAccount()
    expect(dialog).toHaveAccessibleName('Mentés a szerverre')
    expect(within(dialog).getByText(/megjelenik a ranglistán/)).toBeInTheDocument()

    fill(dialog, ' Mázli ', '04a20')
    // A PIN-mezőbe csak számjegy kerül.
    expect(within(dialog).getByLabelText('PIN-kód (4 számjegy)')).toHaveValue('0420')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mentés' }))
    await flush()

    expect(calls[0]).toMatchObject({ path: 'register', body: { nickname: 'Mázli', pin: '0420' } })
    expect(Object.keys((calls[0].body.save as SaveData).days)).toEqual(['1', '2'])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    // Belépve a gomb kitöltött, a neve a becenevet mondja; a fiók ablakában az állapot is látszik.
    const account = screen.getByRole('button', { name: 'Fiók: Mázli' })
    expect(account).toHaveAttribute('data-signed-in')
    fireEvent.click(account)
    const panel = screen.getByRole('dialog', { name: 'Szerveres mentés' })
    expect(within(panel).getByText('Belépve: Mázli')).toBeInTheDocument()
    expect(within(panel).getByText('Mentve a szerveren')).toBeInTheDocument()
    expect(JSON.parse(window.localStorage.getItem(CLOUD_KEY)!)).toEqual({ nickname: 'Mázli', token: 'tok' })
    expect(window.localStorage.getItem(CLOUD_KEY)).not.toContain('0420')
  })

  test('hibás belépésnél nem árulja el, mi volt rossz, és törli a PIN-t; zárolásnál percet ír', async () => {
    let attempts = 0
    mockApi({
      login: () => (++attempts < 2 ? [401, { error: 'unauthorized' }] : [429, { error: 'locked', retryAfter: 840 }]),
    })
    setup()
    const dialog = openAccount(true)

    fill(dialog, 'Mázli', '1111')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Belépés' }))
    await flush()
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Hibás becenév vagy PIN.')
    expect(within(dialog).getByLabelText('PIN-kód (4 számjegy)')).toHaveValue('')

    fill(dialog, 'Mázli', '2222')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Belépés' }))
    await flush()
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Próbáld újra 14 perc múlva.')
  })

  test('a böngészőben ellenőrzi a becenév hosszát és a PIN-t, mielőtt a szerverhez fordulna', () => {
    const calls = mockApi({})
    setup()
    const dialog = openAccount(true)
    fill(dialog, 'ab', '1234')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Belépés' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('A becenév 3–16 karakter legyen')
    fill(dialog, 'Mázli', '12')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Belépés' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('A PIN pontosan 4 számjegy legyen.')
    expect(calls).toHaveLength(0)
  })

  test('belépéskor átveszi a szerver összefésült mentését és beállításait', async () => {
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(openedSave(1)))
    mockApi({
      login: () => [
        200,
        {
          nickname: 'Mázli',
          token: 'tok',
          save: openedSave(1, 2, 3),
          settings: { lang: 'hu', theme: 'auto', sfx: false, music: false, musicVolume: 0.3, catName: 'Cirmi', catCoat: 'gray' },
        },
      ],
    })
    setup()
    const dialog = openAccount(true)
    fill(dialog, 'Mázli', '1111')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Belépés' }))
    await flush()

    expect(opened()).toBe('1,2,3')
    expect(JSON.parse(window.localStorage.getItem(SETTINGS_KEY)!).catName).toBe('Cirmi')
  })

  test('belépve minden változás kis késleltetéssel felmegy; kijelentkezéskor a munkamenet törlődik', async () => {
    window.localStorage.setItem(CLOUD_KEY, JSON.stringify({ nickname: 'Mázli', token: 'tok' }))
    const calls = mockApi({
      progress: (body) => [200, { save: body.save, settings: null }],
      logout: () => [200, { ok: true }],
    })
    setup()
    // Induláskor egyszer összefésül.
    await flush()
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ path: 'progress', body: { nickname: 'Mázli', token: 'tok', merge: true } })

    fireEvent.click(screen.getByRole('button', { name: 'nyit' }))
    expect(calls).toHaveLength(1)
    await act(async () => {
      vi.advanceTimersByTime(SYNC_DELAY_MS)
    })
    await flush()
    expect(calls).toHaveLength(2)
    expect(calls[1].body.merge).toBe(false)
    expect(Object.keys((calls[1].body.save as SaveData).days)).toEqual(['5'])

    fireEvent.click(screen.getByRole('button', { name: 'Fiók: Mázli' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Kijelentkezés' }))
    await flush()
    expect(calls[2].path).toBe('logout')
    expect(window.localStorage.getItem(CLOUD_KEY)).toBeNull()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: OPEN_ACCOUNT })).toBeInTheDocument()
    // A helyi előrehaladás megmarad.
    expect(opened()).toBe('5')
  })

  test('ha a szerver nem fogadja el a munkamenetet, kilépteti és szól', async () => {
    window.localStorage.setItem(CLOUD_KEY, JSON.stringify({ nickname: 'Mázli', token: 'régi' }))
    mockApi({ progress: () => [401, { error: 'unauthorized' }] })
    setup()
    await flush()
    expect(window.localStorage.getItem(CLOUD_KEY)).toBeNull()
    // A gomb neve szól róla, és a megnyíló ablak a belépéssel indul, a figyelmeztetéssel.
    const account = screen.getByRole('button', { name: 'A belépésed lejárt, lépj be újra.' })
    fireEvent.click(account)
    const dialog = screen.getByRole('dialog', { name: 'Belépés' })
    expect(within(dialog).getByText('A belépésed lejárt, lépj be újra.')).toBeInTheDocument()
  })

  test('a ranglista a saját sort kiemeli', async () => {
    window.localStorage.setItem(CLOUD_KEY, JSON.stringify({ nickname: 'Cili', token: 'tok' }))
    mockApi({
      progress: () => [200, { save: emptySave(), settings: null }],
      leaderboard: () => [
        200,
        {
          entries: [
            { rank: 1, nickname: 'Anna', points: 12, ornaments: 4 },
            { rank: 2, nickname: 'Cili', points: 7, ornaments: 3 },
          ],
          total: 2,
          me: { rank: 2, nickname: 'Cili', points: 7, ornaments: 3 },
        },
      ],
    })
    setup()
    await flush()
    fireEvent.click(screen.getByRole('button', { name: 'Ranglista' }))
    await flush()
    const dialog = screen.getByRole('dialog', { name: 'Ranglista' })
    const rows = within(dialog).getAllByRole('row').slice(1)
    expect(rows.map((row) => row.textContent)).toEqual(['1.Anna124', '2.Cili (te)73'])
    expect(rows[1]).toHaveAttribute('aria-current', 'true')
    expect(within(dialog).getByText('2 játékos')).toBeInTheDocument()
  })
})
