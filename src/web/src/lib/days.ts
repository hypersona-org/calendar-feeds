/** Days and times in words, as the person who looks reads them. */
import type { Calendar, Colour, Found, Happening } from '../../../shared/api.ts'

const DAY = 24 * 60 * 60_000
const words = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', options)
const WEEKDAY = words({ weekday: 'long' })
const SHORT_WEEKDAY = words({ weekday: 'short' })
const TIME = words({ hour: '2-digit', minute: '2-digit' })
const DATE = words({ day: 'numeric', month: 'long' })
const SHORT_MONTH = words({ month: 'short' })
const MONTH = words({ month: 'long' })
const MONTH_AND_YEAR = words({ month: 'long', year: 'numeric' })

/** Midnight of a day here, a number of days after a moment. */
export function dayOf(at: Date, after = 0): Date {
  return new Date(at.getFullYear(), at.getMonth(), at.getDate() + after)
}

/** When something starts. A whole day is the same day wherever one looks, so its date is read as it is written. */
export function startOf({ start, allDay }: Happening): Date {
  return allDay ? writtenDay(start) : new Date(start)
}

/** The last day something takes. */
export function lastDayOf(happening: Happening): Date {
  const first = dayOf(startOf(happening))
  if (happening.end === undefined) return first
  const end = happening.allDay ? writtenDay(happening.end) : new Date(happening.end)
  // It ends at midnight after its last day.
  const last = dayOf(new Date(end.getTime() - 1))
  return last > first ? last : first
}

/** Whether something is still to come, or going on. */
export function isComing(event: Happening, now: Date): boolean {
  return event.allDay ? lastDayOf(event) >= dayOf(now) : new Date(event.end ?? event.start) >= now
}

/** "09:30", or nothing for a whole day. */
export function timeWords(event: Happening): string | undefined {
  return event.allDay ? undefined : TIME.format(startOf(event))
}

function writtenDay(value: string): Date {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number) as [number, number, number]
  return new Date(year, month - 1, day)
}

function daysBetween(from: Date, to: Date): number {
  return Math.round((dayOf(to).getTime() - dayOf(from).getTime()) / DAY)
}

export interface Shown extends Happening { key: string, colour: Colour, time?: string }

export interface Day { name: string, number: number, today: boolean, events: Shown[] }

/** Something that takes whole days, drawn as a bar over them. */
export interface Bar extends Shown { from: number, to: number, lane: number }

export interface Days { days: Day[], bars: Bar[], lanes: number }

/** What the calendars hold in the coming days, from today or from a number of days after it. */
export function comingDays(calendars: Calendar[], now: Date, count: number, after = 0): Days {
  const opening = dayOf(now, after)
  const days = Array.from({ length: count }, (_, index): Day => {
    const date = dayOf(opening, index)
    const today = index + after === 0
    return { name: today ? 'Today' : SHORT_WEEKDAY.format(date), number: date.getDate(), today, events: [] }
  })
  const bars: Bar[] = []
  const lanes: number[] = []
  const all = calendars
    .flatMap(({ id, colour, coming }) => coming.map((event, index) => ({ ...event, key: `${id} ${index}`, colour })))
    .sort((a, b) => startOf(a).getTime() - startOf(b).getTime())

  for (const event of all) {
    const from = daysBetween(opening, startOf(event))
    const to = daysBetween(opening, lastDayOf(event))
    if (to < 0 || from >= count) continue
    if (event.allDay || (to > from && lengthOf(event) >= DAY)) {
      const first = Math.max(0, from)
      const free = lanes.findIndex(taken => taken < first)
      const lane = free < 0 ? lanes.length : free
      lanes[lane] = Math.min(to, count - 1)
      bars.push({ ...event, from: first, to: lanes[lane], lane })
    }
    else if (from >= 0) {
      days[from]!.events.push({ ...event, time: TIME.format(startOf(event)) })
    }
  }
  return { days, bars, lanes: lanes.length }
}

function lengthOf({ start, end }: Happening): number {
  return end === undefined ? 0 : Date.parse(end) - Date.parse(start)
}

/** Which of the coming 28 days hold something. */
export function busyDays(coming: Happening[], now: Date): boolean[] {
  const busy = Array<boolean>(28).fill(false)
  for (const event of coming) {
    const last = Math.min(27, daysBetween(now, lastDayOf(event)))
    for (let day = Math.max(0, daysBetween(now, startOf(event))); day <= last; day++) busy[day] = true
  }
  return busy
}

/** "Tomorrow, 09:30", "Tuesday, 19:00" or "Monday 4 January". */
export function whenWords(event: Happening, now: Date): string {
  const start = startOf(event)
  const days = daysBetween(now, start)
  if (days > 6) return `${WEEKDAY.format(start)} ${DATE.format(start)}`
  const day = days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : WEEKDAY.format(start)
  return event.allDay || days < 0 ? day : `${day}, ${TIME.format(start)}`
}

/** "Saturday, 10:15", "Saturday and Sunday" or "Monday to Friday". */
export function daysWords(event: Happening): string {
  const start = startOf(event)
  const last = lastDayOf(event)
  const days = daysBetween(start, last)
  if (days === 0) return event.allDay ? WEEKDAY.format(start) : `${WEEKDAY.format(start)}, ${TIME.format(start)}`
  if (days > 6) return `Until ${DATE.format(last)}`
  return `${WEEKDAY.format(start)} ${days === 1 ? 'and' : 'to'} ${WEEKDAY.format(last)}`
}

export function dateTile(event: Happening): { day: number, month: string, weekday: string } {
  const start = startOf(event)
  return { day: start.getDate(), month: SHORT_MONTH.format(start), weekday: SHORT_WEEKDAY.format(start) }
}

/** "Updated 12 minutes ago", and from a day on "Last updated on 26 December". */
/** What is happening to a calendar that is being updated. */
export function busyWords({ updated }: Pick<Calendar, 'updated'>): string {
  return updated === undefined ? 'Adding its events…' : 'Updating…'
}

export function updatedWords(updated: string | undefined, now: Date): string {
  if (updated === undefined) return 'Not updated yet'
  const at = new Date(updated)
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000)
  if (minutes < 1) return 'Updated just now'
  if (minutes < 60) return `Updated ${many(minutes, 'minute')} ago`
  if (minutes < 24 * 60) return `Updated ${many(Math.floor(minutes / 60), 'hour')} ago`
  return lastUpdatedWords(updated)
}

export function lastUpdatedWords(updated: string | undefined): string {
  return updated === undefined ? 'Not updated yet' : `Last updated on ${dateWords(updated)}`
}

/** "Today, 11:40", "Yesterday, 17:00" or "26 December, 17:00". */
export function momentWords(moment: string, now: Date): string {
  const at = new Date(moment)
  const days = daysBetween(at, now)
  return `${days === 0 ? 'Today' : days === 1 ? 'Yesterday' : DATE.format(at)}, ${TIME.format(at)}`
}

export function dateWords(moment: string): string {
  return DATE.format(new Date(moment))
}

/** "48 events, until August" */
export function howMany({ events, until }: Pick<Found, 'events' | 'until'>, now: Date): string {
  if (until === undefined) return many(events, 'event')
  const last = new Date(until)
  if (last < now) return `${many(events, 'event')}, all in the past`
  return `${many(events, 'event')}, until ${(last.getTime() - now.getTime() < 330 * DAY ? MONTH : MONTH_AND_YEAR).format(last)}`
}

export function many(count: number, one: string): string {
  return `${count.toLocaleString('en-GB')} ${one}${count === 1 ? '' : 's'}`
}
