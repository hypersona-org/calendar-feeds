/**
 * Brings a calendar's events up to date: it reads the calendar's link, compares that with the events in the person's
 * Hypersona and writes what changed. The events there are all it compares with, so nothing about them is kept here, and
 * an update that was broken off is simply done again. A calendar that says the same as the last time costs no more than
 * reading its link.
 */
import { randomInt } from 'node:crypto'
import { HOLIDAYS_LINK, type LinkProblem } from '../../shared/api.ts'
import { belgianHolidays } from '../calendar/holidays.ts'
import { keyOf, sharedNames } from '../calendar/names.ts'
import { CalendarError, readCalendar, type CalendarEvent, type Reading } from '../calendar/read.ts'
import { openLink, type Internet, type Version } from '../link/open.ts'
import { OWN_DOMAINS } from '../link/source.ts'
import { keptOf, PATIENCE, planUpdate, printOf } from '../update/plan.ts'
import { DAY, upcomingOf } from './agenda.ts'
import { failureOf, hash, historyOf, isRemoving, isSame, movingOf, noteOf, tokenOf, totalOf, withFailure, withSuccess, zoneOf, type Note } from './going.ts'
import { parallel } from './parallel.ts'
import { dataOf, eventOf, type PersonaStorage, type SyncedCalendar } from './storage.ts'

const MINUTE = 60_000
/** Events of one calendar. */
export const MOST_EVENTS = 2_000
/** The events that come next are worked out again after this long, also when the calendar did not change. */
const FRESH = 7 * DAY

export type Read = { reading: Reading, version: Version | undefined } | { problem: LinkProblem, status?: number } | 'unchanged'

/** Reads a link, or the holidays that stand for one. */
export async function readLink(link: string, { internet, now, timeZone, version }: { internet: Internet, now: number, timeZone: string, version?: Version | undefined }): Promise<Read> {
  const today = new Date(now)
  if (link === HOLIDAYS_LINK) return { reading: belgianHolidays(today), version: undefined }
  const opened = await openLink(link, { internet, ownDomains: OWN_DOMAINS, version })
  if (opened.state === 'unchanged') return 'unchanged'
  if (opened.state === 'failed') return opened
  try {
    return { reading: readCalendar(opened.text, { timeZone, now: today, from: new Date(now - 365 * DAY), most: MOST_EVENTS }), version: opened.version }
  }
  catch (error) {
    if (!(error instanceof CalendarError)) throw error
    // Half a calendar is what a website sends when something is wrong there.
    return { problem: error.code === 'incomplete' ? 'unreachable' : error.code }
  }
}

export interface Surroundings {
  internet: Internet
  now: () => number
  /** Whether the person wants something else by now. Then nothing more is written, and the next update goes on. */
  stopped: () => boolean
  /** Hears how many of the new events were written. */
  written?: (done: number, of: number) => void
}

/** An event with the address it has in Hypersona. */
interface Held { event: CalendarEvent, resource: string }

export async function update({ resource, data }: SyncedCalendar, storage: PersonaStorage, { internet, now, stopped, written }: Surroundings): Promise<void> {
  const timeZone = zoneOf(data)
  const failure = failureOf(data, now())
  const noted = noteOf(data, now())
  // What was not all written has to be compared again, also when the website says that nothing changed.
  const note = typeof noted === 'object' && failure?.problem !== 'not_saved' && now() - noted.at < FRESH ? noted : undefined
  const read = await readLink(data.link, { internet, now: now(), timeZone, version: note?.doubtful === undefined ? note?.version : undefined })
  if (stopped()) return
  if (read !== 'unchanged' && 'problem' in read) {
    if (!failure || !isSame(failure.problem, read.problem)) await storage.changeCalendar(resource, { updates: withFailure(data, now(), read.problem) })
    return
  }
  if (read === 'unchanged' || isKnown(read.reading, note, now())) {
    if (failure) await storage.changeCalendar(resource, latest => ({ updates: withSuccess(latest, now(), { added: 0, changed: 0, removed: 0, total: totalOf(latest, now()) }) }))
    return
  }

  const { version } = read
  const { reading, held } = await compared(resource, read.reading, data.folder, storage)
  // The person or another app put this link in the place of another: this is the calendar now, so it is believed at once.
  const doubtful = noted === 'other' ? 0 : noted?.doubtful
  const plan = planUpdate([...held.values()].map(({ event }) => keptOf(event)), reading, new Date(now()), doubtful === undefined ? undefined : new Date(doubtful))
  const told = await write({ calendar: resource, folder: data.folder, held, plan, storage, stopped, written })
  if (stopped()) return
  const next: Note = plan.doubtful ? { digest: digestOf(read.reading), at: now(), doubtful: doubtful || now() } : { digest: digestOf(read.reading), at: now(), version }
  const isNews = failure !== undefined || historyOf(data, now()).length === 0 || told.added + told.changed + told.removed > 0
  await storage.changeCalendar(resource, latest => isRemoving(latest) || movingOf(latest) ? {} : ({
    syncToken: tokenOf(data.link, next),
    upcoming: upcomingOf([...held.values()], now(), timeZone).map(one => one.resource),
    ...(isNews ? { updates: withSuccess(latest, now(), { ...told, total: held.size }) } : {}),
  }))
}

/** Whether a calendar says just what it said when it was last read, and there is nothing left to do about it. */
function isKnown(reading: Reading, note: Note | undefined, now: number): boolean {
  if (note === undefined || note.digest !== digestOf(reading)) return false
  return note.doubtful === undefined || now - note.doubtful < PATIENCE
}

/** By their characters alone, so that the order is the same wherever this runs. */
const byCode = (one: string, other: string): number => (one < other ? -1 : Number(one > other))

/** The same for every calendar that says the same, in whatever order and under whatever names. */
function digestOf({ events, unreadable }: Reading): string {
  return hash([unreadable, ...events.map(printOf).sort(byCode)].join(' '))
}

/**
 * The events that a folder holds of a calendar, by their key. The events that name this calendar are its own. One that
 * names a calendar that was removed is taken over when this calendar tells about it too. Any other stays as the person
 * left it.
 *
 * As soon as two events share a UID, in the calendar or in the folder, the ones there are and the ones it tells about get
 * their start in their name as well.
 */
async function compared(calendar: string, read: Reading, folder: string, storage: PersonaStorage): Promise<{ reading: Reading, held: Map<string, Held> }> {
  const inFolder = (await storage.events(folder)).map(({ resource, data }) => ({ resource, event: eventOf(data), of: data.calendar }))
  const own = inFolder.filter(({ of }) => of === calendar).map(({ event }) => event)
  const shared = new Set([...sharedNames(read.events), ...sharedNames(own)])
  const named = (event: CalendarEvent) => ({ ...event, key: keyOf(event, shared) })
  const all = inFolder.map(one => ({ ...one, event: named(one.event) }))
  const reading = { ...read, events: [...new Map(read.events.map(named).map(event => [event.key, event])).values()] }
  const held = new Map<string, Held>()
  for (const { resource, event, of } of all) {
    if (of === calendar && !held.has(event.key)) held.set(event.key, { resource, event })
  }
  const told = new Set(reading.events.map(({ key }) => key))
  const others = new Map<string, Promise<boolean>>()
  // An address outside this storage names no calendar that was here.
  const isGone = (other: string) => {
    if (!storage.holds(other)) return false
    if (!others.has(other)) others.set(other, storage.calendar(other).then(found => found === undefined))
    return others.get(other)!
  }
  for (const { resource, event, of } of all) {
    if (of === undefined || of === calendar || held.has(event.key) || !told.has(event.key) || !await isGone(of)) continue
    await storage.takeEvent(resource, calendar)
    held.set(event.key, { resource, event })
  }
  return { reading, held }
}

/** Writes a plan, and changes `held` to what the folder holds after it. */
async function write({ calendar, folder, held, plan, storage, stopped, written }: { calendar: string, folder: string, held: Map<string, Held>, plan: ReturnType<typeof planUpdate>, storage: PersonaStorage, stopped: () => boolean, written: Surroundings['written'] | undefined }): Promise<{ added: number, changed: number, removed: number }> {
  const told = { added: 0, changed: 0, removed: 0 }
  const add = async (event: CalendarEvent) => {
    held.set(event.key, { event, resource: await storage.addEvent(folder, dataOf(event, calendar)) })
  }
  written?.(0, plan.add.length)
  await parallel(plan.add, async (event) => {
    if (stopped()) return
    await add(event)
    told.added++
    written?.(told.added, plan.add.length)
  })
  await parallel(plan.change, async (event) => {
    if (stopped()) return
    const { resource } = held.get(event.key)!
    if (await storage.changeEvent(resource, dataOf(event, calendar))) held.set(event.key, { event, resource })
    else await add(event)
    told.changed++
  })
  await parallel(plan.remove, async (key) => {
    if (stopped()) return
    await storage.removeEvent(held.get(key)!.resource, calendar)
    held.delete(key)
    told.removed++
  })
  return told
}

/** An hour from now, give or take, so that the calendars of many people are not read together for ever. */
export function soon(now: number): number {
  return now + 60 * MINUTE + randomInt(-5 * MINUTE, 5 * MINUTE)
}
