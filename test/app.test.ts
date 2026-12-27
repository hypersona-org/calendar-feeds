import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Home } from '../src/shared/api.ts'
import { createApp } from '../src/server/app.ts'
import { clientDocument } from '../src/server/auth/client.ts'
import { PersonStore, type Person, type Sql } from '../src/server/person/store.ts'
import type { Settings } from '../src/server/settings.ts'
import { Browser } from './browser.ts'
import { FakeHypersona, newServiceKey } from './hypersona.ts'

const ADDRESS = 'https://feeds.test'
const settings: Settings = { address: ADDRESS, hypersona: 'https://hypersona.test', cookieKey: new Uint8Array(32).fill(7), serviceKey: await newServiceKey() }
const NOOR = { person: 'noor', persona: 'family', name: 'Family' }
const NOOR_AT_WORK = { person: 'noor', persona: 'work', name: 'Work' }
const SAM = { person: 'sam', persona: 'home', name: 'Home' }

let now: Date
let people: Map<string, Person>
let lines: unknown[][]
let app: ReturnType<typeof createApp>
let hypersona: FakeHypersona
let tries: string[]
let full: boolean

function database(): Person {
  let store = open()
  function open(): PersonStore {
    const db = new DatabaseSync(':memory:')
    const sql: Sql = { exec: (query, ...values) => db.prepare(query).all(...values) }
    return new PersonStore(sql)
  }
  const later = <T>(work: () => T) => new Promise<T>(resolve => resolve(work()))
  return {
    keep: (...given) => later(() => store.keep(...given)),
    personas: since => later(() => store.personas(since)),
    storage: (...given) => later(() => store.storage(...given)),
    signOut: (...given) => later(() => store.signOut(...given)),
    forget: () => later(() => { store = open() }),
  }
}

const browser = () => new Browser(ADDRESS, request => app.request(request))
const home = async (someone: Browser): Promise<Home> => (await someone.go('/api/home')).json()

beforeEach(() => {
  now = new Date('2027-01-10T12:00:00Z')
  people = new Map()
  lines = []
  tries = []
  full = false
  hypersona = new FakeHypersona(settings.hypersona, async () => (await app.request('/client.json')).json())
  app = createApp({
    settings,
    page: () => Promise.resolve(new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } })),
    person: (identifier) => {
      if (!people.has(identifier)) people.set(identifier, database())
      return people.get(identifier)!
    },
    mayTry: visitor => Promise.resolve(tries.push(visitor) > 0 && !full),
    from: request => request.headers.get('From-IP') ?? '192.0.2.1',
    fetch: hypersona.fetch,
    log: (...line) => void lines.push(line),
    now: () => now,
  })
})

describe('the app', () => {
  it('says that it is up', async () => {
    const answer = await app.request('/healthz')
    expect(answer.status).toBe(200)
    expect(await answer.json()).toEqual({ status: 'ok' })
  })

  it('answers every address with the headers that protect the page', async () => {
    for (const address of ['/', '/healthz', '/api/nothing', '/auth/sign-in']) {
      const { headers } = await app.request(address)
      // The whole policy, so that a source someone adds is noticed here.
      expect(headers.get('Content-Security-Policy')).toBe("default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; manifest-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'")
      expect(headers.get('X-Frame-Options')).toBe('DENY')
      expect(headers.get('X-Content-Type-Options')).toBe('nosniff')
      expect(headers.get('Referrer-Policy')).toBe('no-referrer')
      expect(headers.get('Strict-Transport-Security')).toContain('max-age=31536000')
    }
  })

  it('never answers an unknown address of its own with the page', async () => {
    const noor = browser()
    hypersona.visitor = NOOR
    await noor.connect(hypersona)
    for (const address of ['/api/nothing', '/auth/nothing']) {
      const answer = await noor.go(address)
      expect(answer.status).toBe(404)
      expect(await answer.json()).toEqual({ error: 'not_found' })
    }
  })

  it('answers only reads outside the API', async () => {
    expect((await app.request('/', { method: 'POST' })).status).toBe(404)
  })

  it('shows its public key and never the private one', async () => {
    const answer = await app.request('/client.json')
    const text = await answer.text()
    const document = JSON.parse(text) as { id: string, client_id: string, authentication: { id: string, publicKeyJwk: object }[] }
    expect(document.id).toBe(`${ADDRESS}/client.json`)
    expect(document.client_id).toBe(document.id)
    expect(document.authentication[0]!.id).toBe(`${document.id}#${settings.serviceKey.kid}`)
    expect(Object.keys(document.authentication[0]!.publicKeyJwk).sort()).toEqual(['crv', 'kty', 'x', 'y'])
    expect(text).not.toContain(settings.serviceKey.d)
    expect(text.length).toBeLessThan(5_000)
  })

  it('shows Hypersona who registered it, once it has been told', () => {
    expect(clientDocument(settings)).not.toHaveProperty('hypersona_verification')
    expect(clientDocument({ ...settings, verification: 'hsv_0123abc' })).toHaveProperty('hypersona_verification', 'hsv_0123abc')
  })
})

describe('connecting', () => {
  it('signs the person in and keeps the persona they chose', async () => {
    const noor = browser()
    hypersona.visitor = NOOR
    const back = await noor.connect(hypersona)
    expect([back.status, back.headers.get('Location')]).toEqual([302, '/'])
    expect(await home(noor)).toEqual({ personas: [{ id: expect.any(String) as string, name: 'Family', connected: true }], calendars: [] })
  })

  it('asks for events and synced calendars, also while the person is away, and for nothing else', async () => {
    await browser().go('/auth/sign-in')
    const { form } = hypersona.asked[0]!
    const details = JSON.parse(form.get('authorization_details')!) as { datatypes: string[], assignee?: string }[]
    expect(details.map(({ datatypes }) => datatypes.map(kind => kind.split('#')[1]))).toEqual([['SyncedCalendar', 'Event'], ['SyncedCalendar', 'Event']])
    expect(details.map(({ assignee }) => assignee)).toEqual([undefined, `${ADDRESS}/client.json`])
    expect(form.get('scope')).toBe('openid')
  })

  it('keeps no token: the one of the visit is revoked at once', async () => {
    const noor = browser()
    hypersona.visitor = NOOR
    await noor.connect(hypersona)
    expect(hypersona.asked.map(({ path }) => path)).toContain('/oauth/revoke')
    expect(hypersona.live.size).toBe(0)
  })

  it('shows the persona as not connected when the app may not work while the person is away', async () => {
    const noor = browser()
    hypersona.visitor = NOOR
    hypersona.whileAway = false
    await noor.connect(hypersona)
    expect((await home(noor)).personas).toMatchObject([{ name: 'Family', connected: false }])

    const [persona] = (await home(noor)).personas
    hypersona.whileAway = true
    await noor.connect(hypersona, `/auth/connect?persona=${persona!.id}`)
    const { form } = hypersona.asked.findLast(({ path }) => path === '/oauth/par')!
    expect([form.get('login_hint'), form.get('prompt')]).toEqual([hypersona.storage(NOOR), 'consent'])
    expect((await home(noor)).personas).toEqual([{ ...persona, connected: true }])
  })

  it('adds a second persona of the same person, and asks which', async () => {
    const noor = browser()
    hypersona.visitor = NOOR
    await noor.connect(hypersona)
    hypersona.visitor = NOOR_AT_WORK
    await noor.connect(hypersona, '/auth/connect')
    expect(hypersona.asked.findLast(({ path }) => path === '/oauth/par')!.form.get('prompt')).toBe('select_account')
    expect((await home(noor)).personas.map(({ name }) => name)).toEqual(['Family', 'Work'])
  })

  it('comes back quietly when the person says no', async () => {
    const someone = browser()
    const back = await someone.connect(hypersona)
    expect(back.headers.get('Location')).toBe('/')
    expect((await someone.go('/api/home')).status).toBe(401)
    expect(lines).toEqual([])
  })

  it('refuses an answer that this browser did not ask for, or that comes twice or too late', async () => {
    hypersona.visitor = NOOR
    const noor = browser()
    const away = await noor.go('/auth/sign-in')
    const back = hypersona.approve(away.headers.get('Location')!)

    // Someone else follows the link that was meant for Noor, with and without a sign-in of their own.
    const other = browser()
    expect((await other.go(back)).headers.get('Location')).toBe('/?connect=failed')
    await other.go('/auth/sign-in')
    expect((await other.go(back)).headers.get('Location')).toBe('/?connect=failed')
    expect((await other.go('/api/home')).status).toBe(401)

    const pending = new Map(noor.cookies)
    expect((await noor.go(back)).headers.get('Location')).toBe('/')
    const again = browser()
    for (const [name, value] of pending) again.cookies.set(name, value)
    expect((await again.go(back)).headers.get('Location')).toBe('/?connect=failed')

    const late = browser()
    const slow = hypersona.approve((await late.go('/auth/sign-in')).headers.get('Location')!)
    now = new Date(now.getTime() + 11 * 60_000)
    expect((await late.go(slow)).headers.get('Location')).toBe('/?connect=failed')
  })

  it('writes what went wrong without the address, which holds a code', async () => {
    hypersona.visitor = NOOR
    const noor = browser()
    const back = new URL(hypersona.approve((await noor.go('/auth/sign-in')).headers.get('Location')!))
    back.searchParams.set('code', 'a-code-of-someone')
    await noor.go(back.href)
    expect(lines).toMatchObject([['connect.not_finished', { code: 'invalid_grant' }]])
    expect(JSON.stringify(lines) + String((lines[0]![1] as Error).message)).not.toContain('a-code-of-someone')
  })
})

describe('one person and another', () => {
  let noor: Browser
  let sam: Browser

  beforeEach(async () => {
    noor = browser()
    sam = browser()
    hypersona.visitor = NOOR
    await noor.connect(hypersona)
    hypersona.visitor = SAM
    await sam.connect(hypersona)
  })

  it('see their own personas only, also with the id of the other’s', async () => {
    const [hers] = (await home(noor)).personas
    expect((await home(sam)).personas.map(({ name }) => name)).toEqual(['Home'])
    const count = hypersona.asked.length
    await sam.go(`/auth/connect?persona=${hers!.id}`)
    expect(hypersona.asked.slice(count).find(({ path }) => path === '/oauth/par')!.form.has('login_hint')).toBe(false)
  })

  it('never mix in one browser: whoever comes back from Hypersona is signed in', async () => {
    hypersona.visitor = SAM
    await noor.connect(hypersona, '/auth/connect')
    expect((await home(noor)).personas.map(({ name }) => name)).toEqual(['Home'])
  })

  it('can’t sign each other out or remove anything of the other', async () => {
    expect((await sam.go('/api/me', { method: 'DELETE' })).status).toBe(204)
    expect((await sam.go('/api/home')).status).toBe(401)
    expect((await home(noor)).personas).toHaveLength(1)
  })
})

describe('a session', () => {
  let noor: Browser

  beforeEach(async () => {
    noor = browser()
    hypersona.visitor = NOOR
    await noor.connect(hypersona)
  })

  it('is a sealed cookie for this host alone, that no script can read', async () => {
    const cookies = (await noor.connect(hypersona)).headers.getSetCookie()
    const session = cookies.find(cookie => cookie.startsWith('__Host-calendar-feeds='))!
    for (const part of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/', 'Max-Age=43200']) expect(session).toContain(part)
    expect(session).not.toContain('Domain')
    expect(session).not.toContain('noor')
  })

  it('ends after twelve hours', async () => {
    now = new Date(now.getTime() + 12 * 60 * 60_000 + 1_000)
    expect((await noor.go('/api/home')).status).toBe(401)
  })

  it('does not open when it was changed, or is a cookie of the other kind', async () => {
    const name = '__Host-calendar-feeds'
    const cookie = noor.cookies.get(name)!
    const middle = Math.floor(cookie.length / 2)
    await noor.go('/auth/sign-in')
    for (const wrong of [cookie.slice(0, middle) + (cookie[middle] === 'A' ? 'B' : 'A') + cookie.slice(middle + 1), noor.cookies.get(`${name}-connect`)!, 'x']) {
      noor.cookies.set(name, wrong)
      expect((await noor.go('/api/home')).status).toBe(401)
    }
  })

  it('ends on every device when the person signs out', async () => {
    const copy = browser()
    for (const [name, value] of noor.cookies) copy.cookies.set(name, value)
    now = new Date(now.getTime() + 1_000)
    expect((await noor.go('/api/sign-out', { method: 'POST' })).status).toBe(204)
    expect(noor.cookies.size).toBe(0)
    expect((await copy.go('/api/home')).status).toBe(401)
    now = new Date(now.getTime() + 1_000)
    await noor.connect(hypersona)
    expect((await home(noor)).personas).toHaveLength(1)
  })

  it('that has ended does not end the ones after it, and leaves nothing behind', async () => {
    const copy = browser()
    const copyAgain = () => { for (const [name, value] of old) copy.cookies.set(name, value) }
    const old = [...noor.cookies]
    now = new Date(now.getTime() + 1_000)
    await noor.go('/api/sign-out', { method: 'POST' })
    now = new Date(now.getTime() + 1_000)
    await noor.connect(hypersona)
    now = new Date(now.getTime() + 1_000)
    copyAgain()
    expect((await copy.go('/api/sign-out', { method: 'POST' })).status).toBe(204)
    expect((await home(noor)).personas).toHaveLength(1)

    await noor.go('/api/me', { method: 'DELETE' })
    copyAgain()
    await copy.go('/api/sign-out', { method: 'POST' })
    await noor.connect(hypersona)
    expect((await home(noor)).personas).toHaveLength(1)
  })

  it('changes nothing for a page of another site', async () => {
    for (const origin of ['https://evil.example', 'null', '']) {
      expect((await noor.go('/api/me', { method: 'DELETE', headers: { Origin: origin } })).status).toBe(403)
    }
    expect((await home(noor)).personas).toHaveLength(1)
  })

  it('takes no more than a small request', async () => {
    expect((await noor.go('/api/sign-out', { method: 'POST', body: 'x'.repeat(20_000) })).status).toBe(413)
  })

  it('removes everything the app keeps when the person asks, on every device', async () => {
    const copy = browser()
    for (const [name, value] of noor.cookies) copy.cookies.set(name, value)
    expect((await noor.go('/api/me', { method: 'DELETE' })).status).toBe(204)
    expect((await copy.go('/api/home')).status).toBe(401)
    expect((await copy.go('/api/me', { method: 'DELETE' })).status).toBe(401)
    now = new Date(now.getTime() + 1_000)
    await noor.connect(hypersona)
    expect((await home(noor)).personas).toHaveLength(1)
    expect((await copy.go('/api/home')).status).toBe(401)
  })
})

describe('someone who tries too often', () => {
  it('is stopped before Hypersona is asked anything, also on the way back', async () => {
    const noor = browser()
    hypersona.visitor = NOOR
    const back = hypersona.approve((await noor.go('/auth/sign-in')).headers.get('Location')!)
    const asked = hypersona.asked.length
    full = true
    for (const address of ['/auth/sign-in', '/auth/connect', back]) {
      expect((await noor.go(address)).headers.get('Location')).toBe('/?connect=failed')
    }
    expect(hypersona.asked).toHaveLength(asked)
    expect(noor.cookies.has('__Host-calendar-feeds')).toBe(false)
  })

  it('counts as one with every address of the same IPv6 network, and apart from others', async () => {
    for (const ip of ['2001:db8:1:2::1', '2001:DB8:1:2:ffff::9', '2001:db8:1:3::1', '192.0.2.7', '192.0.2.8']) {
      await app.request('/auth/sign-in', { headers: { 'From-IP': ip } })
    }
    expect(tries).toEqual(['2001:db8:1:2', '2001:db8:1:2', '2001:db8:1:3', '192.0.2.7', '192.0.2.8'])
  })
})

describe('when something else goes wrong', () => {
  it('says so without details', async () => {
    const noor = browser()
    hypersona.visitor = NOOR
    await noor.connect(hypersona)
    people.set(`${settings.hypersona}/cid/o/noor`, { ...database(), personas: () => Promise.reject(new Error('secret detail')) })
    const answer = await noor.go('/api/home')
    expect(answer.status).toBe(500)
    expect(await answer.json()).toEqual({ error: 'failed' })
    expect(lines).toMatchObject([['request.failed', {}]])
  })

  it('comes back when Hypersona cannot be reached', async () => {
    const off = createApp({ settings, page: () => Promise.reject(new Error()), person: () => database(), fetch: () => Promise.reject(new Error('offline')), mayTry: () => Promise.resolve(true), from: () => '192.0.2.1', log: (...line) => void lines.push(line), now: () => now })
    const answer = await off.request('/auth/sign-in')
    expect(answer.headers.get('Location')).toBe('/?connect=failed')
    expect(lines).toMatchObject([['connect.not_started', { code: 'discovery_failed' }]])
  })
})
