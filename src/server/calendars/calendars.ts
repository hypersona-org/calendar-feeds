/**
 * The calendars of one person: what the page asks for and changes, and the updates while they are away. It runs in the
 * person's own database object, so two things never happen to one calendar at once.
 */
import { COLOURS, HOLIDAYS_LINK, type Calendar, type CalendarDetails, type Colour, type Folder, type Found, type Home, type Look, type LookAt, type LinkProblem, type NewCalendar } from '../../shared/api.ts'
import { refused, type Hypersona } from '../auth/hypersona.ts'
import type { CalendarEvent } from '../calendar/read.ts'
import { addressOf } from '../link/address.ts'
import type { Internet } from '../link/open.ts'
import { OWN_DOMAINS, sourceOf } from '../link/source.ts'
import type { Log } from '../log.ts'
import type { PersonStore } from '../person/store.ts'
import { DAY, dayStart, firstOf, happenings, nextOf } from './agenda.ts'
import { parallel } from './parallel.ts'
import { eventOf, FolderGone, PersonaStorage, type SyncedCalendar, type Wait } from './storage.ts'
import type { CalendarStore, KeptEvent, Row } from './store.ts'
import { needsLink, readLink, soon, update } from './update.ts'

export interface Surroundings {
  people: PersonStore
  store: CalendarStore
  hypersona: Hypersona
  internet: Internet
  /** The app's own address. */
  address: string
  log: Log
  now: () => number
  wait: Wait
  /** Has `work` called at a moment, instead of at the one before. */
  wake: (at: number) => void
}

export const MOST_CALENDARS = 20
/** Links a person can have opened in an hour by pressing something. The updates do not count. */
const MOST_OPENED = 60
/** The page shows this many days. */
const SHOWN = 28 * DAY
/** Events of one calendar that are read for the page. */
const MOST_SHOWN = 100
/** One round of updates stops before the platform would stop it. */
const LONGEST_ROUND = 10 * 60_000
/** Someone who presses a button waits this long for the update. It goes on after that. */
const LONGEST_WAIT = 15_000
const MINUTE = 60_000
/** A persona that the app may no longer work on is kept this long, in case the person connects it again. */
const KEPT = 90 * DAY

export type Added = { id: string } | { refused: 'too_many' | 'not_a_link' } | 'not_found'

export class Calendars {
  readonly #with: Surroundings
  readonly #running = new Map<string, Promise<void>>()
  #finding: Promise<void> | undefined
  readonly #storages = new Map<string, PersonaStorage>()
  /** Events that were read from Hypersona, by their address. They are only in memory. */
  readonly #read = new Map<string, { print: string, event: ReturnType<typeof eventOf> }>()

  constructor(surroundings: Surroundings) {
    this.#with = surroundings
  }

  /** What the page shows first. */
  async home(since: number): Promise<Home | undefined> {
    const { people, store } = this.#with
    if (people.ended(since)) return undefined
    await this.#find()
    const calendars = await Promise.all(store.all().filter(({ removing }) => !removing).map(row => this.#shown(row)))
    // Read last: Hypersona may just have said that a persona is no longer connected.
    return { personas: people.personas(since)!, calendars: calendars.map(({ id, ...calendar }) => ({ id, ...calendar, ...(store.get(id)?.allowed ? {} : { state: 'waiting' as const }) })) }
  }

  async details(since: number, id: string): Promise<CalendarDetails | 'not_found' | undefined> {
    const { store } = this.#with
    const row = this.#row(since, id)
    if (typeof row !== 'object') return row
    return { ...await this.#shown(row), events: store.count(id), updates: store.history(id) }
  }

  /** What a link holds, before anything is kept. */
  async look(since: number, { link, timeZone }: LookAt): Promise<Look | undefined> {
    const { people, store, now } = this.#with
    if (people.ended(since)) return undefined
    if (!store.mayOpen(now(), MOST_OPENED)) return { problem: 'busy' }
    return this.#look(link, timeZone)
  }

  async folders(since: number, persona: string): Promise<Folder[] | 'not_found' | undefined> {
    const { people } = this.#with
    if (people.ended(since)) return undefined
    const storage = people.storage(since, persona)
    return storage === undefined ? 'not_found' : this.#reach(persona, () => this.#storage(storage).folders())
  }

  /** Follows a calendar from now on, and waits a moment for its first events. */
  async add(since: number, { link, name, persona, folder, colour, timeZone }: NewCalendar): Promise<Added | undefined> {
    const { people, store, now } = this.#with
    if (people.ended(since)) return undefined
    const at = people.storage(since, persona)
    if (at === undefined) return 'not_found'
    if (store.all().length >= MOST_CALENDARS || !store.mayOpen(now(), MOST_OPENED)) return { refused: 'too_many' }
    const clean = cleaned(link)
    if (typeof clean !== 'string') return { refused: 'not_a_link' }

    const id = await this.#reach(persona, () => this.#added(this.#storage(at), { link: clean, name, persona, folder, colour, timeZone }))
    if (id === 'not_found') return id
    await this.#soon(id)
    return { id }
  }

  async #added(storage: PersonaStorage, { link, name, persona, folder, colour, timeZone }: NewCalendar): Promise<string> {
    const { store, now, address } = this.#with
    const existing = 'id' in folder ? (await storage.folders()).find(({ id }) => id === folder.id) : undefined
    if ('id' in folder && !existing) return 'not_found'
    const into = 'name' in folder ? { id: await storage.addFolder(folder.name), name: folder.name } : existing!
    const { resource } = await storage.addCalendar({ name, link, folder: into.id, color: colour })
    return store.add({
      persona, resource, name, colour, folder: into.id, folderName: into.name, ...sourceOf(link, address), paused: false, timeZone,
      // A new folder holds nothing to take over.
      settled: existing === undefined, due: now(),
    })
  }

  /** Updates a calendar now, unless that was done a minute ago. */
  async updateNow(since: number, id: string): Promise<'done' | 'not_found' | undefined> {
    const { store, now } = this.#with
    const row = this.#row(since, id)
    if (typeof row !== 'object') return row
    const latest = store.history(id)[0]
    if (row.paused || (latest && now() - Date.parse(latest.at) < MINUTE) || !store.mayOpen(now(), MOST_OPENED)) return 'done'
    await this.#soon(id)
    return 'done'
  }

  /** Switches the updates of a calendar off, or on again. */
  async follow(since: number, id: string, following: boolean): Promise<'done' | 'not_found' | undefined> {
    const { store } = this.#with
    const row = this.#row(since, id)
    if (typeof row !== 'object') return row
    const change: Partial<SyncedCalendar['data']> = { paused: !following }
    const done = await this.#reach(row.persona, async () => {
      const storage = this.#storage(row.storage)
      // Whoever deleted the folder gets a new one once they want its events again.
      if (following && !(await storage.folders()).some(folder => folder.id === row.folder)) {
        change.folder = await storage.addFolder(row.folderName)
        store.empty(id)
        store.change(id, { folder: change.folder, version: undefined })
      }
      return await storage.changeCalendar(row.resource, change) ? 'done' : this.#dropped(id)
    })
    if (done === 'not_found') return done
    store.change(id, { paused: !following })
    if (following) await this.#soon(id)
    return done
  }

  /** Follows the calendar behind another link from now on, when there is one. */
  async replaceLink(since: number, id: string, link: string): Promise<{ problem?: LinkProblem } | 'not_found' | undefined> {
    const { store, now, address } = this.#with
    const row = this.#row(since, id)
    if (typeof row !== 'object') return row
    if (!store.mayOpen(now(), MOST_OPENED)) return { problem: 'busy' }
    const look = await this.#look(link, row.timeZone)
    if ('problem' in look) return look
    const clean = cleaned(link) as string
    const done = await this.#reach(row.persona, async () => await this.#storage(row.storage).changeCalendar(row.resource, { link: clean }) ? 'done' : this.#dropped(id))
    if (done === 'not_found') return done
    // An update that began before still has the old link.
    await this.#running.get(id)
    // The person says that this is the calendar now, so it is believed at once, also when most events are others.
    store.change(id, { ...sourceOf(clean, address), version: undefined, problem: undefined, failing: undefined, failures: 0, doubtful: 0 })
    if (!row.paused) await this.#soon(id)
    return {}
  }

  /** Stops following a calendar. Its events stay, or are deleted too. */
  async remove(since: number, id: string, events: 'keep' | 'delete'): Promise<'done' | 'not_found' | undefined> {
    const row = this.#row(since, id)
    if (typeof row !== 'object') return row
    this.#with.store.change(id, { removing: events })
    await this.#running.get(id)
    await this.#soon(id)
    return 'done'
  }

  /** Updates every calendar whose time has come. The platform calls this at the moment that `wake` was given. */
  async work(): Promise<void> {
    const { store, now, wake } = this.#with
    const began = now()
    // Should this be broken off, the work goes on from here.
    wake(began + 15 * MINUTE)
    await this.#ask()
    for (const id of store.due(began)) {
      if (now() - began > LONGEST_ROUND) break
      await this.#update(id)
    }
    this.#sleep()
  }

  /**
   * Asks Hypersona once a day about personas that the app may not work on. It may have said no by a mistake that is over,
   * and after some months without a yes the persona is removed here. What is in Hypersona stays there.
   */
  async #ask(): Promise<void> {
    const { people, store, hypersona, now, log } = this.#with
    for (const { id, storage, lost } of store.unsure(now() - DAY)) {
      if (lost !== null && lost <= now() - KEPT) {
        people.remove(id)
        continue
      }
      try {
        await hypersona.service(storage).fresh()
        people.found(id, now())
        if (lost !== null) store.wake(id, now())
      }
      catch (error) {
        if (refused(error)) people.lost(id, now())
        else {
          people.asked(id, now())
          log('update.failed', error)
        }
      }
    }
  }

  /** Finds the synced calendars of personas that were connected just now: the person may have used the app before. */
  #find(): Promise<void> {
    this.#finding ??= this.#found().finally(() => { this.#finding = undefined })
    return this.#finding
  }

  async #found(): Promise<void> {
    const { people, store, now, address } = this.#with
    for (const { id: persona, storage: at } of people.fresh()) {
      try {
        const storage = this.#storage(at)
        const known = new Set(store.all().map(({ resource }) => resource))
        const found = (await storage.calendars()).filter(({ resource }) => !known.has(resource))
        const folders = found.length > 0 ? await storage.folders() : []
        for (const calendar of found) {
          const { resource, data } = calendar
          const clean = cleaned(data.link)
          if (store.all().length >= MOST_CALENDARS || typeof clean !== 'string' || store.all().some(row => row.resource === resource)) continue
          store.add({
            persona, resource, ...seen(calendar), folderName: folders.find(({ id }) => id === data.folder)?.name ?? data.name,
            ...sourceOf(clean, address), timeZone: await this.#zoneOf(storage, data.folder, resource), settled: false, due: now(),
          })
        }
        store.wake(persona, now())
        people.looked(persona)
      }
      catch (error) {
        if (!refused(error)) throw error
        people.lost(persona, now())
      }
    }
    this.#sleep()
  }

  /** The time zone a calendar was followed in before, as its whole days say. */
  async #zoneOf(storage: PersonaStorage, folder: string, calendar: string): Promise<string> {
    const events = (await storage.events(folder)).filter(({ data }) => data.calendar === calendar && data.timeZone !== undefined)
    return (events.find(({ data }) => data.allDay) ?? events[0])?.data.timeZone ?? 'UTC'
  }

  /** Updates a calendar right away, and waits for it as long as someone would. */
  async #soon(id: string): Promise<void> {
    const { store, now, wait } = this.#with
    store.change(id, { due: now() })
    this.#sleep()
    await Promise.race([this.#update(id), wait(LONGEST_WAIT)])
  }

  #update(id: string): Promise<void> {
    const running = this.#running.get(id)
    if (running) return running
    const work = this.#updated(id).finally(() => {
      this.#running.delete(id)
      this.#sleep()
    })
    this.#running.set(id, work)
    return work
  }

  async #updated(id: string): Promise<void> {
    const { people, store, now, log, internet } = this.#with
    const row = store.get(id)
    if (!row?.allowed) return
    const storage = this.#storage(row.storage)
    try {
      if (row.removing) return await this.#clear(row, storage)
      const synced = await storage.calendar(row.resource)
      // The person deleted it in Hypersona. Its events are theirs.
      if (!synced) return store.drop(id)
      store.change(id, seen(synced))
      if (synced.data.paused) return store.change(id, { due: now() + DAY })
      await update(store.get(id)!, synced, storage, { store, internet, now })
    }
    catch (error) {
      if (refused(error)) people.lost(row.persona, now())
      else {
        if (!(error instanceof FolderGone)) log('update.failed', error)
        else await storage.changeCalendar(row.resource, { paused: true }).catch((problem: unknown) => log('update.failed', problem))
        // Whoever deletes the folder wants no new events in it, so then the next update finds the calendar paused.
        store.change(id, { ...(error instanceof FolderGone ? { paused: true } : {}), due: soon(now()) })
      }
    }
  }

  /** Removes a calendar: first its link, then its events when they have to go. It may be broken off and goes on later. */
  async #clear({ id, resource, removing }: Row, storage: PersonaStorage): Promise<void> {
    const { store } = this.#with
    await storage.removeCalendar(resource)
    if (removing === 'delete') {
      await parallel(store.events(id), async (event) => {
        await storage.removeEvent(event.resource, resource)
        store.forget(id, event.key)
      })
    }
    store.drop(id)
  }

  #dropped(id: string): 'not_found' {
    this.#with.store.drop(id)
    return 'not_found'
  }

  /** The calendar as the page shows it, with what its events in Hypersona say. */
  async #shown(row: Row): Promise<Calendar> {
    const { now } = this.#with
    const { id, name, persona, folderName: folder, colour, source, site, paused, allowed, updated } = row
    const state = !allowed ? 'waiting' : paused ? 'paused' : needsLink(row, now()) ? 'needs_link' : 'following'
    return {
      id, name, persona, folder, colour, source, site, state,
      ...(updated === undefined ? {} : { updated: new Date(updated).toISOString() }),
      ...(state === 'waiting' || state === 'paused' ? { coming: [] } : await this.#agenda(row)),
    }
  }

  async #agenda(row: Row): Promise<Pick<Calendar, 'coming' | 'next'>> {
    const { people, store, now } = this.#with
    const today = dayStart(now(), row.timeZone)
    const end = today + SHOWN
    try {
      await this.#refresh(row, today)
      // With nothing in these days, the first event after them is what comes next.
      const soonest = store.ahead(row.id, today, MOST_SHOWN).filter(({ next }, index) => index === 0 || next! < end)
      const events = (await parallel(soonest, one => this.#event(row, one))).filter(event => event !== undefined)
      const coming = happenings(events, today, end, row.timeZone)
      const [next] = firstOf(events, now(), 1, row.timeZone)
      return { coming, ...(next === undefined ? {} : { next }) }
    }
    catch (error) {
      if (!refused(error)) throw error
      people.lost(row.persona, now())
      return { coming: [] }
    }
  }

  /** Works out when the series happen next, for those that were last looked at before today. */
  async #refresh(row: Row, today: number): Promise<void> {
    const { store } = this.#with
    const series = store.ahead(row.id, today, MOST_SHOWN).filter(({ repeats, next }) => repeats !== 'no' && next! < today)
    await parallel(series, async (one) => {
      const event = await this.#event(row, one)
      store.later(row.id, one.key, event ? nextOf(event, today, row.timeZone) : null)
    })
  }

  async #event({ storage }: Row, { resource, print }: KeptEvent) {
    const known = this.#read.get(resource)
    if (known?.print === print) return known.event
    const data = await this.#storage(storage).event(resource)
    if (!data) return undefined
    const event = eventOf(data)
    this.#read.set(resource, { print, event })
    return event
  }

  async #look(link: string, timeZone: string): Promise<Look> {
    const { internet, now, address } = this.#with
    const clean = cleaned(link)
    if (typeof clean !== 'string') return clean
    const read = await readLink(clean, { internet, now: now(), timeZone })
    if (read === 'unchanged') return { problem: 'unreachable' }
    if ('problem' in read) return read
    const { name, events, leftOut } = read.reading
    const until = untilOf(events)
    const found: Found = {
      ...(name === undefined ? {} : { name }),
      ...sourceOf(clean, address),
      events: events.length + leftOut,
      ...(until === undefined ? {} : { until: new Date(until).toISOString() }),
      next: firstOf(soonest(events, now()), now(), 3, timeZone),
    }
    return { found }
  }

  /** Does something in a persona, and notices when the person no longer lets the app in. */
  async #reach<T>(persona: string, work: () => Promise<T>): Promise<T | 'not_found'> {
    try {
      return await work()
    }
    catch (error) {
      if (!refused(error)) throw error
      this.#with.people.lost(persona, this.#with.now())
      return 'not_found'
    }
  }

  #storage(storage: string): PersonaStorage {
    const { hypersona, wait } = this.#with
    const known = this.#storages.get(storage) ?? new PersonaStorage(storage, hypersona.access(storage), wait)
    this.#storages.set(storage, known)
    return known
  }

  #row(since: number, id: string): Row | 'not_found' | undefined {
    const { people, store } = this.#with
    if (people.ended(since)) return undefined
    const row = store.get(id)
    return row && !row.removing ? row : 'not_found'
  }

  #sleep(): void {
    const soonest = this.#with.store.soonest(DAY)
    if (soonest !== undefined) this.#with.wake(soonest)
  }
}

/** The link as it is kept, or why it is none. */
function cleaned(link: string): string | { problem: LinkProblem } {
  if (link === HOLIDAYS_LINK) return link
  const address = addressOf(link, OWN_DOMAINS)
  return 'problem' in address ? address : address.url.href
}

/** What a card shows of a synced calendar. Another app can have changed it. */
function seen({ data: { name, folder, color, paused } }: SyncedCalendar): Pick<Row, 'name' | 'folder' | 'colour' | 'paused'> {
  return { name, folder, colour: COLOURS.includes(color as Colour) ? color as Colour : 'blue', paused: paused ?? false }
}

/** The first events to come, and the series: enough to know what happens next without working out every one. */
function soonest(events: CalendarEvent[], now: number): CalendarEvent[] {
  const series = events.filter(({ recurrence }) => recurrence !== undefined)
  const once = events.filter(({ recurrence, start, end }) => recurrence === undefined && Date.parse(end ?? start) > now)
  return [...once.slice(0, 3), ...series.slice(0, MOST_SHOWN)]
}

/** When the last event begins, or undefined when a series goes on or does not say its last day. */
function untilOf(events: CalendarEvent[]): number | undefined {
  let last: number | undefined
  for (const { start, recurrence } of events) {
    const [, year, month, day] = /(?:^|;)UNTIL=(\d{4})(\d\d)(\d\d)/u.exec(recurrence ?? '') ?? []
    if (recurrence !== undefined && year === undefined) return undefined
    const at = recurrence === undefined ? Date.parse(start) : Date.UTC(Number(year), Number(month) - 1, Number(day))
    last = Math.max(at, last ?? at)
  }
  return last
}
