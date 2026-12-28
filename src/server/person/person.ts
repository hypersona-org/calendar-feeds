/** Everything the server asks of one person's database object. */
import type { Calendars } from '../calendars/calendars.ts'
import type { PersonStore } from './store.ts'

type Later<T> = { [K in keyof T]: T[K] extends (...given: infer G) => infer R ? (...given: G) => Promise<Awaited<R>> : never }

export interface Person extends
  /** Keeps a persona the person connected, tells its storage, and ends every session. */
  Later<Pick<PersonStore, 'keep' | 'storage' | 'signOut'>>,
  Later<Pick<Calendars, 'home' | 'details' | 'look' | 'folders' | 'add' | 'updateNow' | 'follow' | 'change' | 'replaceLink' | 'remove'>> {
  /** Removes everything about them, or answers false when a session that began then has ended. */
  forget(since: number): Promise<boolean>
}
