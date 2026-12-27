/**
 * How the app connects to Hypersona. A person approves once, on Hypersona's own page, that the app works on their
 * events and synced calendars, also while they are away. From then on the app signs in for itself with its own key.
 * So the tokens of the person's visit are revoked as soon as the app knows who they are, and none is ever kept.
 */
import { OAuthError, OAuthSession, ServiceSession, type AccessRequest, type SessionStore, type StartOptions } from '@hypersona-org/sdk/oauth'
import type { Settings } from '../settings.ts'
import { CALLBACK, clientId } from './client.ts'

export const EVENT = 'https://hypersona.org/shapehub/calendar@1#Event'
export const SYNCED_CALENDAR = 'https://hypersona.org/shapehub/calendar@1#SyncedCalendar'

const ACCESS: AccessRequest = {
  datatypes: [SYNCED_CALENDAR, EVENT],
  actions: ['read', 'create', 'modify', 'delete'],
  purpose: 'Keep the calendars you add here up to date',
}

export interface Connected {
  /** The person's identifier, the same for each of their personas. */
  person: string
  /** The storage of the persona they chose. */
  storage: string
  /** What they call that persona, when they gave it a name. */
  name?: string
  /** Whether the app may work on it while they are away. */
  allowed: boolean
}

export class Hypersona {
  readonly #settings: Settings
  readonly #fetch: typeof fetch
  readonly #now: () => Date

  constructor(settings: Settings, doFetch: typeof fetch, now: () => Date) {
    this.#settings = settings
    this.#fetch = doFetch
    this.#now = now
  }

  /** Where to send the person, and what to remember until they are back. */
  async start(options: StartOptions): Promise<{ to: string, pending: string }> {
    const kept = new Map<string, string>()
    const { href } = await this.#visit(kept, this.#fetch).start(options)
    return { to: href, pending: JSON.stringify([...kept]) }
  }

  /** Reads the answer that the person came back with. It throws when it is not the answer to what was asked. */
  async finish(callback: string, pending: string): Promise<Connected> {
    const requests: Promise<unknown>[] = []
    const visit = this.#visit(new Map(JSON.parse(pending) as [string, string][]), (input, init) => {
      const request = this.#fetch(input, init)
      requests.push(request.catch(() => undefined))
      return request
    })
    await visit.complete(callback)
    const connection = visit.connection()
    if (!connection) throw new OAuthError('invalid_token_response', 'The answer names no persona')
    // The SDK sends the revocation without waiting for it, and a Worker stops once it has answered.
    visit.disconnect()
    await Promise.all(requests)
    const { subject, storage, name } = connection
    return { person: subject, storage, ...(name === undefined ? {} : { name }), allowed: await this.#allowed(storage) }
  }

  /** The app's own way into one persona's storage. */
  service(storage: string): ServiceSession {
    const { hypersona, address, serviceKey } = this.#settings
    return new ServiceSession({
      issuer: hypersona,
      clientId: clientId(address),
      storage,
      key: serviceKey,
      keyId: serviceKey.kid,
      fetch: this.#fetch,
      now: () => this.#now().getTime(),
    })
  }

  async #allowed(storage: string): Promise<boolean> {
    try {
      await this.service(storage).fresh()
      return true
    }
    catch (error) {
      if (refused(error)) return false
      throw error
    }
  }

  #visit(kept: Map<string, string>, doFetch: typeof fetch): OAuthSession {
    const { hypersona, address } = this.#settings
    const store: SessionStore = {
      getItem: key => kept.get(key) ?? null,
      setItem: (key, value) => void kept.set(key, value),
      removeItem: key => void kept.delete(key),
    }
    return new OAuthSession({
      issuer: hypersona,
      clientId: clientId(address),
      redirectUri: address + CALLBACK,
      access: ACCESS,
      whileAway: true,
      store,
      fetch: doFetch,
      now: () => this.#now().getTime(),
    })
  }
}

/** Whether Hypersona says that the person does not let the app in (any more). Anything else may pass. */
export function refused(error: unknown): boolean {
  return error instanceof OAuthError && error.code === 'invalid_grant'
}
