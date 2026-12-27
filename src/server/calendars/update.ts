/**
 * Brings a calendar's events up to date: it reads the calendar's link, works out what changed since the last time and
 * writes that to the person's Hypersona. It may be broken off at any moment. What was written is remembered at once, so
 * the next update goes on where this one stopped.
 */
import { createHash, randomInt } from 'node:crypto'
import { HOLIDAYS_LINK, type LinkProblem } from '../../shared/api.ts'
import { belgianHolidays } from '../calendar/holidays.ts'
import { CalendarError, readCalendar, type CalendarEvent, type Reading } from '../calendar/read.ts'
import { openLink, type Internet, type Version } from '../link/open.ts'
import { OWN_DOMAINS } from '../link/source.ts'
import { keptOf, planUpdate, type Kept } from '../update/plan.ts'
import { DAY } from './agenda.ts'
import { parallel } from './parallel.ts'
import { dataOf, eventOf, type PersonaStorage, type SyncedCalendar } from './storage.ts'
import type { CalendarStore, KeptEvent, Row } from './store.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
/** Events of one calendar. */
export const MOST_EVENTS = 2_000
/** After this long without a calendar behind it, a link is no longer tried. */
const PATIENCE = 14 * DAY
/** What a website says when the link itself is wrong. A website that is only down says none of these. */
const WRONG_LINK = new Set<LinkProblem>(['not_a_link', 'not_public', 'not_a_calendar', 'gone', 'not_shared', 'too_large'])

export type Read = { reading: Reading, version: Version | undefined } | { problem: LinkProblem } | 'unchanged'

/** Reads a link, or the holidays that stand for one. */
export async function readLink(link: string, { internet, now, timeZone, version }: { internet: Internet, now: number, timeZone: string, version?: Version | undefined }): Promise<Read> {
  const today = new Date(now)
  if (link === HOLIDAYS_LINK) return { reading: belgianHolidays(today), version: undefined }
  const opened = await openLink(link, { internet, ownDomains: OWN_DOMAINS, version })
  if (opened.state === 'unchanged') return 'unchanged'
  if (opened.state === 'failed') return { problem: opened.problem }
  try {
    return { reading: readCalendar(opened.text, { timeZone, now: today, from: new Date(now - 365 * DAY), most: MOST_EVENTS }), version: opened.version }
  }
  catch (error) {
    if (!(error instanceof CalendarError)) throw error
    // Half a calendar is what a website sends when something is wrong there.
    return { problem: error.code === 'incomplete' ? 'unreachable' : error.code }
  }
}

/** Whether the person has to replace the link: it was wrong for a day, or nothing came from it for two weeks. */
export function needsLink({ problem, failing }: Pick<Row, 'problem' | 'failing'>, now: number): boolean {
  if (problem === undefined || failing === undefined) return false
  return now - failing >= (WRONG_LINK.has(problem) ? DAY : PATIENCE)
}

export interface Surroundings { store: CalendarStore, internet: Internet, now: () => number }

/** One update of one calendar, whose link is in `synced`. */
export async function update(row: Row, synced: SyncedCalendar, storage: PersonaStorage, { store, internet, now }: Surroundings): Promise<void> {
  const { id, timeZone } = row
  const read = await readLink(synced.data.link, { internet, now: now(), timeZone, version: row.version })
  if (!store.get(id)) return
  if (read !== 'unchanged' && 'problem' in read) return failed(row, read.problem, store, now())
  const told = { added: 0, changed: 0, removed: 0 }
  let version = row.version
  let doubtful: number | undefined
  if (read !== 'unchanged') {
    const { reading } = read
    const events = reading.events.map(event => ({ ...event, key: hidden(id, event.key) }))
    const unreadableNames = reading.unreadableNames.map(name => hidden(id, name))
    if (!row.settled) await settle(row, events, storage, store)
    const plan = planUpdate(store.events(id), { ...reading, events, unreadableNames }, new Date(now()), row.doubtful === undefined ? undefined : new Date(row.doubtful))
    for (const { from, to } of plan.rename) store.rename(id, from, to)
    await write(row, plan, storage, store, told)
    // A calendar that is not believed yet is read whole again.
    version = plan.doubtful ? undefined : read.version
    if (plan.doubtful) doubtful = row.doubtful ?? now()
  }
  store.tell(id, now(), told)
  store.change(id, { version, doubtful, updated: now(), problem: undefined, failing: undefined, failures: 0, run: undefined, due: soon(now()) })
}

async function write(row: Row, plan: ReturnType<typeof planUpdate>, storage: PersonaStorage, store: CalendarStore, told: { added: number, changed: number, removed: number }): Promise<void> {
  const { id, resource, folder } = row
  const kept = new Map(store.events(id).map(event => [event.key, event]))
  const run = store.run(id)
  const put = (event: CalendarEvent, at: string) => store.put(id, remembered(id, event, at))
  const add = async (event: CalendarEvent) => put(event, await storage.addEvent(folder, dataOf(event, resource), `${run}-${event.key}`))

  await parallel(plan.add, async (event) => {
    if (!store.get(id)) return
    await add(event)
    told.added++
  })
  await parallel(plan.change, async (event) => {
    if (!store.get(id)) return
    const at = kept.get(event.key)!.resource
    if (await storage.changeEvent(at, dataOf(event, resource))) put(event, at)
    else await add(event)
    told.changed++
  })
  await parallel(plan.remove, async (key) => {
    if (!store.get(id)) return
    await storage.removeEvent(kept.get(key)!.resource, resource)
    store.forget(id, key)
    told.removed++
  })
}

/**
 * Looks at what a folder already held before its calendar's first update, so that a calendar that is followed again does
 * not add everything twice. The events that name this calendar are its own. One that names a calendar that was removed
 * is taken over when this calendar tells about it too; any other stays as the person left it.
 */
async function settle(row: Row, events: CalendarEvent[], storage: PersonaStorage, store: CalendarStore): Promise<void> {
  const told = new Set(events.map(({ key }) => key))
  const others = new Map<string, Promise<boolean>>()
  const isGone = (calendar: string) => {
    if (!others.has(calendar)) others.set(calendar, storage.calendar(calendar).then(found => found === undefined))
    return others.get(calendar)!
  }
  for (const { resource, data } of await storage.events(row.folder)) {
    const read = eventOf(data)
    const event = { ...read, key: hidden(row.id, read.key) }
    if (data.calendar !== row.resource) {
      if (data.calendar === undefined || !told.has(event.key) || !await isGone(data.calendar)) continue
      await storage.takeEvent(resource, row.resource)
    }
    store.put(row.id, remembered(row.id, event, resource))
  }
  store.change(row.id, { settled: true })
}

function failed(row: Row, problem: LinkProblem, store: CalendarStore, now: number): void {
  const failing = row.failing ?? now
  store.tell(row.id, now, { problem })
  store.change(row.id, {
    problem,
    failing,
    failures: row.failures + 1,
    // A website that has a problem is not asked every hour. After two weeks the person has to give a new link.
    due: now - failing >= PATIENCE ? undefined : now + Math.min(HOUR * 2 ** row.failures, DAY),
  })
}

/** An hour from now, give or take, so that calendars added together are not read together for ever. */
export function soon(now: number): number {
  return now + HOUR + randomInt(-5 * MINUTE, 5 * MINUTE)
}

/** What the app remembers of an event that is in Hypersona. */
function remembered(calendar: string, event: CalendarEvent, resource: string): KeptEvent {
  const kept: Kept = keptOf(event)
  const over = kept.repeats === 'no' ? Date.parse(event.end ?? event.start) : null
  return { ...kept, name: event.uid === undefined ? kept.name : hidden(calendar, event.uid), over, next: kept.begins, resource }
}

/** A name of an event as the app remembers it. What a calendar gives can hold words of the event, so that is not kept. */
function hidden(calendar: string, name: string): string {
  return createHash('sha256').update(`${calendar} ${name}`).digest('base64url').slice(0, 22)
}
