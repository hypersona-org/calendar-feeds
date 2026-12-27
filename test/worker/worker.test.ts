/**
 * The built Worker in Cloudflare's own runtime (`npm run build` first), with a made-up Hypersona outside it. It shows what
 * Node can't: that the runtime takes the requests of the SDK, and that each person has a database that lasts.
 */
import { readFile } from 'node:fs/promises'
import { Miniflare, Response as Answer, type Request as Asked } from 'miniflare'
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { Home } from '../../src/shared/api.ts'
import { Browser } from '../browser.ts'
import { FakeHypersona, newServiceKey } from '../hypersona.ts'

const ADDRESS = 'https://feeds.test'
const NOOR = { person: 'noor', persona: 'family', name: 'Family' }
const SAM = { person: 'sam', persona: 'home', name: 'Home' }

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
  if (elsewhere !== undefined) return new Answer(null, { status: 307, headers: { Location: elsewhere } })
  const answer = await hypersona.fetch(request.url, { method: request.method, headers: [...request.headers], ...(request.body ? { body: await request.text() } : {}) })
  return new Answer(await answer.arrayBuffer(), { status: answer.status, headers: [...answer.headers] })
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
