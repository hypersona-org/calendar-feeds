/**
 * The app's two cookies, sealed with its own key (AES-256-GCM), so that a browser can neither read nor change them:
 *
 * - the session: who is signed in, for 12 hours;
 * - the pending connection: what belongs to one way to Hypersona and back, for 10 minutes.
 *
 * Both are `__Host-` cookies: Secure, for this host alone. HttpOnly keeps scripts off them, and SameSite=Lax keeps them
 * off what another site sends, except when a person follows a link here.
 */
import { EncryptJWT, jwtDecrypt } from 'jose'

export const SESSION = { name: '__Host-calendar-feeds', seconds: 12 * 60 * 60 }
export const PENDING = { name: '__Host-calendar-feeds-connect', seconds: 10 * 60 }
type Kind = typeof SESSION

/** Who is signed in, and since when, in milliseconds. */
export interface Session { person: string, since: number }

export class Cookies {
  readonly #key: Uint8Array
  readonly #now: () => Date

  constructor(key: Uint8Array, now: () => Date) {
    this.#key = key
    this.#now = now
  }

  sealSession(person: string): Promise<string> {
    return this.#seal(SESSION, { person, since: this.#now().getTime() })
  }

  async openSession(cookie: string | undefined): Promise<Session | undefined> {
    const { person, since } = await this.#open(SESSION, cookie)
    return typeof person === 'string' && typeof since === 'number' ? { person, since } : undefined
  }

  sealPending(pending: string): Promise<string> {
    return this.#seal(PENDING, { pending })
  }

  async openPending(cookie: string | undefined): Promise<string | undefined> {
    const { pending } = await this.#open(PENDING, cookie)
    return typeof pending === 'string' ? pending : undefined
  }

  #seal({ name, seconds }: Kind, content: Record<string, unknown>): Promise<string> {
    const now = Math.floor(this.#now().getTime() / 1000)
    return new EncryptJWT(content)
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
      .setAudience(name)
      .setIssuedAt(now)
      .setExpirationTime(now + seconds)
      .encrypt(this.#key)
  }

  /** What a cookie holds: nothing when it is missing, changed, of the other kind or past its time. */
  async #open({ name }: Kind, cookie: string | undefined): Promise<Record<string, unknown>> {
    if (!cookie) return {}
    try {
      const { payload } = await jwtDecrypt(cookie, this.#key, {
        audience: name,
        keyManagementAlgorithms: ['dir'],
        contentEncryptionAlgorithms: ['A256GCM'],
        requiredClaims: ['exp'],
        currentDate: this.#now(),
      })
      return payload
    }
    catch {
      return {}
    }
  }
}
