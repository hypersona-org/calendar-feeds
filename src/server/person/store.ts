/**
 * What the app keeps about one person. Every person has a database of their own, so no question to it can ever reach
 * someone else's: there is no person in any query, because there is only one.
 *
 * This part holds the storage address and the name of each persona they connected. The name is kept so that the page can
 * show it without asking Hypersona at every visit. How their calendars are doing is in `../calendars/store.ts`.
 */
import { randomUUID } from 'node:crypto'
import type { Persona } from '../../shared/api.ts'

/** The part of SQLite that is used, as Cloudflare and Node both can offer it. */
export interface Sql {
  exec(query: string, ...values: (string | number | null)[]): Record<string, unknown>[]
}

export class PersonStore {
  readonly #sql: Sql

  constructor(sql: Sql) {
    this.#sql = sql
    sql.exec(`CREATE TABLE IF NOT EXISTS persona (
      id TEXT PRIMARY KEY,
      storage TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      allowed INTEGER NOT NULL,
      lost INTEGER,
      asked INTEGER NOT NULL,
      looked INTEGER NOT NULL DEFAULT 0,
      added INTEGER NOT NULL
    ) STRICT`)
    sql.exec('CREATE TABLE IF NOT EXISTS signed_out (one INTEGER PRIMARY KEY CHECK (one = 1), at INTEGER NOT NULL) STRICT')
  }

  /** Keeps a persona the person connected just now, and answers with its id. */
  keep(now: number, storage: string, name: string | undefined, allowed: boolean): string {
    const [kept] = this.#sql.exec(
      `INSERT INTO persona (id, storage, name, allowed, lost, asked, added) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (storage) DO UPDATE SET name = excluded.name, allowed = excluded.allowed, lost = excluded.lost, asked = excluded.asked, looked = 0 RETURNING id`,
      randomUUID(), storage, name ?? 'Your persona', Number(allowed), allowed ? null : now, now, now,
    )
    return kept!.id as string
  }

  /** The personas they connected, or undefined when a session that began then has ended. */
  personas(since: number): Persona[] | undefined {
    if (this.ended(since)) return undefined
    return this.#sql.exec('SELECT id, name, allowed FROM persona ORDER BY rowid').map(({ id, name, allowed }) => ({ id: id as string, name: name as string, connected: allowed === 1 }))
  }

  /** The personas the app may work on, as far as it knows. */
  allowed(): { id: string, storage: string }[] {
    return this.#sql.exec('SELECT id, storage FROM persona WHERE allowed = 1') as { id: string, storage: string }[]
  }

  /** The personas the app may work on, whose synced calendars were not looked for since they were connected. */
  fresh(): { id: string, storage: string }[] {
    return this.#sql.exec('SELECT id, storage FROM persona WHERE allowed = 1 AND looked = 0') as { id: string, storage: string }[]
  }

  looked(id: string): void {
    this.#sql.exec('UPDATE persona SET looked = 1 WHERE id = ?', id)
  }

  /** Hypersona said just now that the app may not work on a persona (any more). */
  lost(id: string, now: number): void {
    this.#sql.exec('UPDATE persona SET allowed = 0, lost = coalesce(lost, ?), asked = ? WHERE id = ?', now, now, id)
  }

  /** Hypersona said just now that the app may come in. Whether it may do all its work there shows in the next update. */
  found(id: string, now: number): void {
    this.#sql.exec('UPDATE persona SET allowed = 1, asked = ? WHERE id = ?', now, id)
  }

  /** The app did its work on a persona, so nothing is missing. */
  works(id: string): void {
    this.#sql.exec('UPDATE persona SET lost = NULL WHERE id = ? AND allowed = 1', id)
  }

  /** Hypersona was asked, and did not say. */
  asked(id: string, now: number): void {
    this.#sql.exec('UPDATE persona SET asked = ? WHERE id = ?', now, id)
  }

  /** Removes a persona, with everything about its calendars. */
  remove(id: string): void {
    this.#sql.exec('DELETE FROM persona WHERE id = ?', id)
  }

  /** Whether there is nobody here any more. */
  empty(): boolean {
    return this.#sql.exec('SELECT 1 FROM persona LIMIT 1').length === 0
  }

  /** The storage of one of their personas, or undefined when it is not theirs or the session has ended. */
  storage(since: number, id: string): string | undefined {
    if (this.ended(since)) return undefined
    return this.#sql.exec('SELECT storage FROM persona WHERE id = ?', id)[0]?.storage as string | undefined
  }

  /** Ends every session that began until now, on every device. A session that has ended can't end the ones after it. */
  signOut(since: number, now: number): void {
    if (this.ended(since)) return
    this.#sql.exec('INSERT INTO signed_out (one, at) VALUES (1, ?) ON CONFLICT (one) DO UPDATE SET at = max(at, excluded.at)', now)
  }

  /** Whether a session that began then has ended. */
  ended(since: number): boolean {
    const [last] = this.#sql.exec('SELECT at FROM signed_out')
    if (last !== undefined && since <= (last.at as number)) return true
    // Someone who had everything removed is signed in to nothing, and a session from before does not come back when they
    // connect again: it began before the first persona that is here now.
    const [first] = this.#sql.exec('SELECT min(added) AS added FROM persona')
    return first?.added == null || since < (first.added as number)
  }
}
