/**
 * What the app does in one persona's Hypersona: it keeps synced calendars, folders and the events in them. Other apps
 * write there too, so an address in a document can lead anywhere. Nothing outside this storage is ever asked for.
 */
import { randomUUID } from 'node:crypto'
import { createClient, LwsError, ShapeMismatchError, type Client, type Collection, type Entity } from '@hypersona-org/sdk'
import type { TokenSource } from '@hypersona-org/sdk/oauth'
import type { Folder } from '../../shared/api.ts'
import { keyOf } from '../calendar/names.ts'
import type { CalendarEvent } from '../calendar/read.ts'
import { EVENT, SYNCED_CALENDAR, type EventData, type SyncedCalendarData } from './kinds.ts'
import { parallel } from './parallel.ts'

export type SyncedCalendar = Entity<SyncedCalendarData>

/** A folder that is not there any more: the person deleted it, or it is not theirs. */
export class FolderGone extends Error {
  constructor() {
    super('The folder is gone')
    this.name = 'FolderGone'
  }
}

/** Nothing, for what is in a folder that is gone. */
export function emptyWhenGone(error: unknown): [] {
  if (error instanceof FolderGone) return []
  throw error
}

/** How long to wait, in milliseconds. */
export type Wait = (milliseconds: number) => Promise<void>

/** The folder of the synced calendars, where Hypersona has no other for them. */
const LINKS = 'Synced calendars'

/** A write that Hypersona has no time for is tried this often. */
const TRIES = 5

export class PersonaStorage {
  readonly #client: Client
  /** Every document and folder of the persona has an address that begins with this. */
  readonly #within: string
  readonly #wait: Wait
  // What the SDK finds out about a kind is asked once.
  readonly #found = new Map<string, string>()
  readonly #looking = new Map<string, Promise<unknown>>()
  /** The folders the person could choose from. */
  readonly #offered = new Set<string>()

  constructor(storage: string, access: { auth: TokenSource, fetch: typeof fetch }, wait: Wait) {
    this.#client = createClient({ storage, ...access })
    this.#within = new URL('.', storage).href
    this.#wait = wait
  }

  /** Whether an address is in this storage. */
  holds(address: string): boolean {
    return URL.canParse(address) && new URL(address).href.startsWith(this.#within)
  }

  /** The last part of a document's address, which is all that differs between the documents of a persona. */
  nameOf(resource: string): string {
    return resource.slice(resource.lastIndexOf('/') + 1)
  }

  /** The address of a document that the page names, or undefined when that can't be one. */
  named(name: string): string | undefined {
    return /^[\w-]{1,100}$/u.test(name) ? `${this.#within}r/${name}` : undefined
  }

  /** The folders of the persona that have a name, without the one that holds the synced calendars themselves. */
  async folders(): Promise<Folder[]> {
    const folders = await this.#client.containers(await this.#root())
    const named = folders.flatMap(({ container, title, homeOf }) => {
      const isOurs = title === LINKS || homeOf?.some(kind => kind.endsWith(SYNCED_CALENDAR.name))
      return title === undefined || isOurs ? [] : [{ id: container, name: title }]
    })
    for (const { id } of named) this.#offered.add(id)
    return named
  }

  /** Whether this is a folder the person can choose. One they could choose before is not looked up again. */
  async offers(folder: string): Promise<boolean> {
    return this.#offered.has(folder) || (await this.folders()).some(({ id }) => id === folder)
  }

  /** Whether a folder is still there. */
  async hasFolder(folder: string): Promise<boolean> {
    if (!this.holds(folder)) return false
    try {
      await this.#client.lws.head(folder)
      return true
    }
    catch (error) {
      if (isGone(error)) return false
      throw error
    }
  }

  async addFolder(name: string): Promise<string> {
    return (await this.#client.createContainer(await this.#root(), name)).container
  }

  async calendars(): Promise<SyncedCalendar[]> {
    // Whoever asks for the calendars asks for their events next. A failure comes back there.
    this.#events().catch(() => undefined)
    return (await this.#calendars()).list()
  }

  /** A synced calendar, or undefined when it was deleted. */
  async calendar(resource: string): Promise<SyncedCalendar | undefined> {
    return this.#read(await this.#calendars(), resource)
  }

  /** Finds the folder of the synced calendars, or makes it, so that adding one does not wait for that. */
  async prepare(): Promise<void> {
    await this.#home()
  }

  async addCalendar(calendar: SyncedCalendarData): Promise<SyncedCalendar> {
    const home = await this.#home()
    try {
      return await home.create(calendar)
    }
    catch (error) {
      // The person deleted the folder since it was found.
      if (!isGone(error)) throw error
      home.forget()
      return (await this.#home()).create(calendar)
    }
  }

  /** Changes some fields of a synced calendar, and leaves everything else in it. A field given as undefined is emptied. */
  async changeCalendar(resource: string, change: Partial<SyncedCalendarData> | ((latest: SyncedCalendarData) => Partial<SyncedCalendarData>)): Promise<SyncedCalendar | undefined> {
    const calendars = await this.#calendars()
    return this.#latest(calendars, resource, entity => calendars.update(entity, { ...entity.data, ...typeof change === 'function' ? change(entity.data) : change }))
  }

  async removeCalendar(resource: string): Promise<void> {
    const calendars = await this.#calendars()
    await this.#latest(calendars, resource, entity => calendars.remove(entity))
  }

  /**
   * Every event in a folder. Anything else in it is left out, and so is an event that is deleted while the folder is
   * read: only a folder that can't be listed is gone.
   */
  async events(folder: string): Promise<Entity<EventData>[]> {
    const pages = await this.#inside(folder, () => this.#client.lws.list(folder))
    const documents = pages.flatMap(({ items }) => items).filter(({ type }) => !type.includes('Container'))
    const events = await this.#events()
    const found = await parallel(documents, ({ id }) => this.#read(events, id).catch(nothingWhenOther))
    return found.filter(event => event !== undefined)
  }

  async event(resource: string): Promise<EventData | undefined> {
    return (await this.#read(await this.#events(), resource))?.data
  }

  async addEvent(folder: string, event: EventData): Promise<string> {
    // Trying again does not add it twice.
    const idempotencyKey = randomUUID()
    return this.#inside(folder, async events => (await this.#patiently(() => events.create(event, { idempotencyKey }))).resource)
  }

  /** Writes what a calendar says now, and answers false when the event is not there or belongs to another calendar. */
  async changeEvent(resource: string, event: EventData): Promise<boolean> {
    const events = await this.#events()
    return await this.#latest(events, resource, async (entity) => {
      if (entity.data.calendar !== event.calendar) return false
      // Who comes and who arranges it is not read from a calendar. An app may have added them, so they stay.
      const { attendee, organizer } = entity.data
      await events.update(entity, { ...event, ...(attendee ? { attendee } : {}), ...(organizer ? { organizer } : {}) })
      return true
    }) ?? false
  }

  /**
   * Writes an event in another folder and deletes it where it was, with everything that is in it. Answers with the new
   * one, or with undefined when it was deleted or taken out of its calendar in the meantime.
   */
  async moveEvent(event: Entity<EventData>, folder: string): Promise<Entity<EventData> | undefined> {
    const events = await this.#events()
    let one: Entity<EventData> | undefined = event
    for (let tries = 1; one && one.data.calendar === event.data.calendar; tries++) {
      const { data, rest } = one
      const idempotencyKey = randomUUID()
      const moved = await this.#inside(folder, into => this.#patiently(() => into.create(data, { idempotencyKey, ...(rest ? { rest } : {}) })))
      const old = one
      try {
        await this.#patiently(() => events.remove(old))
        return moved
      }
      catch (error) {
        const isChanged = error instanceof LwsError && error.status === 412 && tries < TRIES
        if (!isChanged && !isGone(error)) throw error
        // Someone changed or deleted it since it was read, so the new one is not what it is now.
        await events.remove(moved)
        one = await this.#read(events, event.resource)
      }
    }
    return undefined
  }

  /** Makes an event belong to a calendar. */
  async takeEvent(resource: string, calendar: string): Promise<void> {
    const events = await this.#events()
    await this.#latest(events, resource, entity => events.update(entity, { ...entity.data, calendar }))
  }

  /** Deletes an event, unless it no longer belongs to this calendar. */
  async removeEvent(resource: string, calendar: string): Promise<void> {
    const events = await this.#events()
    await this.#latest(events, resource, async (entity) => {
      if (entity.data.calendar === calendar) await events.remove(entity)
    })
  }

  async #inside<T>(folder: string, work: (events: Collection<EventData>) => Promise<T>): Promise<T> {
    if (!this.holds(folder)) throw new FolderGone()
    try {
      return await work((await this.#events()).in(folder))
    }
    catch (error) {
      throw isGone(error) ? new FolderGone() : error
    }
  }

  async #read<T>(collection: Collection<T>, resource: string): Promise<Entity<T> | undefined> {
    if (!this.holds(resource)) return undefined
    try {
      return await collection.read(resource)
    }
    catch (error) {
      if (isGone(error)) return undefined
      throw error
    }
  }

  async #root(): Promise<string> {
    return (await this.#events()).container
  }

  #events(): Promise<Collection<EventData>> {
    return this.#once('events', () => this.#client.shape(EVENT, this.#anywhere()))
  }

  #calendars(): Promise<Collection<SyncedCalendarData>> {
    return this.#once('calendars', () => this.#client.shape(SYNCED_CALENDAR, this.#anywhere()))
  }

  /** Looks a kind up once, also when many ask for it at the same moment. What failed is looked up again. */
  #once<T>(kind: string, find: () => Promise<T>): Promise<T> {
    const looking = this.#looking.get(kind) as Promise<T> | undefined ?? find().finally(() => this.#looking.delete(kind))
    this.#looking.set(kind, looking)
    return looking
  }

  #home(): Promise<Collection<SyncedCalendarData>> {
    return this.#client.shape(SYNCED_CALENDAR, { container: LINKS, ...this.#remembering() })
  }

  #anywhere() {
    return { anywhere: true, ...this.#remembering() }
  }

  #remembering() {
    const found = this.#found
    return { remember: { getItem: (key: string) => found.get(key) ?? null, setItem: (key: string, value: string) => void found.set(key, value), removeItem: (key: string) => void found.delete(key) } }
  }

  /** Does something with the newest version of a document, and undefined when it is gone. */
  async #latest<T, R>(collection: Collection<T>, resource: string, work: (entity: Entity<T>) => Promise<R>): Promise<R | undefined> {
    if (!this.holds(resource)) return undefined
    for (let tries = 1; ; tries++) {
      try {
        return await this.#patiently(async () => work(await collection.read(resource)))
      }
      catch (error) {
        if (isGone(error)) return undefined
        // Someone changed it since it was read.
        if (!(error instanceof LwsError) || error.status !== 412 || tries === TRIES) throw error
      }
    }
  }

  /** Waits as long as Hypersona asks when there were too many requests. */
  async #patiently<T>(work: () => Promise<T>): Promise<T> {
    for (let tries = 1; ; tries++) {
      try {
        return await work()
      }
      catch (error) {
        if (!(error instanceof LwsError) || (error.status !== 429 && error.status !== 503) || tries === TRIES) throw error
        await this.#wait(Math.min(error.problem.retryAfter ?? 5, 60) * 1000)
      }
    }
  }
}

/** Whether a document is not there. A refusal is a 404 too, and then it has a code. */
function isGone(error: unknown): boolean {
  return error instanceof LwsError && (error.status === 404 || error.status === 410) && error.code === undefined
}

/** Nothing, for a document of another kind and for one that can't be read as any. */
function nothingWhenOther(error: unknown): undefined {
  if (error instanceof ShapeMismatchError && (error.code === 'not-this-shape' || error.code === 'unreadable')) return undefined
  throw error
}

/** An event as it is kept in Hypersona. */
export function dataOf(event: CalendarEvent, calendar: string): EventData {
  const { key, occurrence, ...data } = event
  return { ...data, ...(occurrence === undefined ? {} : { originalStart: occurrence }), calendar }
}

/** The event a document holds, as the calendar told it. */
export function eventOf({ calendar, attendee, organizer, originalStart, exceptions, allDay, timeZone = 'UTC', ...data }: EventData): CalendarEvent {
  const occurrence = originalStart === undefined ? {} : { occurrence: originalStart }
  return {
    ...data,
    key: keyOf({ ...data, ...occurrence }),
    timeZone,
    ...occurrence,
    ...(allDay ? { allDay: true } : {}),
    // A document keeps them in no particular order.
    ...(exceptions?.length ? { exceptions: exceptions.toSorted((a, b) => Date.parse(a) - Date.parse(b)) } : {}),
  }
}
