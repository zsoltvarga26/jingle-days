import { describe, expect, test } from 'vitest'
import { days, getDay } from '../content/days'
import { mergeSaves } from './merge'
import type { DayProgress, SaveData } from './progress'

/** Egy nap mentése: hány kérdésre válaszolt helyesen, hány rejtvényt fejtett meg. */
function dayWith(day: number, correct: number, solved: number, extra: Partial<DayProgress> = {}): DayProgress {
  const content = getDay(day)
  return {
    openedAt: '2026-12-10T09:00:00.000Z',
    quiz: {
      answers: content.quiz.map((q, i) => (i < correct ? q.correctIndex : null)),
      status: correct === content.quiz.length ? 'done' : 'pending',
    },
    emoji: content.emoji.map((_, i) => ({
      hintsRevealed: 0 as const,
      attempts: i < solved ? 1 : 0,
      status: i < solved ? ('done' as const) : ('pending' as const),
    })),
    quoteSeen: false,
    ornamentShown: false,
    ...extra,
  }
}

const save = (entries: Record<number, DayProgress>): SaveData => ({ version: 1, days: entries })

describe('mergeSaves', () => {
  test('a csak az egyik eszközön megnyitott napok mind megmaradnak', () => {
    const merged = mergeSaves(days, save({ 1: dayWith(1, 1, 0) }), save({ 2: dayWith(2, 0, 1) }))
    expect(Object.keys(merged.days).map(Number).sort()).toEqual([1, 2])
    expect(merged.version).toBe(1)
  })

  test('közös napnál a több pontot érő változat marad', () => {
    const merged = mergeSaves(days, save({ 3: dayWith(3, 1, 0) }), save({ 3: dayWith(3, 3, 1) }))
    expect(merged.days[3].quiz.answers.filter((a) => a !== null)).toHaveLength(3)
    expect(merged.days[3].emoji[0].status).toBe('done')
  })

  test('egyenlő pontnál a több lezárt lépés nyer, ennél is egyenlőségnél az első', () => {
    const skipped = dayWith(4, 1, 0, { quoteSeen: true })
    const plain = dayWith(4, 1, 0)
    expect(mergeSaves(days, save({ 4: plain }), save({ 4: skipped })).days[4].quoteSeen).toBe(true)

    const a = dayWith(4, 1, 0, { openedAt: '2026-12-04T08:00:00.000Z' })
    const b = dayWith(4, 1, 0, { openedAt: '2026-12-04T09:00:00.000Z', quoteSeen: false })
    expect(mergeSaves(days, save({ 4: a }), save({ 4: b })).days[4]).toEqual(a)
  })

  test('a dísz fent van, ha bármelyiken fent volt; a nyitás ideje a korábbi', () => {
    const early = dayWith(5, 3, 1, { openedAt: '2026-12-05T07:00:00.000Z', ornamentShown: false })
    const late = dayWith(5, 0, 0, { openedAt: '2026-12-05T20:00:00.000Z', ornamentShown: true })
    const merged = mergeSaves(days, save({ 5: late }), save({ 5: early }))
    expect(merged.days[5].openedAt).toBe('2026-12-05T07:00:00.000Z')
    expect(merged.days[5].ornamentShown).toBe(true)
    // A tartalom a több pontot érőből jön.
    expect(merged.days[5].quiz.status).toBe('done')
  })

  test('nem módosítja a bemeneteket', () => {
    const a = save({ 1: dayWith(1, 0, 0) })
    const b = save({ 1: dayWith(1, 3, 1), 2: dayWith(2, 1, 0) })
    const before = JSON.stringify([a, b])
    mergeSaves(days, a, b)
    expect(JSON.stringify([a, b])).toBe(before)
  })
})
