import { DurableObject } from 'cloudflare:workers'
import { Hypersona } from '../server/auth/hypersona.ts'
import { Calendars } from '../server/calendars/calendars.ts'
import { log } from '../server/log.ts'
import type { Person } from '../server/person/person.ts'
import { PersonStore, type Sql } from '../server/person/store.ts'
import { readSettings } from '../server/settings.ts'
import { reach } from './hypersona.ts'
import type { Env } from './index.ts'
import { internet } from './internet.ts'

type Given<K extends keyof Person> = Parameters<Person[K]>

/** One person's database and the work on their calendars: a Durable Object of their own, which stays in the EU (see `people`). */
export class PersonObject extends DurableObject<Env> {
  #open = this.#opened()

  #opened(): { people: PersonStore, calendars: Calendars } {
    const { storage } = this.ctx
    const sql: Sql = { exec: (query, ...values) => storage.sql.exec(query, ...values).toArray() }
    const settings = readSettings(this.env)
    const people = new PersonStore(sql)
    const calendars = new Calendars({
      people,
      hypersona: new Hypersona(settings, reach, () => new Date()),
      internet,
      address: settings.address,
      log,
      now: Date.now,
      wait: milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)),
      wake: at => void storage.setAlarm(at),
    })
    return { people, calendars }
  }

  keep(...given: Given<'keep'>) {
    const id = this.#open.people.keep(...given)
    this.#open.calendars.plan()
    return id
  }

  storage(...given: Given<'storage'>) { return this.#open.people.storage(...given) }
  signOut(...given: Given<'signOut'>) { this.#open.people.signOut(...given) }

  home(...given: Given<'home'>) { return this.#open.calendars.home(...given) }
  look(...given: Given<'look'>) { return this.#open.calendars.look(...given) }
  folders(...given: Given<'folders'>) { return this.#open.calendars.folders(...given) }
  add(...given: Given<'add'>) { return this.#open.calendars.add(...given) }
  details(...given: Given<'details'>) { return this.#open.calendars.details(...given) }
  updateNow(...given: Given<'updateNow'>) { return this.#open.calendars.updateNow(...given) }
  follow(...given: Given<'follow'>) { return this.#open.calendars.follow(...given) }
  change(...given: Given<'change'>) { return this.#open.calendars.change(...given) }
  replaceLink(...given: Given<'replaceLink'>) { return this.#open.calendars.replaceLink(...given) }
  remove(...given: Given<'remove'>) { return this.#open.calendars.remove(...given) }

  async forget(since: number): Promise<boolean> {
    if (this.#open.people.ended(since)) return false
    await this.#clear()
    return true
  }

  async #clear(): Promise<void> {
    this.#open.calendars.end()
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
    this.#open = this.#opened()
  }

  /** Cloudflare calls this when there is something to do. */
  override async alarm(): Promise<void> {
    await this.#open.calendars.work()
    if (this.#open.people.empty()) await this.#clear()
  }
}

/**
 * The databases, by a person's identifier. `where` is `eu`, or `anywhere` for Cloudflare's local runtime, which can't
 * keep one in a region. Any other value stops the app, so that no database is ever made outside the EU by accident.
 */
export function people(namespace: DurableObjectNamespace<PersonObject>, where: string): (identifier: string) => Person {
  if (where !== 'eu' && where !== 'anywhere') throw new Error('DATABASES has to be eu or anywhere')
  const databases = where === 'eu' ? namespace.jurisdiction('eu') : namespace
  return identifier => databases.getByName(identifier)
}
