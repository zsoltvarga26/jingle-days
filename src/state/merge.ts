import type { DayContent } from '../content/types'
import type { DayProgress, SaveData } from './progress'
import { correctAnswers } from './score'

/** Egy nap pontjai: helyes kvízválaszok + megfejtett rejtvények. */
function dayPoints(content: DayContent | undefined, day: DayProgress): number {
  const quiz = content ? correctAnswers(content.quiz, day.quiz) : 0
  return quiz + day.emoji.filter((p) => p.status === 'done').length
}

/** Mennyi lépés zárult le egy napon (megválaszolt kérdés, nem függő rejtvény, elolvasott idézet). */
function dayProgressCount(day: DayProgress): number {
  return (
    day.quiz.answers.filter((a) => a !== null).length +
    day.emoji.filter((p) => p.status !== 'pending').length +
    (day.quoteSeen ? 1 : 0)
  )
}

/**
 * Két eszköz mentésének összefésülése belépéskor. A megnyitott napok összeadódnak; ha egy nap
 * mindkettőben szerepel, az a változat marad, amelyikben több pont van, egyenlőségnél amelyikben
 * több lépés zárult le, ennél is egyenlőségnél az elsőként megadott (`primary`). A dísz akkor
 * van a fán, ha bármelyik eszközön felkerült, a nyitás ideje a korábbi.
 */
export function mergeSaves(
  content: readonly DayContent[],
  primary: SaveData,
  secondary: SaveData,
): SaveData {
  const byDay = new Map(content.map((day) => [day.day, day]))
  const days: Record<number, DayProgress> = { ...primary.days }

  for (const [key, other] of Object.entries(secondary.days)) {
    const day = Number(key)
    const mine = days[day]
    if (!mine) {
      days[day] = other
      continue
    }
    const dayContent = byDay.get(day)
    const minePoints = dayPoints(dayContent, mine)
    const otherPoints = dayPoints(dayContent, other)
    const otherWins =
      otherPoints > minePoints ||
      (otherPoints === minePoints && dayProgressCount(other) > dayProgressCount(mine))
    const winner = otherWins ? other : mine
    days[day] = {
      ...winner,
      openedAt: mine.openedAt < other.openedAt ? mine.openedAt : other.openedAt,
      ornamentShown: mine.ornamentShown || other.ornamentShown,
    }
  }

  return { version: 1, days }
}
