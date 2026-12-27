/**
 * How the updates of a person's calendars went, in that person's own database. The calendars themselves, with their
 * links, and their events are in the person's Hypersona. Here is only what the next update needs, and what a card on the
 * page shows while Hypersona can't be asked: a calendar's name, folder, colour and website.
 */
import { randomUUID } from 'node:crypto'
import type { Colour, LinkProblem, Source, Update } from '../../shared/api.ts'
import type { Version } from '../link/open.ts'
import type { Sql } from '../person/store.ts'
import type { Kept } from '../update/plan.ts'

export interface Row {
  id: string
  /** The persona it belongs to, by the id the app gave it. */
  persona: string
  /** The storage of that persona. */
  storage: string
  /** Whether the app may work there. */
  allowed: boolean
  /** The address of the synced calendar in Hypersona. */
  resource: string
  name: string
  folder: string
  folderName: string
  colour: Colour
  source: Source
  site: string
  paused: boolean
  timeZone: string
  /** What was read last, when the next update may ask only for what changed since. */
  version: Version | undefined
  /** Whether the events its folder already held were looked at. */
  settled: boolean
  updated: number | undefined
  problem: LinkProblem | undefined
  /** When the link began to fail, and how often it did since. */
  failing: number | undefined
  failures: number
  /** When the calendar began to miss most of its events. */
  doubtful: number | undefined
  /** The person stopped following it, and its events stay or go. */
  removing: 'keep' | 'delete' | undefined
}

export interface NewRow extends Pick<Row, 'persona' | 'resource' | 'name' | 'folder' | 'folderName' | 'colour' | 'source' | 'site' | 'paused' | 'timeZone' | 'settled'> {
  due: number
}

/** What is remembered of an event that was written. */
export interface KeptEvent extends Kept {
  resource: string
  /** When an event that happens once is over, or null for a series. */
  over: number | null
  /** It does not happen before this moment (any more), or null when it never does. */
  next: number | null
}

const EVENT = 'key, name, print, begins, repeats, over, next, resource'

const HISTORY = 10

const UNSURE = '(allowed = 0 OR NOT EXISTS (SELECT 1 FROM calendar WHERE persona = persona.id AND due IS NOT NULL))'

const COLUMNS = { name: 'name', folder: 'folder', folderName: 'folder_name', colour: 'colour', source: 'source', site: 'site', paused: 'paused', settled: 'settled', updated: 'updated', problem: 'problem', failing: 'failing', failures: 'failures', doubtful: 'doubtful', removing: 'removing', due: 'due', run: 'run' } as const

type Change = Partial<Pick<Row, Exclude<keyof typeof COLUMNS, 'due' | 'run'>> & { due: number | undefined, run: string | undefined, version: Version | undefined }>

export class CalendarStore {
  readonly #sql: Sql

  constructor(sql: Sql) {
    this.#sql = sql
    sql.exec(`CREATE TABLE IF NOT EXISTS calendar (
      id TEXT PRIMARY KEY,
      persona TEXT NOT NULL REFERENCES persona (id) ON DELETE CASCADE,
      resource TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      folder TEXT NOT NULL,
      folder_name TEXT NOT NULL,
      colour TEXT NOT NULL,
      source TEXT NOT NULL,
      site TEXT NOT NULL,
      paused INTEGER NOT NULL,
      time_zone TEXT NOT NULL,
      version_host TEXT,
      version_tag TEXT,
      settled INTEGER NOT NULL,
      updated INTEGER,
      problem TEXT,
      failing INTEGER,
      failures INTEGER NOT NULL DEFAULT 0,
      doubtful INTEGER,
      removing TEXT,
      due INTEGER,
      run TEXT
    ) STRICT`)
    sql.exec(`CREATE TABLE IF NOT EXISTS event (
      calendar TEXT NOT NULL REFERENCES calendar (id) ON DELETE CASCADE,
      key TEXT NOT NULL,
      name TEXT NOT NULL,
      print TEXT NOT NULL,
      begins INTEGER NOT NULL,
      repeats TEXT NOT NULL,
      over INTEGER,
      next INTEGER,
      resource TEXT NOT NULL,
      PRIMARY KEY (calendar, key)
    ) STRICT, WITHOUT ROWID`)
    sql.exec(`CREATE TABLE IF NOT EXISTS history (
      calendar TEXT NOT NULL REFERENCES calendar (id) ON DELETE CASCADE,
      at INTEGER NOT NULL,
      added INTEGER NOT NULL,
      changed INTEGER NOT NULL,
      removed INTEGER NOT NULL,
      problem TEXT
    ) STRICT`)
    sql.exec('CREATE TABLE IF NOT EXISTS opened (at INTEGER NOT NULL) STRICT')
  }

  /** Every calendar, in the order they were added, also those that are being removed. */
  all(): Row[] {
    return this.#rows('')
  }

  get(id: string): Row | undefined {
    return this.#rows('WHERE calendar.id = ?', id)[0]
  }

  /** Adds a calendar, or changes the one that was found in Hypersona meanwhile, and answers with its id. */
  add(row: NewRow): string {
    const [added] = this.#sql.exec(
      `INSERT INTO calendar (id, persona, resource, name, folder, folder_name, colour, source, site, paused, time_zone, settled, due)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (resource) DO UPDATE SET time_zone = excluded.time_zone, folder_name = excluded.folder_name RETURNING id`,
      randomUUID(), row.persona, row.resource, row.name, row.folder, row.folderName, row.colour, row.source, row.site, Number(row.paused), row.timeZone, Number(row.settled), row.due,
    )
    return added!.id as string
  }

  /** Changes what is given. A field that is given as undefined is emptied. */
  change(id: string, change: Change): void {
    const { version, ...fields } = change
    const values = Object.entries(fields).map(([field, value]): [string, string | number | boolean | undefined] => [COLUMNS[field as keyof typeof COLUMNS], value])
    if ('version' in change) values.push(['version_host', version?.host], ['version_tag', version?.tag])
    this.#sql.exec(`UPDATE calendar SET ${values.map(([column]) => `${column} = ?`).join(', ')} WHERE id = ?`,
      ...values.map(([, value]) => typeof value === 'boolean' ? Number(value) : value ?? null), id)
  }

  drop(id: string): void {
    this.#sql.exec('DELETE FROM calendar WHERE id = ?', id)
  }

  // When to work

  /** The calendars that are to be updated by now, the longest waiting first. */
  due(now: number): string[] {
    return this.#sql.exec('SELECT calendar.id FROM calendar JOIN persona ON persona.id = persona WHERE allowed = 1 AND due <= ? ORDER BY due', now).map(({ id }) => id as string)
  }

  /**
   * The personas to ask Hypersona about: the app may not work on them, or they have no calendar whose update would show
   * that. `lost` is since when the app may not.
   */
  unsure(before: number): { id: string, storage: string, lost: number | null }[] {
    return this.#sql.exec(`SELECT id, storage, lost FROM persona WHERE ${UNSURE} AND asked <= ?`, before) as { id: string, storage: string, lost: number | null }[]
  }

  /** When there is something to do next: a calendar to update, or a persona that was last asked about `every` before. */
  soonest(every: number): number | undefined {
    const [row] = this.#sql.exec(`SELECT min(at) AS at FROM (
      SELECT due AS at FROM calendar JOIN persona ON persona.id = persona WHERE allowed = 1
      UNION ALL SELECT asked + ? FROM persona WHERE ${UNSURE})`, every)
    return (row?.at ?? undefined) as number | undefined
  }

  /** Whatever waited for this persona is to be done now. */
  wake(persona: string, now: number): void {
    this.#sql.exec('UPDATE calendar SET due = ? WHERE persona = ? AND due IS NOT NULL', now, persona)
  }

  /** The name of an update that is under way. One that was broken off goes on under the same name. */
  run(id: string): string {
    const run = this.#sql.exec('SELECT run FROM calendar WHERE id = ?', id)[0]?.run as string | null | undefined
    if (run) return run
    const fresh = randomUUID()
    this.change(id, { run: fresh })
    return fresh
  }

  /** Counts one more opening of a link, and answers false when there were too many in the last hour. */
  mayOpen(now: number, most: number): boolean {
    this.#sql.exec('DELETE FROM opened WHERE at <= ?', now - 60 * 60_000)
    if (this.#sql.exec('SELECT count(*) AS count FROM opened')[0]!.count as number >= most) return false
    this.#sql.exec('INSERT INTO opened (at) VALUES (?)', now)
    return true
  }

  // The events of a calendar

  events(calendar: string): KeptEvent[] {
    return this.#sql.exec(`SELECT ${EVENT} FROM event WHERE calendar = ?`, calendar) as unknown as KeptEvent[]
  }

  count(calendar: string): number {
    return this.#sql.exec('SELECT count(*) AS count FROM event WHERE calendar = ?', calendar)[0]!.count as number
  }

  /** The events that may happen after a moment, the soonest first. */
  ahead(calendar: string, after: number, most: number): KeptEvent[] {
    return this.#sql.exec(
      `SELECT ${EVENT} FROM event WHERE calendar = ? AND next IS NOT NULL AND (over IS NULL OR over > ?) ORDER BY next LIMIT ?`,
      calendar, after, most,
    ) as unknown as KeptEvent[]
  }

  /** Remembers an event that was written. It does nothing for a calendar that was removed meanwhile. */
  put(calendar: string, { key, name, print, begins, repeats, over, next, resource }: KeptEvent): void {
    this.#sql.exec(
      `INSERT INTO event (calendar, ${EVENT}) SELECT id, ?, ?, ?, ?, ?, ?, ?, ? FROM calendar WHERE id = ?
       ON CONFLICT (calendar, key) DO UPDATE SET name = excluded.name, print = excluded.print, begins = excluded.begins, repeats = excluded.repeats, over = excluded.over, next = excluded.next, resource = excluded.resource`,
      key, name, print, begins, repeats, over, next, resource, calendar,
    )
  }

  later(calendar: string, key: string, next: number | null): void {
    this.#sql.exec('UPDATE event SET next = ? WHERE calendar = ? AND key = ?', next, calendar, key)
  }

  rename(calendar: string, from: string, to: string): void {
    this.#sql.exec('UPDATE OR REPLACE event SET key = ? WHERE calendar = ? AND key = ?', to, calendar, from)
  }

  forget(calendar: string, key: string): void {
    this.#sql.exec('DELETE FROM event WHERE calendar = ? AND key = ?', calendar, key)
  }

  /** Nothing that was written is there any more. */
  empty(calendar: string): void {
    this.#sql.exec('DELETE FROM event WHERE calendar = ?', calendar)
  }

  // What the person sees of it

  history(calendar: string): Update[] {
    return this.#sql.exec('SELECT at, added, changed, removed, problem FROM history WHERE calendar = ? ORDER BY rowid DESC', calendar)
      .map(({ at, added, changed, removed, problem }) => ({
        at: new Date(at as number).toISOString(),
        ...(problem === null ? { added: added as number, changed: changed as number, removed: removed as number } : { problem: problem as LinkProblem }),
      }))
  }

  tell(calendar: string, at: number, { added = 0, changed = 0, removed = 0, problem }: { added?: number, changed?: number, removed?: number, problem?: LinkProblem }): void {
    this.#sql.exec('INSERT INTO history (calendar, at, added, changed, removed, problem) SELECT id, ?, ?, ?, ?, ? FROM calendar WHERE id = ?', at, added, changed, removed, problem ?? null, calendar)
    this.#sql.exec('DELETE FROM history WHERE calendar = ? AND rowid NOT IN (SELECT rowid FROM history WHERE calendar = ? ORDER BY rowid DESC LIMIT ?)', calendar, calendar, HISTORY)
  }

  #rows(where: string, ...values: string[]): Row[] {
    return this.#sql.exec(`SELECT calendar.*, persona.storage, persona.allowed FROM calendar JOIN persona ON persona.id = calendar.persona ${where} ORDER BY calendar.rowid`, ...values)
      .map(rowOf)
  }
}

function rowOf(row: Record<string, unknown>): Row {
  const text = (name: string) => row[name] as string
  const maybe = <T>(name: string) => (row[name] ?? undefined) as T | undefined
  return {
    id: text('id'),
    persona: text('persona'),
    storage: text('storage'),
    allowed: row.allowed === 1,
    resource: text('resource'),
    name: text('name'),
    folder: text('folder'),
    folderName: text('folder_name'),
    colour: text('colour') as Colour,
    source: text('source') as Source,
    site: text('site'),
    paused: row.paused === 1,
    timeZone: text('time_zone'),
    version: row.version_host === null ? undefined : { host: text('version_host'), tag: text('version_tag') },
    settled: row.settled === 1,
    updated: maybe('updated'),
    problem: maybe('problem'),
    failing: maybe('failing'),
    failures: row.failures as number,
    doubtful: maybe('doubtful'),
    removing: maybe('removing'),
  }
}
