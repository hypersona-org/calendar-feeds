/** A made-up Hypersona: the part of its sign-in that this app uses, strict where the real one is. */
import { createLocalJWKSet, jwtVerify, SignJWT, calculateJwkThumbprint, type JWK } from 'jose'

import { FakeStorages } from './storages.ts'

export interface Someone { person: string, persona: string, name?: string }

const json = (body: unknown, status = 200) => Response.json(body, { status })
const refuse = (error: string, status = 400) => json({ error }, status)

export class FakeHypersona {
  /** Who is at the keyboard, or undefined when they say no. */
  visitor: Someone | undefined
  /** Whether they leave "Works while you're away" on. */
  whileAway = true
  /** What was asked, without its secrets. */
  readonly asked: { path: string, form: URLSearchParams }[] = []
  /** The storages the app may work on by itself. */
  readonly allowed = new Set<string>()
  readonly live = new Set<string>()
  /** What was asked of any other website, with whether a token came along. */
  readonly elsewhere: { url: string, token: boolean }[] = []
  /** What is in the personas. */
  readonly storages: FakeStorages
  /** The tokens of services, each with the storage it is for. */
  readonly #services = new Map<string, string>()
  readonly base: string
  readonly #document: () => Promise<Record<string, unknown>>
  readonly #pushed = new Map<string, URLSearchParams>()
  readonly #codes = new Map<string, { request: URLSearchParams, who: Someone }>()

  constructor(base: string, document: () => Promise<Record<string, unknown>>) {
    this.base = base
    this.#document = document
    this.storages = new FakeStorages(base)
  }

  storage({ persona }: Someone): string {
    return `${this.base}/p/${persona}/storage`
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init)
    const { origin, pathname } = new URL(request.url)
    if (origin !== this.base) {
      this.elsewhere.push({ url: request.url, token: request.headers.has('Authorization') })
      return refuse('invalid_token', 401)
    }
    if (pathname === '/.well-known/oauth-authorization-server') return json(this.#metadata())
    if (!pathname.startsWith('/oauth/')) {
      const storage = this.#services.get(request.headers.get('Authorization')?.slice('Bearer '.length) ?? '')
      if (storage === undefined || !this.allowed.has(storage)) return json({ code: 'invalid_token' }, 401)
      return this.storages.answer(request, storage)
    }
    const form = new URLSearchParams(await request.text())
    this.asked.push({ path: pathname, form })
    if (pathname === '/oauth/par') return this.#push(form)
    if (pathname === '/oauth/token') return form.get('grant_type') === 'authorization_code' ? this.#code(form) : this.#service(form)
    if (pathname === '/oauth/revoke') {
      this.live.delete(form.get('token')!)
      return new Response()
    }
    return refuse('not_found', 404)
  }

  /** What the person does on Hypersona's page: the address they are sent back to. */
  approve(to: string): string {
    const url = new URL(to)
    if (url.pathname !== '/oauth/authorize') throw new Error('Sent somewhere else')
    const request = this.#pushed.get(url.searchParams.get('request_uri')!)!
    const back = new URL(request.get('redirect_uri')!)
    back.searchParams.set('state', request.get('state')!)
    back.searchParams.set('iss', this.base)
    if (!this.visitor) {
      back.searchParams.set('error', 'access_denied')
      return back.href
    }
    const code = crypto.randomUUID()
    this.#codes.set(code, { request, who: this.visitor })
    if (this.whileAway) this.allowed.add(this.storage(this.visitor))
    back.searchParams.set('code', code)
    return back.href
  }

  #metadata() {
    return {
      issuer: this.base,
      authorization_endpoint: `${this.base}/oauth/authorize`,
      token_endpoint: `${this.base}/oauth/token`,
      pushed_authorization_request_endpoint: `${this.base}/oauth/par`,
      revocation_endpoint: `${this.base}/oauth/revoke`,
      code_challenge_methods_supported: ['S256'],
      authorization_response_iss_parameter_supported: true,
    }
  }

  async #push(form: URLSearchParams): Promise<Response> {
    const document = await this.#document()
    if (form.get('client_id') !== document.client_id) return refuse('invalid_client', 401)
    if (!(document.redirect_uris as string[]).includes(form.get('redirect_uri')!)) return refuse('invalid_request')
    const uri = `urn:ietf:params:oauth:request_uri:${crypto.randomUUID()}`
    this.#pushed.set(uri, form)
    return json({ request_uri: uri, expires_in: 60 }, 201)
  }

  async #code(form: URLSearchParams): Promise<Response> {
    const known = this.#codes.get(form.get('code')!)
    this.#codes.delete(form.get('code')!)
    if (!known) return refuse('invalid_grant')
    const { request, who } = known
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(form.get('code_verifier')!)))
    if (btoa(String.fromCharCode(...digest)).replace(/\+/gu, '-').replace(/\//gu, '_').replace(/=/gu, '') !== request.get('code_challenge')) return refuse('invalid_grant')
    const token = crypto.randomUUID()
    this.live.add(token)
    const claims = { nonce: request.get('nonce'), ...(who.name === undefined ? {} : { 'https://hypersona.app/ns/claims#persona_name': who.name }) }
    return json({
      access_token: token,
      token_type: 'Bearer',
      expires_in: 300,
      id_token: await new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setIssuer(this.base).setAudience(request.get('client_id')!)
        .setSubject(`${this.base}/cid/o/${who.person}`).sign(new Uint8Array(32)),
      authorization_details: [{ type: 'https://hypersona.app/ns/rar#persona-data', locations: [`${this.base}/p/${who.persona}/`] }],
    })
  }

  /** A service that signs in for itself: its key must be the one in its document, and the person must allow it. */
  async #service(form: URLSearchParams): Promise<Response> {
    const { id, authentication } = await this.#document() as { id: string, authentication: { id: string, publicKeyJwk: JWK }[] }
    const keys = createLocalJWKSet({ keys: authentication.map(method => ({ ...method.publicKeyJwk, kid: method.id.split('#')[1], alg: 'ES256' })) })
    try {
      await jwtVerify(form.get('subject_token')!, keys, { issuer: id, subject: id, audience: this.base })
    }
    catch {
      return refuse('invalid_grant')
    }
    if (!this.allowed.has(form.get('resource')!)) return refuse('invalid_grant')
    const token = crypto.randomUUID()
    this.#services.set(token, form.get('resource')!)
    return json({ access_token: token, token_type: 'Bearer', expires_in: 300 })
  }
}

export async function newServiceKey(): Promise<JsonWebKey & { kid: string }> {
  const { privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair
  const key = await crypto.subtle.exportKey('jwk', privateKey) as JsonWebKey
  return { ...key, kid: (await calculateJwkThumbprint(key)).slice(0, 12) }
}
