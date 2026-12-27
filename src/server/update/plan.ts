/**
 * Works out what an update has to do: which events are new, changed or gone since the last one. It writes nothing.
 *
 * Taking events away is what can hurt, so an event only goes when the calendar shows that it is gone. Calendars leave
 * out what is over, websites answer with an empty or half a calendar when something is wrong there, and some give every
 * event another name at every reading.
 */
import { createHash } from 'node:crypto'
import { lastOf, type CalendarEvent } from '../calendar/read.ts'

/** What is remembered of an event that was written. */
export interface Kept {
  key: string
  /** What the event said, as `printOf` gives it. */
  print: string
  /** When it is over, in milliseconds, or null when it goes on without a known end. */
  over: number | null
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

/**
 * @param doubtfulSince when the calendar began to miss most of its events, when it did at the last update too
 */
export function planUpdate(kept: Kept[], events: CalendarEvent[], now: Date, doubtfulSince?: Date): Plan {
  const found = new Map(events.map(event => [event.key, event]))
  const known = new Map(kept.map(one => [one.key, one]))
  const change = events.filter(event => known.has(event.key) && known.get(event.key)!.print !== printOf(event))
  const fresh = events.filter(event => !known.has(event.key))
  const missing = kept.filter(({ key }) => !found.has(key))

  const { add, rename, gone } = renamed(fresh, missing)

  // The calendar tells about everything from here on. Of what was over before, it may just have stopped telling.
  const tells = Math.min(now.getTime(), ...events.map(event => overOf(event) ?? Number.POSITIVE_INFINITY))
  const told = ({ over }: Kept) => over === null || over > tells
  const remove = gone.filter(told).map(({ key }) => key)

  const most = remove.length >= FEW && remove.length > kept.filter(told).length / 2
  const waited = doubtfulSince !== undefined && now.getTime() - doubtfulSince.getTime() >= PATIENCE
  // An empty calendar never takes anything away: a website that lost its calendar looks just like it.
  const doubtful = remove.length > 0 && (events.length === 0 || (most && !waited))
  return doubtful ? { add: [], change, remove: [], rename, doubtful } : { add, change, remove, rename, doubtful }
}

/** Finds the new events that say just what a missing one said. */
function renamed(fresh: CalendarEvent[], missing: Kept[]): { add: CalendarEvent[], rename: Plan['rename'], gone: Kept[] } {
  const byPrint = new Map<string, Kept[]>()
  for (const one of missing) byPrint.set(one.print, [...byPrint.get(one.print) ?? [], one])
  const add: CalendarEvent[] = []
  const rename: Plan['rename'] = []
  for (const event of fresh) {
    const same = byPrint.get(printOf(event))?.shift()
    if (same) rename.push({ from: same.key, to: event.key })
    else add.push(event)
  }
  return { add, rename, gone: [...byPrint.values()].flat() }
}

/** What to remember of an event once it is written. */
export function keptOf(event: CalendarEvent): Kept {
  return { key: event.key, print: printOf(event), over: overOf(event) }
}

/** Two events have the same print when they say the same, whatever name the calendar gives them. */
function printOf(event: CalendarEvent): string {
  const ordered = Object.entries(event)
    .filter(([field]) => field !== 'key' && field !== 'uid')
    .sort(([a], [b]) => a < b ? -1 : 1)
  return createHash('sha256').update(JSON.stringify(ordered)).digest('base64url').slice(0, 22)
}

/** When an event is over, by the same measure as the reader, which leaves out what was over long ago. */
function overOf({ start, end, recurrence }: CalendarEvent): number | null {
  const at = Date.parse(start)
  const over = (recurrence === undefined ? at : lastOf(recurrence, at)) + (end === undefined ? 0 : Date.parse(end) - at)
  return Number.isFinite(over) ? over : null
}
