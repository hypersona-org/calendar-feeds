/**
 * Works out what an update has to do: which events are new, changed or gone since the last one. It writes nothing.
 *
 * Taking events away is what can hurt, so an event only goes when the calendar shows that it is gone. Calendars leave
 * out what is over, websites answer with an empty or half a calendar when something is wrong there, and some give every
 * event another name at every reading.
 */
import { createHash } from 'node:crypto'
import type { CalendarEvent, Reading } from '../calendar/read.ts'

/** What is remembered of an event that was written. */
export interface Kept {
  key: string
  /** The event's own name in the calendar, or its key when it has none. The times of one series share it. */
  name: string
  /** What the event said, as `printOf` gives it. */
  print: string
  /** When it begins, in milliseconds. */
  begins: number
  /** Whether it repeats, and then until some day or without an end. */
  repeats: 'no' | 'until' | 'always'
}

export interface Plan {
  add: CalendarEvent[]
  change: CalendarEvent[]
  /** Keys of events that are gone. */
  remove: string[]
  /** Events that stayed the same under another key. Only what is remembered changes. */
  rename: { from: string, to: string }[]
  /** The calendar suddenly misses most of its events: nothing is added or taken away this time. */
  doubtful: boolean
}

const DAY = 24 * 60 * 60_000
/** Fewer events than this can go at once without a doubt. */
const FEW = 5
/** A calendar that stays this small for so long really is. */
export const PATIENCE = 7 * DAY

type Told = Pick<Reading, 'events' | 'unreadable' | 'unreadableNames' | 'fullFrom'>

/**
 * @param doubtfulSince when the calendar began to miss most of its events, when it did at the last update too
 */
export function planUpdate(kept: Kept[], reading: Told, now: Date, doubtfulSince?: Date): Plan {
  const { events } = reading
  const found = new Map(events.map(event => [event.key, event]))
  const known = new Map(kept.map(one => [one.key, one]))
  const change = events.filter(event => known.has(event.key) && known.get(event.key)!.print !== printOf(event))
  const fresh = events.filter(event => !known.has(event.key))
  const missing = kept.filter(({ key }) => !found.has(key))

  const { add, rename, gone } = renamed(fresh, missing)
  const told = tells(reading, now.getTime())
  const remove = gone.filter(told).map(({ key }) => key)

  const most = remove.length >= FEW && remove.length > kept.filter(told).length / 2
  const waited = doubtfulSince !== undefined && now.getTime() - doubtfulSince.getTime() >= PATIENCE
  // An empty calendar never takes anything away: a website that lost its calendar looks just like it.
  const doubtful = remove.length > 0 && (events.length === 0 || (most && !waited))
  return doubtful ? { add: [], change, remove: [], rename, doubtful } : { add, change, remove, rename, doubtful }
}

/**
 * Whether the calendar would still tell about an event, so that it is gone when it is missing. Some calendars leave out
 * what is over, others what began before today or last week, so an event that has begun is never taken for gone. A series
 * may still have times to come: it is gone when the calendar tells about something that was over before it began.
 */
function tells({ events, unreadable, unreadableNames, fullFrom }: Told, now: number): (event: Kept) => boolean {
  // An event nobody can read and without a name can be any of them.
  if (unreadable > unreadableNames.length) return () => false
  const broken = new Set(unreadableNames)
  const full = fullFrom === undefined ? Number.POSITIVE_INFINITY : Date.parse(fullFrom)
  let first = now
  for (const { start, end, recurrence } of events) {
    if (recurrence === undefined) first = Math.min(first, Date.parse(end ?? start))
  }
  const from = { no: now, until: first, always: Number.NEGATIVE_INFINITY }
  return ({ name, begins, repeats }) => !broken.has(name) && begins < full && begins >= from[repeats]
}

/** Finds the new events that say just what a missing one said. */
function renamed(fresh: CalendarEvent[], missing: Kept[]): { add: CalendarEvent[], rename: Plan['rename'], gone: Kept[] } {
  const byPrint = new Map<string, Kept[]>()
  for (const one of missing) {
    const same = byPrint.get(one.print)
    if (same) same.push(one)
    else byPrint.set(one.print, [one])
  }
  const add: CalendarEvent[] = []
  const rename: Plan['rename'] = []
  for (const event of fresh) {
    const same = byPrint.get(printOf(event))?.pop()
    if (same) rename.push({ from: same.key, to: event.key })
    else add.push(event)
  }
  return { add, rename, gone: [...byPrint.values()].flat() }
}

/** What to remember of an event once it is written. */
export function keptOf(event: CalendarEvent): Kept {
  const { key, uid, start, recurrence } = event
  return { key, name: uid ?? key, print: printOf(event), begins: Date.parse(start), repeats: repeatsOf(recurrence) }
}

function repeatsOf(rule: string | undefined): Kept['repeats'] {
  if (rule === undefined) return 'no'
  return /(?:^|;)(?:COUNT|UNTIL)=/u.test(rule) ? 'until' : 'always'
}

/** Two events have the same print when they say the same, whatever name the calendar gives them. */
function printOf(event: CalendarEvent): string {
  const ordered = Object.entries(event)
    .filter(([field]) => field !== 'key' && field !== 'uid')
    .sort(([a], [b]) => a < b ? -1 : 1)
  return createHash('sha256').update(JSON.stringify(ordered)).digest('base64url').slice(0, 22)
}
