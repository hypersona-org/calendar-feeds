import { DurableObject } from 'cloudflare:workers'
import { PersonStore, type Person } from '../server/person/store.ts'

/** One person's database: a Durable Object of their own, which stays in the EU (see `people`). */
export class PersonObject extends DurableObject {
  #store = this.#open()

  #open(): PersonStore {
    const { sql } = this.ctx.storage
    return new PersonStore({ exec: (query, ...values) => sql.exec(query, ...values).toArray() })
  }

  keep(...given: Parameters<Person['keep']>) {
    return this.#store.keep(...given)
  }

  personas(...given: Parameters<Person['personas']>) {
    return this.#store.personas(...given)
  }

  storage(...given: Parameters<Person['storage']>) {
    return this.#store.storage(...given)
  }

  signOut(...given: Parameters<Person['signOut']>) {
    this.#store.signOut(...given)
  }

  async forget(): Promise<void> {
    await this.ctx.storage.deleteAll()
    this.#store = this.#open()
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
