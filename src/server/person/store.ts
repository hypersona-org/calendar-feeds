/**
 * What the app keeps about one person. Every person has a database of their own, so no question to it can ever reach
 * someone else's: there is no person in any query, because there is only one.
 *
 * It holds each persona they connected, by its address and name, whether the app may work there and how that work goes.
 * Nothing about a calendar or an event is here: all of that is in the person's Hypersona.
 */
import { randomUUID } from 'node:crypto'
import type { Persona } from '../../shared/api.ts'

/** The part of SQLite that is used, as Cloudflare and Node both can offer it. */
export interface Sql {
  exec(query: string, ...values: (string | number | null)[]): Record<string, unknown>[]
}

export interface PersonaRow {
  /** The id the app gave it. */
  id: string
  storage: string
  name: string
  /** Whether the app may work there. */
  allowed: boolean
  /** Since when it may not, or not do all of its work. */
  lost: number | undefined
  /** When there is something to do for it. */
  due: number
  /** When its calendars were last brought up to date. */
  updated: number | undefined
  /** Rounds of updates that failed since. */
  failures: number
}

const HOUR = 60 * 60_000
const DAY = 24 * HOUR

export class PersonStore {
  readonly #sql: Sql

  constructor(sql: Sql) {
    this.#sql = sql
    sql.exec(`CREATE TABLE IF NOT EXISTS persona (
      id TEXT PRIMARY KEY,
      storage TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      added INTEGER NOT NULL,
      allowed INTEGER NOT NULL,
      lost INTEGER,
      due INTEGER NOT NULL,
      updated INTEGER,
      failures INTEGER NOT NULL DEFAULT 0
    ) STRICT`)
    sql.exec('CREATE TABLE IF NOT EXISTS signed_out (one INTEGER PRIMARY KEY CHECK (one = 1), at INTEGER NOT NULL) STRICT')
    sql.exec('CREATE TABLE IF NOT EXISTS opened (at INTEGER NOT NULL) STRICT')
  }

  /**
   * Keeps a persona the person connected just now, and answers with its id. The calendars it has are updated at once,
   * unless that was done in the last hour.
   */
  keep(now: number, storage: string, name: string | undefined, allowed: boolean): string {
    const [kept] = this.#sql.exec(
      `INSERT INTO persona (id, storage, name, added, allowed, lost, due) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (storage) DO UPDATE SET name = excluded.name, allowed = excluded.allowed, lost = excluded.lost,
         due = max(excluded.due, coalesce(updated, 0) + ${HOUR}) RETURNING id`,
      randomUUID(), storage, name ?? 'Your persona', now, Number(allowed), allowed ? null : now, allowed ? now : now + DAY,
    )
    return kept!.id as string
  }

  /** The personas they connected, or undefined when a session that began then has ended. */
  personas(since: number): Persona[] | undefined {
    if (this.ended(since)) return undefined
    return this.#rows('').map(({ id, name, allowed, updated }) => ({ id, name, connected: allowed, ...(!allowed && updated !== undefined ? { waiting: true } : {}) }))
  }

  /** The personas the app may work on, as far as it knows. */
  allowed(): PersonaRow[] {
    return this.#rows('WHERE allowed = 1')
  }

  get(id: string): PersonaRow | undefined {
    return this.#rows('WHERE id = ?', id)[0]
  }

  // When to work

  /** The personas that there is something to do for by now, the longest waiting first. */
  due(now: number): PersonaRow[] {
    return this.#rows('WHERE due <= ?', now).sort((a, b) => a.due - b.due)
  }

  /** When there is something to do next. */
  soonest(): number | undefined {
    return (this.#sql.exec('SELECT min(due) AS due FROM persona')[0]?.due ?? undefined) as number | undefined
  }

  /** Has work done for a persona at a moment, or before that when it already was to be. */
  sooner(id: string, due: number): void {
    this.#sql.exec('UPDATE persona SET due = min(due, ?) WHERE id = ? AND allowed = 1', due, id)
  }

  /** Has the next work for a persona done at a moment. */
  postpone(id: string, due: number): void {
    this.#sql.exec('UPDATE persona SET due = ? WHERE id = ?', due, id)
  }

  /** Hypersona said just now that the app may not work on a persona (any more). It is asked again in a day. */
  lost(id: string, now: number): void {
    this.#sql.exec('UPDATE persona SET allowed = 0, lost = coalesce(lost, ?), due = ? WHERE id = ?', now, now + DAY, id)
  }

  /** Hypersona said just now that the app may come in. Whether it may do all its work there shows in the next update. */
  found(id: string): void {
    this.#sql.exec('UPDATE persona SET allowed = 1 WHERE id = ?', id)
  }

  /** The calendars of a persona were brought up to date, so no permission is missing. */
  worked(id: string, now: number, due: number): void {
    this.#sql.exec('UPDATE persona SET updated = ?, due = ?, lost = NULL, failures = 0 WHERE id = ? AND allowed = 1', now, due, id)
  }

  /** Hypersona could not be asked, or did not answer. */
  failed(id: string, due: number): void {
    this.#sql.exec('UPDATE persona SET due = ?, failures = failures + 1 WHERE id = ?', due, id)
  }

  /** Counts one more opening of a link, and answers false when there were too many in the last hour. */
  mayOpen(now: number, most: number): boolean {
    this.forgetOpened(now)
    if (this.#sql.exec('SELECT count(*) AS count FROM opened')[0]!.count as number >= most) return false
    this.#sql.exec('INSERT INTO opened (at) VALUES (?)', now)
    return true
  }

  /** Forgets when links were opened, once that no longer counts. */
  forgetOpened(now: number): void {
    this.#sql.exec('DELETE FROM opened WHERE at <= ?', now - HOUR)
  }

  remove(id: string): void {
    this.#sql.exec('DELETE FROM persona WHERE id = ?', id)
  }

  /** Whether there is nobody here any more. */
  empty(): boolean {
    return this.#sql.exec('SELECT 1 FROM persona LIMIT 1').length === 0
  }

  /** The storage of one of their personas, or undefined when it is not theirs or the session has ended. */
  storage(since: number, id: string): string | undefined {
    return this.ended(since) ? undefined : this.get(id)?.storage
  }

  // Who is signed in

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

  #rows(where: string, ...values: (string | number)[]): PersonaRow[] {
    return this.#sql.exec(`SELECT id, storage, name, allowed, lost, due, updated, failures FROM persona ${where} ORDER BY rowid`, ...values).map(({ id, storage, name, allowed, lost, due, updated, failures }) => ({
      id: id as string,
      storage: storage as string,
      name: name as string,
      allowed: allowed === 1,
      lost: (lost ?? undefined) as number | undefined,
      due: due as number,
      updated: (updated ?? undefined) as number | undefined,
      failures: failures as number,
    }))
  }
}
