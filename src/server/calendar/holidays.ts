/** The ten public holidays of Belgium, worked out here: something to try the app with for who has no link at hand. */
import type { CalendarEvent, Reading } from './read.ts'
import { momentIn, written } from './zones.ts'

const DAY = 24 * 60 * 60_000
const ZONE = 'Europe/Brussels'

const FIXED: [id: string, name: string, month: number, day: number][] = [
  ['new-year', 'New Year’s Day', 1, 1],
  ['labour-day', 'Labour Day', 5, 1],
  ['national-day', 'Belgian National Day', 7, 21],
  ['assumption', 'Assumption of Mary', 8, 15],
  ['all-saints', 'All Saints’ Day', 11, 1],
  ['armistice', 'Armistice Day', 11, 11],
  ['christmas', 'Christmas Day', 12, 25],
]
const AFTER_EASTER: [id: string, name: string, days: number][] = [
  ['easter-monday', 'Easter Monday', 1],
  ['ascension', 'Ascension Day', 39],
  ['whit-monday', 'Whit Monday', 50],
]

/** The holidays of this year and the next two, in order. */
export function belgianHolidays(now: Date): Reading {
  const events = [0, 1, 2].flatMap((later) => {
    const year = now.getUTCFullYear() + later
    const easter = easterOf(year)
    return [
      ...FIXED.map(([id, name, month, day]) => holiday(id, name, Date.UTC(year, month - 1, day))),
      ...AFTER_EASTER.map(([id, name, days]) => holiday(id, name, easter + days * DAY)),
    ].sort((a, b) => a.start < b.start ? -1 : 1)
  })
  return { name: 'Belgian public holidays', events, unreadable: 0, unreadableNames: [], leftOut: 0 }
}

function holiday(id: string, summary: string, day: number): CalendarEvent {
  const key = `${id}-${new Date(day).getUTCFullYear()}`
  return { key, uid: key, summary, start: midnight(day), end: midnight(day + DAY), allDay: true, timeZone: ZONE }
}

function midnight(day: number): string {
  const date = new Date(day)
  return written(momentIn({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), hour: 0, minute: 0, second: 0 }, ZONE), ZONE)
}

/** Easter Sunday in the Gregorian calendar (Meeus, Jones and Butcher). */
function easterOf(year: number): number {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30
  const e = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - d - (c % 4)) % 7
  const f = Math.floor((a + 11 * d + 22 * e) / 451)
  const g = d + e - 7 * f + 114
  return Date.UTC(year, Math.floor(g / 31) - 1, (g % 31) + 1)
}
