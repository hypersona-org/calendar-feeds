/** When events happen, for the page. */
import { occurrences } from '@hypersona-org/sdk/recurrence'
import type { Happening } from '../../shared/api.ts'
import type { CalendarEvent } from '../calendar/read.ts'
import { momentIn, offsetAt } from '../calendar/zones.ts'

export const DAY = 24 * 60 * 60_000

type Told = Pick<CalendarEvent, 'summary' | 'start' | 'end' | 'allDay' | 'timeZone' | 'recurrence' | 'exceptions'>

/** Each time the events happen between two moments, in order. */
export function happenings(events: Told[], from: number, to: number, timeZone: string): Happening[] {
  return events
    .flatMap(event => timesOf(event, from, to, timeZone).map(time => ({ title: event.summary, ...time, ...(event.allDay ? { allDay: true as const } : {}) })))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
}

function timesOf(event: Told, from: number, to: number, timeZone: string) {
  return occurrences(event, { from: new Date(from), to: new Date(to), timeZone })
}

/** The first of these events' times from a moment on: at least as many as asked, when there are that many within some years. */
export function firstOf(events: Told[], from: number, count: number, timeZone: string): Happening[] {
  let found: Happening[] = []
  for (const days of [35, 400, 2_000]) {
    found = happenings(events, from, from + days * DAY, timeZone)
    if (found.length >= count) break
  }
  return found.slice(0, count)
}

/** When a series happens first from a moment on, or null when that is not within some years. */
function nextOf(event: Told, from: number, timeZone: string): number | null {
  const [first] = firstOf([event], from, 1, timeZone)
  return first === undefined ? null : Date.parse(first.start)
}

/** The page shows this many days. */
export const SHOWN = 28 * DAY
/** A synced calendar holds the events that come in this time, so that they are still there when they are looked up again. */
const AHEAD = SHOWN + 8 * DAY
/** Events of one calendar that are read for the page. */
export const MOST_SHOWN = 100

/** The events that go on or happen in the coming weeks, and the first one after that. */
export function upcomingOf<T extends { event: CalendarEvent }>(held: T[], now: number, timeZone: string): T[] {
  const today = dayStart(now, timeZone)
  const coming = held.flatMap((one) => {
    const { start, end, recurrence } = one.event
    const next = recurrence !== undefined ? nextOf(one.event, today, timeZone) : Date.parse(end ?? start) >= today ? Date.parse(start) : null
    return next === null ? [] : [{ one, next }]
  }).sort((a, b) => a.next - b.next)
  const later = coming.findIndex(({ next }) => next >= today + AHEAD)
  return coming.slice(0, Math.min(later === -1 ? coming.length : later + 1, MOST_SHOWN)).map(({ one }) => one)
}

/** Midnight at the start of the day it is in a time zone. */
export function dayStart(now: number, timeZone: string): number {
  const shown = new Date(now + offsetAt(now, timeZone) * 60_000)
  return momentIn({ year: shown.getUTCFullYear(), month: shown.getUTCMonth() + 1, day: shown.getUTCDate(), hour: 0, minute: 0, second: 0 }, timeZone)
}
