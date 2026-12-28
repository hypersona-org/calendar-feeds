/**
 * The calendars of one person: what the page asks for and changes, and the updates while they are away. It runs in the
 * person's own database object, so two things never happen to one calendar at once. The calendars, with how each of them
 * is going, are read from the person's Hypersona every time.
 */
import { randomInt } from 'node:crypto'
import { COLOURS, HOLIDAYS_LINK, type Calendar, type CalendarChange, type CalendarDetails, type Colour, type Folder, type Found, type Home, type Look, type LookAt, type LinkProblem, type NewCalendar } from '../../shared/api.ts'
import { refused, type Hypersona } from '../auth/hypersona.ts'
import type { CalendarEvent } from '../calendar/read.ts'
import { addressOf } from '../link/address.ts'
import type { Internet } from '../link/open.ts'
import { OWN_DOMAINS, sourceOf } from '../link/source.ts'
import type { Log } from '../log.ts'
import type { PersonaRow, PersonStore } from '../person/store.ts'
import { DAY, dayStart, firstOf, happenings, MOST_SHOWN, SHOWN } from './agenda.ts'
import { failureOf, historyOf, isGivenUp, isRemoving, isTime, later, movingOf, movingTo, needsLink, placesOf, removingFrom, totalOf, withFailure, withoutFailure, zoneOf } from './going.ts'
import type { SyncedCalendarData } from './kinds.ts'
import { move } from './move.ts'
import { parallel } from './parallel.ts'
import { emptyWhenGone, eventOf, FolderGone, PersonaStorage, type SyncedCalendar, type Wait } from './storage.ts'
import { readLink, soon, update } from './update.ts'

export interface Surroundings {
  people: PersonStore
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
/** One round of updates stops before the platform would stop it. */
const LONGEST_ROUND = 10 * 60_000
/** Someone who presses a button waits this long for the update. It goes on after that, and the page asks how it is going. */
export const LONGEST_WAIT = 1_500
/** An update that goes on is looked after this much later, in case the platform ended it. */
const LOOK_AFTER = 2 * 60_000
const MINUTE = 60_000
/** A persona that the app may no longer work on is kept this long, in case the person connects it again. */
const KEPT = 30 * DAY

export type Added = { id: string } | { refused: 'too_many' | 'not_a_link' } | 'not_found'

/** Where a calendar is. */
interface Place {
  /** What the page calls it: the persona's id here, a dot, and the last part of its address in Hypersona. */
  id: string
  persona: PersonaRow
  storage: PersonaStorage
  resource: string
}

export class Calendars {
  readonly #with: Surroundings
  readonly #running = new Map<string, Promise<void>>()
  /** How many of its new events the update of a calendar has written. */
  readonly #written = new Map<string, { done: number, of: number }>()
  /** Calendars whose update has to make way for what the person wants now. */
  readonly #stopped = new Set<string>()
  /** Whether the person had everything removed. */
  #ended = false
  /** The adding of calendars, one after the other: each counts the ones before it. */
  #adding: Promise<unknown> = Promise.resolve()
  readonly #storages = new Map<string, PersonaStorage>()
  /** When a calendar was last brought up to date, or could not be. It is only in memory. */
  readonly #tried = new Map<string, { at: number, worked: boolean }>()
  /** Events that were read from Hypersona for the page, by their address, with the version of their calendar then. They are only in memory. */
  readonly #read = new Map<string, { version: string, event: CalendarEvent }>()

  constructor(surroundings: Surroundings) {
    this.#with = surroundings
  }

  /** Has everything that is under way end, for good: the person had everything removed here. */
  end(): void {
    this.#ended = true
  }

  /** What the page shows first. */
  async home(since: number): Promise<Home | undefined> {
    const { people } = this.#with
    if (people.ended(since)) return undefined
    const calendars = await Promise.all(people.allowed().map(async (persona) => {
      const storage = this.#storage(persona.storage)
      const shown = await this.#reach(persona.id, async () => {
        const running = new Set(this.#running.keys())
        return Promise.all((await this.#all(storage)).map(calendar => this.#shown(this.#place(persona, calendar.resource), calendar, running)))
      })
      return shown === 'not_found' ? [] : shown
    }))
    this.plan()
    // Read last: Hypersona may just have said that a persona is no longer connected.
    // Hypersona gives the calendars in no particular order.
    return { personas: people.personas(since) ?? [], calendars: calendars.flat().toSorted((a, b) => a.name.localeCompare(b.name, 'en')) }
  }

  async details(since: number, id: string): Promise<CalendarDetails | 'not_found' | undefined> {
    // Noted before the calendar is read: what is read during an update is not yet what comes of it.
    const running = new Set(this.#running.keys())
    return this.#at(since, id, async (place, calendar) => {
      const [shown, folders] = await Promise.all([this.#shown(place, calendar, running), place.storage.folders()])
      const now = this.#with.now()
      const folder = folders.find(one => one.id === calendar.data.folder) ?? { id: calendar.data.folder, name: calendar.data.name }
      return { ...shown, folder, events: totalOf(calendar.data, now), updates: historyOf(calendar.data, now) }
    })
  }

  /** What a link holds, before anything is kept. */
  async look(since: number, { link, timeZone }: LookAt): Promise<Look | undefined> {
    const { people, now } = this.#with
    if (people.ended(since)) return undefined
    if (!people.mayOpen(now(), MOST_OPENED)) return { problem: 'busy' }
    return this.#look(link, timeZone)
  }

  async folders(since: number, persona: string): Promise<Folder[] | 'not_found' | undefined> {
    const { people } = this.#with
    if (people.ended(since)) return undefined
    const storage = people.storage(since, persona)
    return storage === undefined ? 'not_found' : this.#reach(persona, () => this.#storage(storage).folders())
  }

  /** Follows a calendar from now on, and waits a moment for its first events. Many events go on coming after that. */
  async add(since: number, wanted: NewCalendar): Promise<Added | undefined> {
    const { people } = this.#with
    if (people.ended(since)) return undefined
    const persona = people.get(wanted.persona)
    if (!persona) return 'not_found'
    const link = cleaned(wanted.link)
    if (typeof link !== 'string') return { refused: 'not_a_link' }
    const adding = this.#adding.then(() => this.#added(persona, { ...wanted, link }))
    this.#adding = adding.catch(() => undefined)
    const added = await adding
    if (added === 'not_found' || 'refused' in added) return added
    await this.#soon(added)
    return { id: added.id }
  }

  async #added(persona: PersonaRow, { link, name, folder, colour, timeZone }: NewCalendar): Promise<Place | { refused: 'too_many' } | 'not_found'> {
    const { people, now } = this.#with
    const counts = await Promise.all(people.allowed().map(({ id, storage }) => this.#reach(id, async () => (await this.#all(this.#storage(storage))).length)))
    const count = counts.reduce<number>((sum, one) => sum + (one === 'not_found' ? 0 : one), 0)
    if (count >= MOST_CALENDARS || !people.mayOpen(now(), MOST_OPENED)) return { refused: 'too_many' }
    if (this.#ended) return 'not_found'
    return this.#reach(persona.id, async () => {
      const storage = this.#storage(persona.storage)
      if ('id' in folder && !await storage.offers(folder.id)) return 'not_found'
      const [into] = await Promise.all(['id' in folder ? folder.id : storage.addFolder(folder.name), storage.prepare()])
      // Noted first: a persona without calendars is not looked at for a day, and the app may be ended right after this.
      people.sooner(persona.id, soon(now()))
      this.plan()
      const { resource } = await storage.addCalendar({ name, link, folder: into, color: colour, timeZone })
      return this.#place(persona, resource)
    })
  }

  /** Updates a calendar now, unless that was done a minute ago. */
  async updateNow(since: number, id: string): Promise<'done' | 'not_found' | undefined> {
    const { people, now } = this.#with
    return this.#at(since, id, async (place, { data }) => {
      const justNow = now() - (this.#tried.get(id)?.at ?? 0) < MINUTE
      if (!data.paused && !justNow && people.mayOpen(now(), MOST_OPENED)) await this.#soon(place)
      return 'done'
    })
  }

  /** Switches the updates of a calendar off, or on again. */
  async follow(since: number, id: string, following: boolean): Promise<'done' | 'not_found' | undefined> {
    const { people, now } = this.#with
    return this.#at(since, id, async (place, { data }) => {
      const { storage, resource } = place
      const change: Partial<SyncedCalendarData> = { paused: !following }
      // Whoever deleted the folder gets a new one once they want its events again.
      if (following && !await storage.hasFolder(data.folder)) {
        change.folder = await storage.addFolder(data.name)
        // Its events may still have been on their way there.
        change.syncToken = movingOf(data) ? data.syncToken : undefined
      }
      if (!await storage.changeCalendar(resource, change)) return 'not_found'
      // Whoever did this very often gets the events with the next update.
      if (following && people.mayOpen(now(), MOST_OPENED)) await this.#soon(place)
      else this.plan()
      return 'done'
    })
  }

  /** Changes what a calendar is called, its colour or its folder. Its events move along to another folder. */
  async change(since: number, id: string, { name, colour, folder }: CalendarChange): Promise<'done' | { refused: 'no_folder' } | 'not_found' | undefined> {
    const { people, now } = this.#with
    return this.#at(since, id, async (place, { data }) => {
      const { persona, storage, resource } = place
      if (folder && 'id' in folder && folder.id !== data.folder && !(await storage.offers(folder.id) && await storage.hasFolder(folder.id))) return { refused: 'no_folder' }
      const into = folder === undefined ? data.folder : 'id' in folder ? folder.id : await storage.addFolder(folder.name)
      const moves = into !== data.folder
      if (moves) {
        this.#halt(id)
        // Noted first: a persona with only paused calendars is not looked at for a day, and the app may be ended right after this.
        people.sooner(persona.id, now() + LOOK_AFTER)
        this.plan()
      }
      const changed = await storage.changeCalendar(resource, latest => ({
        ...(name === undefined ? {} : { name }),
        ...(colour === undefined ? {} : { color: colour }),
        ...(!moves || latest.folder === into || isRemoving(latest) ? {} : { folder: into, syncToken: movingTo(into, latest) }),
      }))
      if (!changed) return 'not_found'
      if (!moves) return 'done'
      // An update follows the move. Whoever did this very often has the events moved with the next round.
      if (people.mayOpen(now(), MOST_OPENED)) await this.#instead(place)
      return 'done'
    })
  }

  /** Follows the calendar behind another link from now on, when there is one. */
  async replaceLink(since: number, id: string, link: string): Promise<{ problem?: LinkProblem } | 'not_found' | undefined> {
    const { people, now } = this.#with
    return this.#at(since, id, async (place, { data }) => {
      if (!people.mayOpen(now(), MOST_OPENED)) return { problem: 'busy' }
      const look = await this.#look(link, zoneOf(data))
      if ('problem' in look) return look
      this.#halt(id)
      // The events of the new link are believed at once, because the notes about the old one say that it is another.
      const changed = await place.storage.changeCalendar(place.resource, latest => ({ link: cleaned(link) as string, updates: withoutFailure(latest, now()) }))
      if (!changed) return 'not_found'
      if (!changed.data.paused) await this.#instead(place)
      return {}
    })
  }

  /** Stops following a calendar. Its events stay, or are deleted too. */
  async remove(since: number, id: string, events: 'keep' | 'delete'): Promise<'done' | 'not_found' | undefined> {
    const { people, now } = this.#with
    return this.#at(since, id, async (place) => {
      const { persona, storage, resource } = place
      this.#halt(id)
      if (events === 'keep') await storage.removeCalendar(resource)
      else {
        // Its events go first. Should that be broken off, the next update sees what was wanted.
        await storage.changeCalendar(resource, latest => ({ syncToken: removingFrom(latest), paused: true }))
        people.sooner(persona.id, now() + 10 * MINUTE)
        await this.#instead(place)
      }
      return 'done'
    })
  }

  /** Brings the calendars of every persona whose time has come up to date. The platform calls this at the moment that `wake` was given. */
  async work(): Promise<void> {
    const { people, now } = this.#with
    const until = now() + LONGEST_ROUND
    people.forgetOpened(now())
    for (const persona of people.due(now())) {
      if (this.#ended || now() > until) break
      // Should this be broken off, the work goes on from here.
      people.postpone(persona.id, now() + 15 * MINUTE)
      this.plan()
      if (persona.allowed || await this.#mayAgain(persona)) await this.#round(persona, until)
      // The round chose when the next one is. What someone began meanwhile is looked after sooner than that.
      if (this.#isBusy(persona.id)) people.sooner(persona.id, now() + LOOK_AFTER)
    }
    this.plan()
  }

  /** Whether a calendar of a persona is being updated. */
  #isBusy(persona: string): boolean {
    return [...this.#running.keys()].some(id => id.startsWith(`${persona}.`))
  }

  /** Has `work` called when there is something to do. */
  plan(): void {
    if (this.#ended) return
    const soonest = this.#with.people.soonest()
    if (soonest !== undefined) this.#with.wake(soonest)
  }

  /**
   * Asks Hypersona, once a day, about a persona that the app may not work on. It may have said no by a mistake that is
   * over, and after a month without a yes the persona is removed here. What is in Hypersona stays there.
   */
  async #mayAgain({ id, storage, lost }: PersonaRow): Promise<boolean> {
    const { people, hypersona, now, log } = this.#with
    if (lost !== undefined && lost <= now() - KEPT) {
      people.remove(id)
      return false
    }
    try {
      await hypersona.service(storage).fresh()
      people.found(id)
      return true
    }
    catch (error) {
      people.lost(id, now())
      if (!refused(error)) log('update.failed', error)
      return false
    }
  }

  /** Updates the calendars of a persona whose time has come. */
  async #round(persona: PersonaRow, until: number): Promise<void> {
    const { people, now, log } = this.#with
    const began = now()
    try {
      const calendars = await this.#storage(persona.storage).calendars()
      // What the person asked for goes first: events that are deleted or move, also of a calendar that is paused.
      const asked = calendars.filter(({ data }) => isRemoving(data) || movingOf(data))
      const active = calendars.filter(({ data }) => !isRemoving(data) && !movingOf(data) && !data.paused && !isGivenUp(data, began))
      // Another app can have added more calendars than are updated in one round, and a round can be broken off again and
      // again. As each round begins somewhere else, every calendar still gets its turn.
      const first = active.length > 0 ? randomInt(active.length) : 0
      const turns = [...active.slice(first), ...active.slice(0, first)].slice(0, MOST_CALENDARS)
      for (const { resource, data } of [...asked, ...turns]) {
        if (this.#ended) return
        if (now() > until) return people.postpone(persona.id, now() + MINUTE)
        if (isRemoving(data) || movingOf(data) || isTime(data, persona.updated, began)) await this.#update(this.#place(persona, resource))
      }
      people.worked(persona.id, began, asked.length + active.length > 0 ? soon(now()) : now() + DAY)
    }
    catch (error) {
      if (refused(error)) return people.lost(persona.id, now())
      log('update.failed', error)
      people.failed(persona.id, later(now(), persona.failures))
    }
  }

  /** Updates a calendar right away, and waits for it as long as someone would. */
  async #soon(place: Place): Promise<void> {
    const { people, now, wait } = this.#with
    people.sooner(place.persona.id, soon(now()))
    this.plan()
    await Promise.race([this.#update(place), wait(LONGEST_WAIT)])
    if (!this.#running.has(place.id)) return
    people.sooner(place.persona.id, now() + LOOK_AFTER)
    this.plan()
  }

  /** Has the update that is under way write nothing more. */
  #halt(id: string): void {
    if (this.#running.has(id)) this.#stopped.add(id)
  }

  /** Updates a calendar once the update that is under way made way for it, and waits for both as long as someone would. */
  async #instead(place: Place): Promise<void> {
    const done = (async () => {
      await this.#running.get(place.id)
      await this.#soon(place)
    })()
    await Promise.race([done, this.#with.wait(LONGEST_WAIT)])
  }

  #update(place: Place): Promise<void> {
    if (this.#ended) return Promise.resolve()
    const { id } = place
    const running = this.#running.get(id)
    if (running) return running
    const work = this.#updated(place).finally(() => {
      this.#running.delete(id)
      this.#written.delete(id)
      this.#stopped.delete(id)
    })
    this.#running.set(id, work)
    return work
  }

  async #updated({ id, persona, storage, resource }: Place): Promise<void> {
    const { people, now, log, internet } = this.#with
    let calendar: SyncedCalendar | undefined
    try {
      calendar = await storage.calendar(resource)
      // The person may have deleted it in Hypersona. Its events are theirs.
      if (!calendar) return
      if (isRemoving(calendar.data)) return await this.#clear(calendar, storage)
      const stopped = () => this.#ended || this.#stopped.has(id)
      if (movingOf(calendar.data)) {
        await move(calendar, storage, { now, stopped })
        calendar = await storage.calendar(resource)
        if (!calendar || movingOf(calendar.data) || isRemoving(calendar.data)) return
      }
      if (calendar.data.paused) return
      await update(calendar, storage, { internet, now, stopped, written: (done, of) => void this.#written.set(id, { done, of }) })
      this.#tried.set(id, { at: now(), worked: true })
    }
    catch (error) {
      this.#tried.set(id, { at: now(), worked: false })
      if (refused(error)) return people.lost(persona.id, now())
      if (!(error instanceof FolderGone)) log('update.failed', error)
      if (this.#ended || !calendar || isRemoving(calendar.data)) return
      if (error instanceof FolderGone && calendar.data.paused) return
      // Whoever deletes the folder wants no new events in it.
      const change = error instanceof FolderGone ? { paused: true } : (latest: SyncedCalendarData) => ({ updates: withFailure(latest, now(), 'not_saved') })
      if (typeof change === 'function' && failureOf(calendar.data, now())?.problem === 'not_saved') return
      await storage.changeCalendar(resource, change).catch((problem: unknown) => log('update.failed', problem))
    }
  }

  /** Removes a calendar with its events. It may be broken off and goes on later. */
  async #clear({ resource, data }: SyncedCalendar, storage: PersonaStorage): Promise<void> {
    const events = await Promise.all(placesOf(data).map(folder => storage.events(folder).catch(emptyWhenGone)))
    await parallel(events.flat().filter(({ data }) => data.calendar === resource), async (event) => {
      if (!this.#ended) await storage.removeEvent(event.resource, resource)
    })
    if (!this.#ended) await storage.removeCalendar(resource)
  }

  /** The calendar as the page shows it, with what its events in Hypersona say. */
  async #shown(place: Place, calendar: SyncedCalendar, running: Set<string>): Promise<Calendar> {
    const { now, address } = this.#with
    const { id, persona } = place
    const { data } = calendar
    const { name, color, paused } = data
    const state = paused ? 'paused' : needsLink(data, now()) ? 'needs_link' : 'following'
    const tried = this.#tried.get(id)
    const moving = movingOf(data) !== undefined
    const busy = (running.has(id) && (moving || !paused)) || (!paused && (moving || historyOf(data, now()).length === 0))
    const written = this.#written.get(id)
    const updated = upToDate(data, now(), [persona.updated, tried?.worked ? tried.at : undefined])
    return {
      id, name, persona: persona.id, state,
      colour: COLOURS.includes(color as Colour) ? color as Colour : 'blue',
      ...originOf(data, address),
      ...(updated === undefined ? {} : { updated: new Date(updated).toISOString() }),
      ...(busy ? { busy: true, ...(written?.of ? { written } : {}) } : {}),
      ...(paused ? { coming: [] } : await this.#agenda(calendar, place.storage)),
    }
  }

  /** What its events say. An event that can't be read just now is left out, and the page says so. */
  async #agenda({ resource, etag, data }: SyncedCalendar, storage: PersonaStorage): Promise<Pick<Calendar, 'coming' | 'next' | 'unread'>> {
    const { now, log } = this.#with
    const timeZone = zoneOf(data)
    const today = dayStart(now(), timeZone)
    let problem: unknown
    const events = await parallel((data.upcoming ?? []).slice(0, MOST_SHOWN), async (address) => {
      const known = this.#read.get(address)
      if (known?.version === etag) return known.event
      // After the first that can't be read only what is in memory is shown.
      if (problem !== undefined) return known?.event
      try {
        const found = await storage.event(address)
        // One that moves is shown as it was until the calendar knows its new address.
        if (found === undefined && movingOf(data)) return known?.event
        if (found?.calendar !== resource) return undefined
        const event = eventOf(found)
        this.#read.set(address, { version: etag, event })
        return event
      }
      catch (error) {
        if (refused(error)) throw error
        problem ??= error
        return known?.event
      }
    })
    if (problem !== undefined) log('request.failed', problem)
    const told = events.filter(event => event !== undefined)
    const [next] = firstOf(told, now(), 1, timeZone)
    return { coming: happenings(told, today, today + SHOWN, timeZone), ...(next === undefined ? {} : { next }), ...(problem === undefined ? {} : { unread: true }) }
  }

  async #look(link: string, timeZone: string): Promise<Look> {
    const { internet, now, address } = this.#with
    const clean = cleaned(link)
    if (typeof clean !== 'string') return this.#refuse(clean)
    const read = await readLink(clean, { internet, now: now(), timeZone })
    if (read === 'unchanged') return this.#refuse({ problem: 'unreachable' })
    if ('problem' in read) return this.#refuse(read)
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

  /** Says what is wrong with a link. The log gets the word for it and what the website answered, and never which link it was. */
  #refuse({ problem, status }: { problem: LinkProblem, status?: number }): { problem: LinkProblem } {
    this.#with.log('link.refused', { name: 'LinkProblem', code: problem, status })
    return { problem }
  }

  /** The synced calendars of a persona, without those that are being removed. */
  async #all(storage: PersonaStorage): Promise<SyncedCalendar[]> {
    return (await storage.calendars()).filter(({ data }) => !isRemoving(data))
  }

  /** Does something with a calendar of this person. */
  async #at<T>(since: number, id: string, work: (place: Place, calendar: SyncedCalendar) => Promise<T | 'not_found'>): Promise<T | 'not_found' | undefined> {
    const { people } = this.#with
    if (people.ended(since)) return undefined
    const [, one, name] = /^([^.]+)\.([^.]+)$/u.exec(id) ?? []
    const persona = one === undefined ? undefined : people.get(one)
    if (!persona?.allowed) return 'not_found'
    const storage = this.#storage(persona.storage)
    const resource = storage.named(name!)
    if (resource === undefined) return 'not_found'
    return this.#reach(persona.id, async () => {
      const calendar = await storage.calendar(resource)
      return calendar && !isRemoving(calendar.data) ? work(this.#place(persona, resource), calendar) : 'not_found'
    })
  }

  #place(persona: PersonaRow, resource: string): Place {
    const storage = this.#storage(persona.storage)
    return { id: `${persona.id}.${storage.nameOf(resource)}`, persona, storage, resource }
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
}

/** The link as it is kept, or why it is none. */
function cleaned(link: string): string | { problem: LinkProblem } {
  if (link === HOLIDAYS_LINK) return link
  const address = addressOf(link, OWN_DOMAINS)
  return 'problem' in address ? address : address.url.href
}

/** Where a calendar comes from. Another app can have written a link that is none. */
function originOf({ link, name }: SyncedCalendarData, address: string): Pick<Calendar, 'source' | 'site'> {
  const clean = cleaned(link)
  return typeof clean === 'string' ? sourceOf(clean, address) : { source: 'web', site: name }
}

/** When the events were last known to be up to date, or began to fall behind. */
function upToDate(data: SyncedCalendarData, now: number, rounds: (number | undefined)[]): number | undefined {
  const [latest] = historyOf(data, now)
  if (latest === undefined) return undefined
  const at = Date.parse(latest.at)
  return data.paused || 'problem' in latest ? at : Math.max(at, ...rounds.map(round => round ?? 0))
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
