/** The app with a made-up Hypersona, made-up websites and a clock that only moves when a test says so. */
import { DatabaseSync } from 'node:sqlite'
import type { CalendarDetails, Home, NewCalendar } from '../src/shared/api.ts'
import { createApp } from '../src/server/app.ts'
import { Hypersona } from '../src/server/auth/hypersona.ts'
import { Calendars, LONGEST_WAIT } from '../src/server/calendars/calendars.ts'
import type { Person } from '../src/server/person/person.ts'
import { PersonStore, type Sql } from '../src/server/person/store.ts'
import type { Settings } from '../src/server/settings.ts'
import { Browser } from './browser.ts'
import { FakeHypersona, newServiceKey, type Someone } from './hypersona.ts'

export const ADDRESS = 'https://feeds.test'
export const settings: Settings = { address: ADDRESS, hypersona: 'https://hypersona.test', cookieKey: new Uint8Array(32).fill(7), serviceKey: await newServiceKey() }
export const NOOR = { person: 'noor', persona: 'family', name: 'Family' }
export const NOOR_AT_WORK = { person: 'noor', persona: 'work', name: 'Work' }
export const SAM = { person: 'sam', persona: 'home', name: 'Home' }

const MINUTE = 60_000

interface Inside { person: Person, calendars: Calendars, sql: Sql, wakes: number | undefined }

export class World {
  now = new Date('2027-01-10T12:00:00Z')
  readonly lines: unknown[][] = []
  readonly hypersona: FakeHypersona
  readonly app: ReturnType<typeof createApp>
  /** Who tried to sign in, and whether anyone still may. */
  readonly tries: string[] = []
  full = false
  countingFails = false
  /** Whether nobody waits for an update that takes long. */
  impatient = false
  /** What each website answers, by address. A number is a status without anything else. */
  readonly web = new Map<string, string | number | ((options: RequestInit) => Response)>()
  /** Where every website of this world is. */
  ips: string[] = []
  /** The addresses that were opened. */
  readonly opened: string[] = []
  readonly inside = new Map<string, Inside>()

  constructor() {
    this.hypersona = new FakeHypersona(settings.hypersona, async () => (await this.app.request('/client.json')).json())
    this.app = createApp({
      settings,
      page: () => Promise.resolve(new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } })),
      person: identifier => this.of(identifier).person,
      mayTry: visitor => this.countingFails ? Promise.reject(new Error('No counter')) : Promise.resolve(this.tries.push(visitor) > 0 && !this.full),
      from: request => request.headers.get('From-IP') ?? '192.0.2.1',
      fetch: this.hypersona.fetch,
      log: (...line) => void this.lines.push(line),
      now: () => this.now,
    })
  }

  of(identifier: string): Inside {
    const known = this.inside.get(identifier) ?? this.#open(identifier)
    this.inside.set(identifier, known)
    return known
  }

  browser(): Browser {
    return new Browser(ADDRESS, request => this.app.request(request))
  }

  async connected(...personas: Someone[]): Promise<Browser> {
    const someone = this.browser()
    for (const persona of personas) {
      this.hypersona.visitor = persona
      await someone.connect(this.hypersona, someone.cookies.size === 0 ? '/auth/sign-in' : '/auth/connect')
    }
    // Cloudflare calls the app at once when there is something to do.
    await this.pass(0)
    return someone
  }

  /** Lets time pass, with everything the app does by itself in that time. */
  async pass(milliseconds: number): Promise<void> {
    const until = this.now.getTime() + milliseconds
    for (;;) {
      const next = [...this.inside.values()].filter(({ wakes }) => wakes !== undefined && wakes <= until).sort((a, b) => a.wakes! - b.wakes!)[0]
      if (!next) break
      this.now = new Date(Math.max(this.now.getTime(), next.wakes!))
      next.wakes = undefined
      await next.calendars.work()
    }
    this.now = new Date(until)
  }

  #open(identifier: string): Inside {
    const db = new DatabaseSync(':memory:')
    const sql: Sql = { exec: (query, ...values) => db.prepare(query).all(...values) }
    const people = new PersonStore(sql)
    const inside: Inside = { sql, wakes: undefined } as Inside
    const calendars = inside.calendars = new Calendars({
      people,
      hypersona: new Hypersona(settings, this.hypersona.fetch, () => this.now),
      internet: {
        resolve: () => Promise.resolve(this.ips),
        fetch: (url, options) => {
          this.opened.push(url)
          const answer = this.web.get(url)
          if (answer === undefined) return Promise.reject(new TypeError('No such website'))
          if (typeof answer === 'function') return Promise.resolve(answer(options))
          return Promise.resolve(typeof answer === 'number' ? new Response(null, { status: answer }) : new Response(answer))
        },
      },
      address: ADDRESS,
      log: (...line) => void this.lines.push(line),
      now: () => this.now.getTime(),
      // Nobody waits long in a test. Who waits for an update waits until it is done.
      wait: milliseconds => milliseconds === LONGEST_WAIT && !this.impatient ? new Promise(() => {}) : Promise.resolve(),
      wake: (at) => { inside.wakes = at },
    })
    const later = <T>(work: () => T) => new Promise<T>(resolve => resolve(work()))
    inside.person = {
      keep: (...given) => later(() => {
        const id = people.keep(...given)
        calendars.plan()
        return id
      }),
      storage: (...given) => later(() => people.storage(...given)),
      signOut: (...given) => later(() => people.signOut(...given)),
      forget: since => later(() => {
        if (people.ended(since)) return false
        calendars.end()
        this.inside.delete(identifier)
        return true
      }),
      home: since => calendars.home(since),
      look: (...given) => calendars.look(...given),
      folders: (...given) => calendars.folders(...given),
      add: (...given) => calendars.add(...given),
      details: (...given) => calendars.details(...given),
      updateNow: (...given) => calendars.updateNow(...given),
      follow: (...given) => calendars.follow(...given),
      change: (...given) => calendars.change(...given),
      replaceLink: (...given) => calendars.replaceLink(...given),
      remove: (...given) => calendars.remove(...given),
    }
    return inside
  }
}

/** The page, as far as it asks the server. */
export class Page {
  readonly world: World
  readonly browser: Browser

  constructor(world: World, browser: Browser) {
    this.world = world
    this.browser = browser
  }

  async ask(method: string, path: string, body?: unknown): Promise<Response> {
    const go = () => this.browser.go(`/api${path}`, method === 'GET' ? {} : { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    const answer = await go()
    if (answer.status !== 401) return answer
    // A visit ends after half a day.
    await this.browser.connect(this.world.hypersona)
    return go()
  }

  async home(): Promise<Home> {
    return (await this.ask('GET', '/home')).json()
  }

  async details(id: string): Promise<CalendarDetails> {
    return (await this.ask('GET', `/calendars/${id}`)).json()
  }

  /** Follows a calendar, in a new folder of the first persona unless told otherwise, and answers with its id. */
  async add(link: string, more: Partial<NewCalendar> = {}): Promise<string> {
    const persona = more.persona ?? (await this.home()).personas[0]!.id
    const answer = await this.ask('POST', '/calendars', { link, name: 'Club', persona, folder: { name: 'Club' }, colour: 'blue', timeZone: 'Europe/Brussels', ...more })
    if (answer.status !== 200) throw new Error(`Adding answered ${answer.status} ${await answer.text()}`)
    return (await answer.json<{ id: string }>()).id
  }
}

export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

/** A calendar file with an event for each line, such as `match 2027-01-12T19:00`. An event without an hour takes the day. */
export function file(...events: string[]): string {
  const blocks = events.map((event) => {
    const [uid, start, ...more] = event.split(' ')
    const at = start!.replaceAll(/[-:]/gu, '')
    return ['BEGIN:VEVENT', `UID:${uid}`, `SUMMARY:${uid}`, at.includes('T') ? `DTSTART;TZID=Europe/Brussels:${at}00` : `DTSTART;VALUE=DATE:${at}`, ...more, 'END:VEVENT'].join('\r\n')
  })
  return ['BEGIN:VCALENDAR', 'X-WR-CALNAME:Running club', ...blocks, 'END:VCALENDAR', ''].join('\r\n')
}
