/**
 * The built Worker in Cloudflare's own runtime (`npm run build` first), with a made-up Hypersona outside it. It shows what
 * Node can't: that the runtime takes the requests of the SDK, and that each person has a database that lasts.
 */
import { readFile } from 'node:fs/promises'
import { Miniflare, Response as Answer, type Request as Asked } from 'miniflare'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { HOLIDAYS_LINK, type Home } from '../../src/shared/api.ts'
import { Browser } from '../browser.ts'
import { FakeHypersona, newServiceKey } from '../hypersona.ts'
import { file } from '../world.ts'

const ADDRESS = 'https://feeds.test'
const NOOR = { person: 'noor', persona: 'family', name: 'Family' }
const KIM = { person: 'kim', persona: 'club', name: 'Club' }
const LEE = { person: 'lee', persona: 'team', name: 'Team' }
const SAM = { person: 'sam', persona: 'home', name: 'Home' }

const LINK = 'https://club.example.org/agenda.ics?key=secret'
// This runtime has the real clock.
const YEAR = new Date().getFullYear() + 1
let calendar = file(`match ${YEAR}-06-12T19:00`, `dinner ${YEAR}-06-15T18:30`)

let worker: Miniflare
let hypersona: FakeHypersona
/** Where the made-up Hypersona sends the app instead of answering. */
let elsewhere: string | undefined
const reached: string[] = []

const ask = async (request: Request): Promise<Response> => {
  const body = request.body ? await request.text() : undefined
  const answer = await worker.dispatchFetch(request.url, { method: request.method, headers: [...request.headers], redirect: 'manual', ...(body === undefined ? {} : { body }) })
  return new Response(answer.status === 204 ? null : await answer.arrayBuffer(), { status: answer.status, headers: [...answer.headers] })
}
const home = async (someone: Browser): Promise<Home> => (await someone.go('/api/home')).json()

/** Everything the Worker asks of another server comes here. */
async function outside(request: Asked): Promise<Answer> {
  reached.push(request.url)
  const { hostname, searchParams } = new URL(request.url)
  // The runtime looks a name up over https.
  if (hostname === 'cloudflare-dns.com') {
    const [name, isV4] = [searchParams.get('name'), searchParams.get('type') === 'A']
    return Answer.json({ Status: 0, Question: [{ name, type: isV4 ? 1 : 28 }], ...(isV4 ? { Answer: [{ name, type: 1, TTL: 60, data: '93.184.215.14' }] } : {}) })
  }
  if (request.url === LINK) return new Answer(calendar)
  if (elsewhere !== undefined) return new Answer(null, { status: 307, headers: { Location: elsewhere } })
  const answer = await hypersona.fetch(request.url, { method: request.method, headers: [...request.headers], ...(request.body ? { body: await request.text() } : {}) })
  return new Answer(answer.status === 204 ? null : await answer.arrayBuffer(), { status: answer.status, headers: [...answer.headers] })
}

beforeAll(async () => {
  hypersona = new FakeHypersona('https://hypersona.test', async () => (await ask(new Request(`${ADDRESS}/client.json`))).json())
  const text = (value: string) => ({ type: 'text' as const, value })
  worker = new Miniflare({
    workers: [{
      config: {
        name: 'calendar-feeds',
        compatibilityDate: '2026-12-01',
        compatibilityFlags: ['nodejs_compat'],
        manifest: { mainModule: 'index.js', modules: { 'index.js': { type: 'esm', contents: await readFile('dist/worker/index.js', 'utf8') } } },
        env: {
          DATABASES: text('anywhere'),
          APP_URL: text(ADDRESS),
          HYPERSONA_URL: text(hypersona.base),
          COOKIE_KEY: text('A'.repeat(43)),
          SERVICE_KEY: text(JSON.stringify(await newServiceKey())),
          PEOPLE: { type: 'durable-object', worker: 'calendar-feeds', exportName: 'PersonObject' },
          SIGN_INS: { type: 'rate-limit', namespace: '1', simple: { limit: 10, period: 60 } },
          ASSETS: { type: 'fetcher', handler: () => new Answer('<!doctype html>') },
        },
        exports: { PersonObject: { type: 'durable-object', storage: 'sqlite' } },
      },
      dev: { outboundService: { type: 'fetcher', handler: outside } },
    }],
  })
  await worker.ready
})

afterAll(() => worker.dispose())

it('connects people, each with a database of their own, and forgets one who asks', async () => {
  const noor = new Browser(ADDRESS, ask)
  const sam = new Browser(ADDRESS, ask)
  hypersona.visitor = NOOR
  expect((await noor.connect(hypersona)).headers.get('Location')).toBe('/')
  hypersona.visitor = SAM
  await sam.connect(hypersona)
  expect((await home(noor)).personas).toMatchObject([{ name: 'Family', connected: true }])
  expect((await home(sam)).personas).toMatchObject([{ name: 'Home', connected: true }])
  expect(hypersona.live.size).toBe(0)

  expect((await noor.go('/api/me', { method: 'DELETE' })).status).toBe(204)
  hypersona.visitor = { ...NOOR, persona: 'work', name: 'Work' }
  await noor.connect(hypersona)
  expect((await home(noor)).personas.map(({ name }) => name)).toEqual(['Work'])
  expect((await home(sam)).personas).toHaveLength(1)

  await sam.go('/api/sign-out', { method: 'POST' })
  expect((await sam.go('/api/home')).status).toBe(401)
})

it('keeps the calendars of a person up to date by itself', async () => {
  const kim = new Browser(ADDRESS, ask)
  const { storages } = hypersona
  const storage = hypersona.storage(KIM)
  hypersona.visitor = KIM
  await kim.connect(hypersona)
  const { personas: [persona] } = await home(kim)
  const added = await kim.go('/api/calendars', { method: 'POST', body: JSON.stringify({ link: LINK, name: 'Club', persona: persona!.id, folder: { name: 'Club' }, colour: 'blue', timeZone: 'Europe/Brussels' }) })
  expect(added.status).toBe(200)
  expect(storages.all(storage).map(({ summary }) => summary).sort()).toEqual(['dinner', 'match'])
  expect((await home(kim)).calendars).toMatchObject([{ name: 'Club', state: 'following', next: { title: 'match' } }])

  // Hypersona has calendars of someone who comes back. Nobody asks for their events: the runtime wakes the app.
  expect((await kim.go('/api/me', { method: 'DELETE' })).status).toBe(204)
  const [followed] = storages.calendars(storage)
  storages.change(followed!['@id'], { link: HOLIDAYS_LINK })
  await kim.connect(hypersona)
  expect((await home(kim)).calendars).toMatchObject([{ name: 'Club' }])
  await vi.waitFor(() => expect(storages.all(storage).map(({ summary }) => summary)).toContain('Easter Monday'), 10_000)

  const { id } = (await home(kim)).calendars[0]!
  expect((await kim.go(`/api/calendars/${id}?events=delete`, { method: 'DELETE' })).status).toBe(204)
  expect(storages.calendars(storage)).toEqual([])
  expect((await home(kim)).calendars).toEqual([])
}, 30_000)

it('stops an update that is under way when a person has everything removed', async () => {
  // Someone at another address: this one signed in too often by now.
  const lee = new Browser(ADDRESS, (request) => {
    request.headers.set('CF-Connecting-IP', '198.51.100.3')
    return ask(request)
  })
  hypersona.visitor = LEE
  await lee.connect(hypersona)
  const { personas: [persona] } = await home(lee)
  const before = calendar
  calendar = file(...Array.from({ length: 500 }, (_, index) => `e${index} ${YEAR}-03-01T10:00`))
  const events = () => hypersona.storages.all(hypersona.storage(LEE)).length
  const adding = lee.go('/api/calendars', { method: 'POST', body: JSON.stringify({ link: LINK, name: 'Club', persona: persona!.id, folder: { name: 'Club' }, colour: 'blue', timeZone: 'Europe/Brussels' }) })
  await vi.waitFor(() => expect(events()).toBeGreaterThan(10), 10_000)
  expect((await lee.go('/api/me', { method: 'DELETE' })).status).toBe(204)
  const then = events()
  expect(then).toBeLessThan(500)
  await adding
  await new Promise(resolve => setTimeout(resolve, 1_000))
  // Six events are written at a time, and those were on their way.
  expect(events()).toBeLessThanOrEqual(then + 6)
  calendar = before
}, 30_000)

it('never follows Hypersona to another address with what it sends', async () => {
  elsewhere = 'https://evil.example/'
  const answer = await new Browser(ADDRESS, ask).go('/auth/sign-in')
  expect(answer.headers.get('Location')).toBe('/?connect=failed')
  expect(reached.filter(address => address.startsWith(elsewhere!))).toEqual([])
  elsewhere = undefined
})

it('stops a visitor who tries to sign in too often, and nobody else', async () => {
  const from = (ip: string) => ask(new Request(`${ADDRESS}/auth/sign-in`, { headers: { 'CF-Connecting-IP': ip } }))
  const loop = []
  for (let time = 0; time < 12; time++) loop.push((await from('198.51.100.1')).headers.get('Location'))
  expect(loop.filter(to => to === '/?connect=failed').length).toBeGreaterThanOrEqual(1)
  expect(loop[0]).not.toBe('/?connect=failed')
  expect((await from('198.51.100.2')).headers.get('Location')).not.toBe('/?connect=failed')
})
