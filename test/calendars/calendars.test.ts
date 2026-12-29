import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Hypersona } from '../../src/server/auth/hypersona.ts'
import { EVENT, SYNCED_CALENDAR } from '../../src/server/calendars/kinds.ts'
import { HOLIDAYS_LINK } from '../../src/shared/api.ts'
import type { Browser } from '../browser.ts'
import { DAY, file, HOUR, NOOR, NOOR_AT_WORK, Page, SAM, settings, World } from '../world.ts'

const LINK = 'https://club.example.org/agenda.ics?key=secret-key'
const NEXT = ['match 2027-01-12T19:00', 'dinner 2027-01-15T18:30', 'camp 2027-02-20']
const MANY = Array.from({ length: 10 }, (_, index) => `e${index} 2027-02-${10 + index}T10:00`)

let world: World
let noor: Browser
let page: Page
let family: string

const names = () => world.hypersona.storages.all(family).map(({ summary }) => summary).sort()
const writes = () => world.hypersona.storages.writes.splice(0)
const latest = async (id: string) => (await page.details(id)).updates[0]

beforeEach(async () => {
  world = new World()
  world.ips = ['93.184.215.14']
  noor = await world.connected(NOOR)
  page = new Page(world, noor)
  family = world.hypersona.storage(NOOR)
  world.web.set(LINK, file(...NEXT))
})

describe('following a calendar', () => {
  it('shows what a link holds, and keeps nothing of it', async () => {
    const answer = await page.ask('POST', '/look', { link: LINK.replace('https', 'webcal'), timeZone: 'Europe/Brussels' })
    expect(await answer.json()).toEqual({
      found: {
        name: 'Running club', source: 'web', site: 'club.example.org', events: 3, until: '2027-02-19T23:00:00.000Z',
        next: [
          { title: 'match', start: '2027-01-12T19:00:00+01:00' },
          { title: 'dinner', start: '2027-01-15T18:30:00+01:00' },
          { title: 'camp', start: '2027-02-20T00:00:00+01:00', end: '2027-02-21T00:00:00+01:00', allDay: true },
        ],
      },
    })
    expect(world.hypersona.storages.writes).toEqual([])
    expect((await page.home()).calendars).toEqual([])
  })

  it('says why a link can’t be followed', async () => {
    world.web.set('https://club.example.org/page', '<html>')
    world.web.set('https://club.example.org/gone', 404)
    const look = async (link: string) => (await page.ask('POST', '/look', { link, timeZone: 'Europe/Brussels' })).json()
    expect(await look('https://club.example.org/page')).toEqual({ problem: 'not_a_calendar' })
    expect(await look('https://club.example.org/gone')).toEqual({ problem: 'gone' })
    expect(await look('https://10.0.0.1/a.ics')).toEqual({ problem: 'not_public' })
    expect(await look('https://app.hypersona.org/a.ics')).toEqual({ problem: 'not_public' })
    expect(await look('hello')).toMatchObject({ problem: expect.any(String) as string })
    // The log says why, and never which link it was.
    expect(world.lines).toMatchObject([
      ['link.refused', { code: 'not_a_calendar', status: undefined }], ['link.refused', { code: 'gone', status: 404 }],
      ['link.refused', { code: 'not_public' }], ['link.refused', { code: 'not_public' }], ['link.refused', { code: 'not_a_link' }],
    ])
    expect(JSON.stringify(world.lines)).not.toMatch(/example|10\.0|hypersona|hello/u)
  })

  it('writes the events to a new folder, and shows them', async () => {
    const id = await page.add(LINK, { name: 'Running' , colour: 'pink' })
    const { storages } = world.hypersona
    const [folder] = storages.folders(family)
    expect(folder!.title).toBe('Club')
    const [calendar] = storages.calendars(family)
    expect(calendar).toMatchObject({ name: 'Running', link: LINK, folder: folder!.id, color: 'pink' })
    const event = storages.all(family).find(({ summary }) => summary === 'match')!
    expect(event).toMatchObject({ '@type': 'Event', 'start': '2027-01-12T19:00:00+01:00', 'timeZone': 'Europe/Brussels', 'uid': 'match', 'calendar': calendar!['@id'] })
    expect(storages.items.get(event['@id'])!.container).toBe(folder!.id)

    const [shown] = (await page.home()).calendars
    expect(shown).toMatchObject({ id, name: 'Running', colour: 'pink', source: 'web', site: 'club.example.org', state: 'following', updated: '2027-01-10T12:00:00.000Z' })
    expect(shown).not.toHaveProperty('busy')
    expect(shown!.coming.map(({ title }) => title)).toEqual(['match', 'dinner'])
    expect(shown!.next).toEqual({ title: 'match', start: '2027-01-12T19:00:00+01:00' })
    expect(await page.details(id)).toMatchObject({ folder: { name: 'Club' }, events: 3, updates: [{ at: '2027-01-10T12:00:00.000Z', added: 3, changed: 0, removed: 0 }] })
  })

  it('answers while the events of a large calendar still come in, and says so until they are there', async () => {
    const { storages } = world.hypersona
    let go = () => {}
    const held = new Promise<void>(resolve => { go = resolve })
    const answer = storages.answer.bind(storages)
    // Every event but the first few waits.
    let events = 0
    storages.answer = async (request, storage) => {
      if (request.headers.has('Idempotency-Key') && request.headers.get('Link')?.includes('#Event') && ++events > 3) await held
      return answer(request, storage)
    }
    world.impatient = true
    world.web.set(LINK, file(...MANY))
    const id = await page.add(LINK)
    await vi.waitFor(async () => expect((await page.home()).calendars[0]?.written?.done).toBe(3))
    const [shown] = (await page.home()).calendars
    expect(shown).toMatchObject({ id, state: 'following', busy: true, written: { done: 3, of: 10 }, coming: [] })
    expect(shown).not.toHaveProperty('updated')
    expect(await page.details(id)).toMatchObject({ busy: true, folder: { name: 'Club' }, events: 0, updates: [] })
    // Should Cloudflare end it, the app comes back for it soon.
    expect(world.inside.get(`${settings.hypersona}/cid/o/noor`)!.wakes).toBe(world.now.getTime() + 2 * 60_000)
    go()
    await vi.waitFor(async () => expect(await page.details(id)).toMatchObject({ events: 10, updates: [{ added: 10 }] }))
    expect((await page.home()).calendars[0]).not.toHaveProperty('busy')
    expect(names()).toHaveLength(10)
  })

  it('goes on with a new calendar whose first update was ended', async () => {
    const id = await page.add(LINK)
    // As it is when Cloudflare ends the app before the first event was written.
    for (const event of world.hypersona.storages.all(family)) world.hypersona.storages.delete(event['@id'])
    const [calendar] = world.hypersona.storages.calendars(family)
    world.hypersona.storages.change(calendar!['@id'], { updates: undefined, upcoming: undefined, syncToken: undefined })
    expect((await page.home()).calendars).toMatchObject([{ id, busy: true }])
    await world.pass(HOUR + 10 * 60_000)
    expect(names()).toEqual(['camp', 'dinner', 'match'])
    expect((await page.home()).calendars[0]).not.toHaveProperty('busy')
  })

  it('looks after a new calendar soon, also when a round of updates ends meanwhile', async () => {
    await page.add(LINK)
    world.now = new Date(world.now.getTime() + 2 * HOUR)
    const answers = new Map<string, () => void>()
    const slowly = (link: string) => (() => new Promise(resolve => answers.set(link, () => resolve(new Response(file(...NEXT)))))) as never
    const other = 'https://other.example.org/a.ics'
    world.web.set(LINK, slowly(LINK))
    world.web.set(other, slowly(other))
    world.impatient = true
    const inside = world.inside.get(`${settings.hypersona}/cid/o/noor`)!
    const round = inside.calendars.work()
    await vi.waitFor(() => expect(answers.has(LINK)).toBe(true))
    const id = await page.add(other)
    await vi.waitFor(() => expect(answers.has(other)).toBe(true))
    answers.get(LINK)!()
    await round
    expect(inside.wakes).toBe(world.now.getTime() + 2 * 60_000)
    answers.get(other)!()
    await vi.waitFor(async () => expect(await page.details(id)).toMatchObject({ events: 3 }))
  })

  it('notes when to look after a calendar before it is written', async () => {
    const inside = world.inside.get(`${settings.hypersona}/cid/o/noor`)!
    const noted: number[] = []
    world.hypersona.storages.before = ({ method }) => {
      if (method === 'POST') noted.push(inside.wakes!)
      return undefined
    }
    await page.add(LINK)
    // The last writes are its events, and the one before them is the calendar.
    expect(noted.at(-4)).toBeLessThanOrEqual(world.now.getTime() + 1.1 * HOUR)
  })

  it('finds the folder of the synced calendars once, and another when the person deleted it', async () => {
    const { storages } = world.hypersona
    await page.add(LINK)
    storages.delete([...storages.items].find(([, { title }]) => title === 'Synced calendars')![0])
    await page.add(LINK, { name: 'Again' })
    expect((await page.home()).calendars).toMatchObject([{ name: 'Again' }])
  })

  it('does not look at every folder to show the calendars', async () => {
    const { storages } = world.hypersona
    await page.add(LINK)
    storages.folder(family, 'Holidays')
    const asked: string[] = []
    storages.before = (request) => {
      asked.push(`${request.method} ${new URL(request.url).pathname}`)
      return undefined
    }
    await page.home()
    expect(asked.filter(one => one.startsWith('HEAD') || one.endsWith('.meta'))).toEqual([])
    // Also when the app was asleep, it asks once where everything is.
    world.inside.clear()
    asked.length = 0
    const again = new Page(world, await world.connected(NOOR))
    expect((await again.home()).calendars[0]!.coming).toHaveLength(2)
    expect(asked.filter(one => one.endsWith('/storage'))).toHaveLength(1)
  })

  it('writes to a folder that is there, and leaves what others put in it alone', async () => {
    const { storages } = world.hypersona
    const folder = storages.folder(family, 'School')
    expect(await (await page.ask('GET', `/personas/${(await page.home()).personas[0]!.id}/folders`)).json()).toEqual([{ id: folder, name: 'School' }])
    await page.add(LINK, { folder: { id: folder } })
    expect(storages.folders(family)).toHaveLength(1)
    // An event of the person's own, that says the same.
    const [own] = storages.all(family)
    storages.change(own!['@id'], { calendar: undefined })
    writes()
    world.web.set(LINK, file(NEXT[1]!))
    await world.pass(2 * HOUR)
    expect(storages.all(family)).toHaveLength(2)
  })

  it('shows the calendars by name', async () => {
    for (const name of ['work', 'Club', 'school']) await page.add(LINK, { name })
    expect((await page.home()).calendars.map(({ name }) => name)).toEqual(['Club', 'school', 'work'])
  })

  it('knows the Belgian public holidays without asking a website', async () => {
    await page.add(HOLIDAYS_LINK, { name: 'Holidays' })
    expect(world.opened).toEqual([])
    expect(names()).toContain('Easter Monday')
    expect((await page.home()).calendars[0]).toMatchObject({ source: 'web', site: 'feeds.test' })
  })

  it('refuses what is not a calendar of the person', async () => {
    const [persona] = (await page.home()).personas
    const more = { link: LINK, name: 'Club', persona: persona!.id, folder: { name: 'Club' }, colour: 'blue', timeZone: 'Europe/Brussels' }
    const status = async (change: object) => (await page.ask('POST', '/calendars', { ...more, ...change })).status
    for (const wrong of [{ link: '' }, { name: ' ' }, { name: 'x'.repeat(300) }, { persona: 7 }, { folder: {} }, { folder: null }, { colour: 'red' }, { timeZone: 'Mars/Base' }, { timeZone: undefined }]) {
      expect(await status(wrong), JSON.stringify(wrong)).toBe(400)
    }
    expect(await status({ persona: 'someone' })).toBe(404)
    expect(await status({ folder: { id: 'https://hypersona.test/p/home/r/x/' } })).toBe(404)
    expect(await status({ link: 'ftp://club.example.org' })).toBe(409)
    const id = await page.add(LINK)
    const sam = new Page(world, await world.connected(SAM))
    for (const [method, path, body] of [['GET', ''], ['DELETE', '?events=delete'], ['POST', '/update'], ['PATCH', '', { following: false }], ['PUT', '/link', { link: LINK }]] as const) {
      expect((await sam.ask(method, `/calendars/${id}${path}`, body)).status, method).toBe(404)
    }
    expect((await page.ask('PATCH', `/calendars/${id}`, { following: 'no' })).status).toBe(400)
    expect((await page.ask('PUT', `/calendars/${id}/link`, {})).status).toBe(400)
    expect((await page.ask('DELETE', `/calendars/${id}`)).status).toBe(400)
    expect((await page.ask('POST', '/look', { link: LINK })).status).toBe(400)
  })

  it('stops at twenty calendars, and at sixty links an hour', async () => {
    for (let count = 0; count < 20; count++) await page.add(HOLIDAYS_LINK)
    const [persona] = (await page.home()).personas
    const more = await page.ask('POST', '/calendars', { link: LINK, name: 'Club', persona: persona!.id, folder: { name: 'Club' }, colour: 'blue', timeZone: 'Europe/Brussels' })
    expect([more.status, await more.json()]).toEqual([409, { error: 'too_many' }])
    const look = async () => (await page.ask('POST', '/look', { link: LINK, timeZone: 'Europe/Brussels' })).json()
    for (let count = 0; count < 40; count++) await look()
    expect(await look()).toEqual({ problem: 'busy' })
    await world.pass(HOUR)
    expect(await look()).toHaveProperty('found')
  }, 30_000)
})

describe('while the person is away', () => {
  it('brings the events up to date every hour, and writes only what changed', async () => {
    const id = await page.add(LINK)
    writes()
    await world.pass(1.2 * HOUR)
    expect(writes()).toEqual([])
    expect((await page.home()).calendars[0]!.updated! > '2027-01-10T12:54').toBe(true)
    world.web.set(LINK, file('match 2027-01-12T20:00', NEXT[2]!, 'party 2027-01-30T20:00'))
    await world.pass(1.2 * HOUR)
    expect(writes().map(write => write.split(' ')[0]).sort()).toEqual(['DELETE', 'POST', 'PUT', 'PUT'])
    expect(names()).toEqual(['camp', 'match', 'party'])
    expect(await latest(id)).toMatchObject({ added: 1, changed: 1, removed: 1 })
    expect((await page.home()).calendars[0]!.next).toEqual({ title: 'match', start: '2027-01-12T20:00:00+01:00' })
  })

  it('asks a website only for what changed', async () => {
    const asked: (string | null)[] = []
    world.web.set(LINK, (options) => {
      const known = new Headers(options.headers).get('If-None-Match')
      asked.push(known)
      return known === '"v1"' ? new Response(null, { status: 304 }) : new Response(file(...NEXT), { headers: { ETag: '"v1"' } })
    })
    await page.add(LINK)
    writes()
    await world.pass(1.2 * HOUR)
    expect(asked).toEqual([null, '"v1"'])
    expect(writes()).toEqual([])
    // What this website called its version says nothing to another.
    const other: (string | null)[] = []
    world.web.set('https://club.example.org/other.ics', (options) => {
      other.push(new Headers(options.headers).get('If-None-Match'))
      return new Response(file(NEXT[0]!), { headers: { ETag: '"v1"' } })
    })
    const { storages } = world.hypersona
    storages.change(storages.calendars(family)[0]!['@id'], { link: 'https://club.example.org/other.ics' })
    await world.pass(HOUR)
    expect(other).toEqual([null])
    expect(names()).toEqual(['match'])
  })

  it('tells in the synced calendar how it is going, and only when there is something to tell', async () => {
    const { storages } = world.hypersona
    const synced = () => storages.calendars(family)[0]!
    const id = await page.add(LINK)
    const [match, dinner] = ['match', 'dinner'].map(name => storages.all(family).find(({ summary }) => summary === name)!['@id'])
    expect(synced()).toMatchObject({ timeZone: 'Europe/Brussels', updates: [{ at: '2027-01-10T12:00:00.000Z', added: 3, changed: 0, removed: 0, total: 3 }] })
    // The third is the first one after the coming weeks.
    expect(synced().upcoming).toHaveLength(3)
    expect(synced().upcoming).toEqual(expect.arrayContaining([match, dinner]))
    for (let count = 1; count < 13; count++) {
      world.web.set(LINK, file(...NEXT, `party${count} 2027-01-30T20:00`))
      await world.pass(1.2 * HOUR)
    }
    const { updates } = await page.details(id)
    expect(updates).toHaveLength(10)
    expect(updates[0]).toMatchObject({ added: 1, removed: 1 })
    expect(synced().updates).toHaveLength(10)
    writes()
    await world.pass(6 * DAY)
    expect(writes()).toEqual([])
    // Once a week it works out again which events come next.
    await world.pass(2 * DAY)
    expect(writes()).toEqual([`PUT ${synced()['@id']}`])
    expect(synced().upcoming).not.toContain(match)
    expect((await page.details(id)).updates).toEqual(updates)
  })

  it('works with whatever another app put in the place of its own notes', async () => {
    const { storages } = world.hypersona
    const id = await page.add(LINK)
    storages.change(storages.calendars(family)[0]!['@id'], { timeZone: 'Mars/Base' })
    world.web.set(LINK, file(...NEXT, 'party 2027-06-30T20:00'))
    await world.pass(1.2 * HOUR)
    for (const syncToken of ['', 'words', '{}', '[1,2,3]', '["a","b","c"]']) {
      storages.change(storages.calendars(family)[0]!['@id'], { syncToken: syncToken || undefined, color: 'gold', upcoming: ['https://elsewhere.example/event', storages.calendars(family)[0]!['@id']], updates: undefined })
      writes()
      await world.pass(1.2 * HOUR)
      expect(writes()).toHaveLength(1)
      expect((await page.home()).calendars[0]).toMatchObject({ id, colour: 'blue', state: 'following' })
      expect((await page.home()).calendars[0]!.coming).toHaveLength(2)
    }
    expect(names()).toHaveLength(4)
    expect(world.hypersona.elsewhere).toEqual([])
    expect(world.lines).toEqual([])
  })

  it('keeps what an app or a person added to an event, and does not touch one that was taken out of the calendar', async () => {
    await page.add(LINK)
    const { storages } = world.hypersona
    const [match, dinner] = ['match', 'dinner'].map(name => storages.all(family).find(({ summary }) => summary === name)!['@id'])
    storages.change(match!, { attendee: ['mailto:sam@example.org'], 'https://app.example/mood': 'happy' })
    storages.change(dinner!, { calendar: undefined, summary: 'Our own dinner' })
    world.web.set(LINK, file('match 2027-01-12T20:00', NEXT[2]!))
    await world.pass(1.2 * HOUR)
    expect(storages.all(family).find(event => event['@id'] === match)).toMatchObject({ 'start': '2027-01-12T20:00:00+01:00', 'attendee': ['mailto:sam@example.org'], 'https://app.example/mood': [{ '@value': 'happy' }] })
    expect(names()).toEqual(['Our own dinner', 'camp', 'match'])
  })

  it('writes an event again that was changed or deleted in Hypersona, once the calendar changes', async () => {
    await page.add(LINK)
    const { storages } = world.hypersona
    storages.delete(storages.all(family).find(({ summary }) => summary === 'match')!['@id'])
    storages.change(storages.all(family).find(({ summary }) => summary === 'dinner')!['@id'], { summary: 'Our dinner' })
    await world.pass(1.2 * HOUR)
    expect(names()).toEqual(['Our dinner', 'camp'])
    world.web.set(LINK, file(...NEXT, 'party 2027-01-30T20:00'))
    await world.pass(1.2 * HOUR)
    expect(names()).toEqual(['camp', 'dinner', 'match', 'party'])
  })

  it('tries a website that fails less and less often, and asks for a new link after a day or two weeks', async () => {
    const id = await page.add(LINK)
    world.web.set(LINK, 404)
    world.opened.length = 0
    await world.pass(5 * HOUR)
    expect((await page.home()).calendars[0]).toMatchObject({ state: 'following', updated: expect.stringMatching(/^2027-01-10T1[23]:/u) as string })
    expect((await page.details(id)).updates).toMatchObject([{ problem: 'gone' }, { added: 3 }])
    await world.pass(2 * DAY)
    expect(world.opened.length).toBeLessThan(9)
    expect((await page.home()).calendars[0]).toMatchObject({ state: 'needs_link' })
    expect(names()).toHaveLength(3)
    // It comes back by itself.
    world.web.set(LINK, file(...NEXT))
    await world.pass(DAY)
    expect((await page.home()).calendars[0]).toMatchObject({ state: 'following' })
    expect((await page.details(id)).updates).toMatchObject([{ added: 0, changed: 0, removed: 0 }, { problem: 'gone' }, { added: 3 }])

    world.web.set(LINK, 503)
    await world.pass(13 * DAY)
    expect((await page.home()).calendars[0]).toMatchObject({ state: 'following' })
    await world.pass(3 * DAY)
    expect((await page.home()).calendars[0]).toMatchObject({ state: 'needs_link' })
    world.opened.length = 0
    await world.pass(30 * DAY)
    expect(world.opened).toEqual([])
    expect(world.lines).toEqual([])
  })

  it('does not believe a calendar that misses most of its events, until that lasted a week', async () => {
    world.web.set(LINK, file(...MANY))
    await page.add(LINK)
    world.web.set(LINK, file(...MANY.slice(8)))
    await world.pass(6 * DAY)
    expect(names()).toHaveLength(10)
    await world.pass(2 * DAY)
    expect(names()).toEqual(['e8', 'e9'])
  })

  it('goes on where an update was broken off, and adds nothing twice', async () => {
    const { storages } = world.hypersona
    let left = 3
    storages.before = (request) => {
      if (request.method !== 'POST' || request.url.endsWith('/search') || !request.headers.has('Idempotency-Key')) return undefined
      return left-- > 0 ? undefined : new Response(null, { status: 500 })
    }
    world.web.set(LINK, file(...MANY))
    const id = await page.add(LINK)
    expect(names()).toHaveLength(3)
    expect(world.lines).toMatchObject([['update.failed', { status: 500 }]])
    storages.before = undefined
    await world.pass(1.2 * HOUR)
    expect(names()).toHaveLength(10)
    expect(await page.details(id)).toMatchObject({ events: 10 })
  })

  it('adds events that share a UID once, also when there are more or fewer of them later', async () => {
    const same = (...days: number[]) => file(...days.map(day => `1 2027-02-${10 + day}T19:00 LOCATION:Field-${day}`))
    const starts = () => world.hypersona.storages.all(family).map(({ start }) => new Date(start).getUTCDate() - 10).sort((a, b) => a - b)
    world.web.set(LINK, same(1))
    await page.add(LINK)
    for (const days of [[1, 2], [3, 2, 1], [1, 2, 3, 4, 5], [5, 2], [2], [4, 2]]) {
      world.web.set(LINK, same(...days))
      await world.pass(1.2 * HOUR)
      expect(starts()).toEqual(days.toSorted((a, b) => a - b))
      writes()
      // Another link to the same calendar is read as if nothing was known.
      await page.ask('PUT', `/calendars/${(await page.home()).calendars[0]!.id}/link`, { link: LINK })
      expect(writes().filter(write => write.startsWith('POST'))).toEqual([])
      expect(starts()).toHaveLength(days.length)
    }
  })

  it('updates a calendar that other apps put many before', async () => {
    const { storages } = world.hypersona
    const id = await page.add(LINK)
    const mine = storages.calendars(family)[0]!['@id']
    const item = storages.items.get(mine)!
    storages.items.delete(mine)
    const others = Array.from({ length: 25 }, (_, index) => new URL(`other${index}`, mine).href)
    for (const other of others) {
      storages.items.set(other, { ...item })
      storages.change(other, { paused: true })
    }
    storages.items.set(mine, item)
    world.web.set(LINK, file(...NEXT, 'party 2027-01-20T20:00'))
    await world.pass(1.2 * HOUR)
    expect(names()).toContain('party')

    // Also when all of them are followed: then each gets its turn.
    for (const other of others) storages.change(other, { paused: false, link: 'https://none.example.org/a.ics' })
    world.web.set(LINK, file(...NEXT, 'fair 2027-01-21T20:00'))
    await world.pass(2 * DAY)
    expect(names()).toContain('fair')

    storages.before = ({ method }) => method === 'DELETE' ? new Response(null, { status: 500 }) : undefined
    await page.ask('DELETE', `/calendars/${id}?events=delete`)
    storages.before = undefined
    await world.pass(HOUR)
    expect(names()).toEqual([])
  })

  it('does not believe a moment in the future', async () => {
    const { storages } = world.hypersona
    const id = await page.add(LINK)
    const [mine] = storages.calendars(family)
    const at = '2099-01-01T00:00:00Z'
    for (const [index, updates] of [[{ at, problem: 'Gone' }], [{ at, added: 1, total: 9 }]].entries()) {
      storages.change(mine!['@id'], { updates: updates as never })
      world.web.set(LINK, file(...NEXT, `party${index} 2027-03-20T20:00`))
      await world.pass(1.2 * HOUR)
      expect(names()).toContain(`party${index}`)
      expect((await page.details(id)).updates.map(update => update.at.slice(0, 4))).toEqual(['2027'])
    }
    // A failure after it is seen.
    storages.change(mine!['@id'], { updates: [{ at, added: 1, total: 9 }] })
    world.web.set(LINK, 410)
    await world.pass(2 * DAY)
    expect((await page.home()).calendars[0]).toMatchObject({ state: 'needs_link' })
  })

  it('reads a calendar again when the note about it lies in the future', async () => {
    const { storages } = world.hypersona
    await page.add(LINK)
    const [mine] = storages.calendars(family)
    const note = JSON.parse(mine!.syncToken!) as unknown[]
    storages.change(mine!['@id'], { syncToken: JSON.stringify([note[0], note[1], Date.parse('2099-01-01'), null, 'club.example.org', '*']) })
    world.web.set(LINK, ({ headers }) => new Headers(headers).has('If-None-Match') ? new Response(null, { status: 304 }) : new Response(file(...NEXT, 'party 2027-01-20T20:00')))
    await world.pass(1.2 * HOUR)
    expect(names()).toContain('party')
  })

  it('waits when Hypersona has no time', async () => {
    let busy = 4
    world.hypersona.storages.before = ({ method, headers }) => method === 'POST' && headers.has('Idempotency-Key') && busy-- > 0 ? new Response(null, { status: 429, headers: { 'Retry-After': '1' } }) : undefined
    await page.add(LINK)
    expect(names()).toHaveLength(3)
    expect(world.lines).toEqual([])
  })
})

describe('the limits', () => {
  it('count a calendar that is resumed, which is then updated within the hour', async () => {
    const id = await page.add(LINK)
    world.opened.length = 0
    for (let count = 0; count < 100; count++) expect((await page.ask('PATCH', `/calendars/${id}`, { following: true })).status).toBe(204)
    expect(world.opened.length).toBeLessThan(60)
    world.opened.length = 0
    await world.pass(1.2 * HOUR)
    expect(world.opened).toHaveLength(1)
  })

  it('count calendars that are added at the same moment', async () => {
    const { storages } = world.hypersona
    const answer = storages.answer.bind(storages)
    const [persona] = (await page.home()).personas
    storages.answer = async (...given) => {
      await new Promise(resolve => setTimeout(resolve, 2))
      return answer(...given)
    }
    const more = { link: HOLIDAYS_LINK, name: 'Club', persona: persona!.id, folder: { name: 'Club' }, colour: 'blue', timeZone: 'Europe/Brussels' }
    const said = await Promise.all(Array.from({ length: 30 }, () => page.ask('POST', '/calendars', more)))
    expect(said.filter(({ status }) => status === 200)).toHaveLength(20)
    expect(storages.calendars(family)).toHaveLength(20)
  }, 60_000)

  it('hold when a persona is connected again and again', async () => {
    await page.add(LINK)
    world.opened.length = 0
    for (let count = 0; count < 5; count++) {
      await world.connected(NOOR)
      await page.home()
      await world.pass(1_000)
    }
    expect(world.opened).toEqual([])
  })
})

describe('what the person changes', () => {
  it.each(['keep', 'delete'] as const)('stops at once while an update is under way, and can %s the events', async (events) => {
    const { storages } = world.hypersona
    const answer = storages.answer.bind(storages)
    storages.answer = async (...given) => {
      await new Promise(resolve => setTimeout(resolve, 5))
      return answer(...given)
    }
    const id = await page.add(LINK)
    world.web.set(LINK, file(...NEXT, ...Array.from({ length: 100 }, (_, index) => `e${index} 2027-03-01T10:00`)))
    world.now = new Date(world.now.getTime() + 2 * HOUR)
    const update = page.ask('POST', `/calendars/${id}/update`)
    await vi.waitFor(() => expect(names().length).toBeGreaterThan(5))
    expect((await page.ask('DELETE', `/calendars/${id}?events=${events}`)).status).toBe(204)
    const then = names().length
    await update
    expect(storages.calendars(family)).toEqual([])
    // Six events are written at a time, and those were on their way.
    expect(then).toBeLessThan(100)
    expect(names().length).toBeLessThanOrEqual(then + 6)
    if (events === 'delete') expect(names()).toEqual([])
  })

  it('replaces the link while an update is under way', async () => {
    const { storages } = world.hypersona
    const answer = storages.answer.bind(storages)
    storages.answer = async (...given) => {
      await new Promise(resolve => setTimeout(resolve, 5))
      return answer(...given)
    }
    const id = await page.add(LINK)
    world.web.set(LINK, file(...Array.from({ length: 100 }, (_, index) => `e${index} 2027-03-01T10:00`)))
    world.web.set('https://new.example.org/a.ics', file('other 2027-02-01T10:00'))
    world.now = new Date(world.now.getTime() + 2 * HOUR)
    const update = page.ask('POST', `/calendars/${id}/update`)
    await vi.waitFor(() => expect(names().length).toBeGreaterThan(5))
    await page.ask('PUT', `/calendars/${id}/link`, { link: 'https://new.example.org/a.ics' })
    await update
    expect(storages.writes.filter(write => write.startsWith('POST')).length).toBeLessThan(80)
    expect(names()).toEqual(['other'])
  })

  it('deletes also the events whose answer was lost', async () => {
    const { storages } = world.hypersona
    const answer = storages.answer.bind(storages)
    storages.answer = async (request, storage) => {
      const said = await answer(request, storage)
      if (request.headers.has('Idempotency-Key') && !request.url.endsWith('/r/top')) throw new TypeError('No connection')
      return said
    }
    const id = await page.add(LINK)
    storages.answer = answer
    expect(names()).not.toEqual([])
    await page.ask('DELETE', `/calendars/${id}?events=delete`)
    expect(names()).toEqual([])
  })

  it('pauses and resumes', async () => {
    const id = await page.add(LINK)
    expect((await page.ask('PATCH', `/calendars/${id}`, { following: false })).status).toBe(204)
    expect(world.hypersona.storages.calendars(family)[0]).toMatchObject({ paused: true })
    world.web.set(LINK, file(NEXT[0]!))
    world.opened.length = 0
    await world.pass(3 * DAY)
    expect(world.opened).toEqual([])
    expect((await page.home()).calendars[0]).toMatchObject({ state: 'paused', coming: [] })
    expect(names()).toHaveLength(3)
    await page.ask('PATCH', `/calendars/${id}`, { following: true })
    expect((await page.home()).calendars[0]).toMatchObject({ state: 'following' })
    expect(names()).not.toContain('dinner')
  })

  it('follows another app that pauses, renames or deletes the synced calendar', async () => {
    const { storages } = world.hypersona
    const id = await page.add(LINK)
    storages.change(storages.calendars(family)[0]!['@id'], { name: 'Running', paused: true })
    await world.pass(1.2 * HOUR)
    expect((await page.home()).calendars).toMatchObject([{ id, name: 'Running', state: 'paused' }])
    storages.delete(storages.calendars(family)[0]!['@id'])
    await world.pass(2 * DAY)
    expect((await page.home()).calendars).toEqual([])
    expect(names()).toHaveLength(3)
  })

  it('updates now, but not twice in a minute', async () => {
    const id = await page.add(LINK)
    world.opened.length = 0
    expect((await page.ask('POST', `/calendars/${id}/update`)).status).toBe(204)
    expect(world.opened).toHaveLength(0)
    await world.pass(2 * 60_000)
    await page.ask('POST', `/calendars/${id}/update`)
    expect(world.opened).toHaveLength(1)
  })

  it('replaces the link when there is a calendar behind the new one, and believes it at once', async () => {
    world.web.set(LINK, file(...MANY))
    const id = await page.add(LINK)
    world.web.set(LINK, 410)
    await world.pass(2 * DAY)
    const replace = async (link: string) => (await page.ask('PUT', `/calendars/${id}/link`, { link })).json()
    expect(await replace('https://new.example.org/none.ics')).toEqual({ problem: 'unreachable' })
    expect(world.hypersona.storages.calendars(family)[0]!.link).toBe(LINK)
    world.web.set('https://new.example.org/a.ics', file('other 2027-02-01T10:00'))
    expect(await replace('webcal://new.example.org/a.ics')).toEqual({})
    expect(world.hypersona.storages.calendars(family)[0]!.link).toBe('https://new.example.org/a.ics')
    expect((await page.home()).calendars[0]).toMatchObject({ state: 'following', site: 'new.example.org' })
    expect(names()).toEqual(['other'])
  })

  it('asks Hypersona to take the version of the kind that a change is written in', async () => {
    const id = await page.add(LINK)
    const asked: (string | null)[][] = []
    world.hypersona.storages.before = ({ method, headers }) => {
      if (method === 'PUT') asked.push([headers.get('Prefer'), headers.get('Link')])
      return undefined
    }
    await page.ask('PATCH', `/calendars/${id}`, { colour: 'green' })
    world.web.set(LINK, file('match 2027-01-12T20:00', ...NEXT.slice(1)))
    await world.pass(1.2 * HOUR)
    const conformsTo = ({ iri }: { iri: string }) => ['set-linkset', `<${iri}>; rel="http://purl.org/dc/terms/conformsTo"`]
    // The colour, the event, and what the calendar notes about its update.
    expect(asked).toEqual([SYNCED_CALENDAR, EVENT, SYNCED_CALENDAR].map(conformsTo))
  })

  it('changes the name and the colour, and leaves everything else', async () => {
    const id = await page.add(LINK)
    const [before] = world.hypersona.storages.calendars(family)
    writes()
    expect((await page.ask('PATCH', `/calendars/${id}`, { name: ' Our club ', colour: 'green' })).status).toBe(204)
    expect(world.hypersona.storages.calendars(family)).toEqual([{ ...before, name: 'Our club', color: 'green' }])
    expect(writes()).toHaveLength(1)
    expect((await page.home()).calendars[0]).toMatchObject({ name: 'Our club', colour: 'green' })
    for (const wrong of [{}, { name: ' ' }, { colour: 'red' }, { folder: {} }, { folder: { id: 7 } }, { name: 'x'.repeat(300) }, { name: 'Good', colour: 'red' }]) {
      expect((await page.ask('PATCH', `/calendars/${id}`, wrong)).status).toBe(400)
    }
  })

  /** The names of the events in a folder. */
  const inside = (folder: string) => [...world.hypersona.storages.items].filter(([, item]) => item.container === folder && item.kind !== undefined).map(([, { text }]) => (JSON.parse(text) as { summary: string }).summary).sort()

  it.each([true, false])('moves the events to another folder, with all that is in them (paused: %s)', async (paused) => {
    const id = await page.add(LINK)
    const { storages } = world.hypersona
    const old = storages.folders(family)[0]!.id
    const holidays = storages.folder(family, 'Holidays')
    const events = storages.all(family)
    storages.change(events.find(({ summary }) => summary === 'match')!['@id'], { attendee: ['mailto:sam@example.org'], 'https://app.example/mood': 'happy' })
    storages.change(events.find(({ summary }) => summary === 'camp')!['@id'], { calendar: undefined })
    if (paused) await page.ask('PATCH', `/calendars/${id}`, { following: false })
    const { syncToken } = storages.calendars(family)[0]!
    expect((await page.ask('PATCH', `/calendars/${id}`, { folder: { id: holidays } })).status).toBe(204)
    // What is no longer the calendar's own stays where it is.
    expect(inside(old)).toEqual(['camp'])
    expect(inside(holidays)).toEqual(['dinner', 'match'])
    expect(storages.all(family).find(({ summary }) => summary === 'match')).toMatchObject({ 'attendee': ['mailto:sam@example.org'], 'https://app.example/mood': [{ '@value': 'happy' }] })
    expect(storages.calendars(family)[0]).toMatchObject({ folder: holidays, syncToken })
    expect(await page.details(id)).toMatchObject({ folder: { id: holidays, name: 'Holidays' }, events: 3, state: paused ? 'paused' : 'following' })
    if (!paused) expect((await page.home()).calendars[0]!.coming.map(({ title }) => title)).toEqual(['match', 'dinner'])
    // The next updates find everything where it is now.
    writes()
    await world.pass(DAY)
    expect(writes()).toEqual([])
  })

  it('moves the events to a new folder, and says when the folder is not there', async () => {
    const id = await page.add(LINK)
    const { storages } = world.hypersona
    const [old] = storages.folders(family)
    const gone = storages.folder(family, 'Gone')
    await page.ask('GET', `/personas/${(await page.home()).personas[0]!.id}/folders`)
    storages.delete(gone)
    for (const folder of [gone, 'https://elsewhere.example/r/x', `${settings.hypersona}/p/home/r/x`]) {
      const answer = await page.ask('PATCH', `/calendars/${id}`, { name: 'Other', folder: { id: folder } })
      expect([answer.status, await answer.json()]).toEqual([409, { error: 'no_folder' }])
    }
    expect(storages.calendars(family)[0]).toMatchObject({ name: 'Club', folder: old!.id })
    await page.ask('PATCH', `/calendars/${id}`, { folder: { name: 'Sport' } })
    const sport = storages.folders(family).find(({ title }) => title === 'Sport')!.id
    expect(inside(sport)).toEqual(['camp', 'dinner', 'match'])
    expect(inside(old!.id)).toEqual([])
    expect(world.lines).toEqual([])
  })

  it.each(['POST', 'DELETE'] as const)('goes on moving when that was broken off at a %s, and has nothing twice', async (method) => {
    // Two events have the same UID.
    const calendar = file(...MANY, 'e0 2027-03-01T10:00')
    world.web.set(LINK, calendar)
    const id = await page.add(LINK)
    const { storages } = world.hypersona
    const [old] = storages.folders(family)
    const [holidays, school] = ['Holidays', 'School'].map(title => storages.folder(family, title))
    let left = 4
    storages.before = request => request.method === method && left-- <= 0 ? new Response(null, { status: 500 }) : undefined
    expect((await page.ask('PATCH', `/calendars/${id}`, { folder: { id: holidays } })).status).toBe(204)
    expect(inside(old!.id).length).toBeGreaterThan(0)
    expect(await page.details(id)).toMatchObject({ busy: true, folder: { name: 'Holidays' } })
    // The person changes their mind meanwhile.
    left = 2
    await page.ask('PATCH', `/calendars/${id}`, { folder: { id: school } })
    storages.before = undefined
    await world.pass(HOUR * 1.2)
    expect(inside(school!)).toEqual([...MANY, 'e0'].map(event => event.split(' ')[0]).sort())
    expect([inside(old!.id), inside(holidays!)]).toEqual([[], []])
    expect(await page.details(id)).toMatchObject({ events: 11, folder: { name: 'School' } })
    expect(await page.details(id)).not.toHaveProperty('busy')
  })

  it('moves an event as it is when someone changes, deletes or takes it out in the meantime', async () => {
    const id = await page.add(LINK)
    const { storages } = world.hypersona
    const holidays = storages.folder(family, 'Holidays')
    const [match, dinner, camp] = ['match', 'dinner', 'camp'].map(name => storages.all(family).find(({ summary }) => summary === name)!['@id'])
    const waiting = new Map([[match, () => storages.change(match!, { location: 'Ghent' })], [dinner, () => storages.delete(dinner!)], [camp, () => storages.change(camp!, { calendar: undefined })]])
    storages.before = ({ method, url }) => {
      if (method !== 'DELETE') return undefined
      waiting.get(url)?.()
      waiting.delete(url)
      return undefined
    }
    world.web.set(LINK, 500)
    await page.ask('PATCH', `/calendars/${id}`, { folder: { id: holidays } })
    expect(inside(holidays)).toEqual(['match'])
    expect(storages.all(family).find(({ summary }) => summary === 'match')).toMatchObject({ location: 'Ghent' })
    expect(storages.all(family).find(({ summary }) => summary === 'camp')!['@id']).toBe(camp)
    expect(names()).toEqual(['camp', 'match'])
  })

  it('moves the events of an update that is under way, and deletes them from every folder', async () => {
    const { storages } = world.hypersona
    world.web.set(LINK, file(...Array.from({ length: 60 }, (_, index) => `e${index} 2027-03-01T10:00`)))
    const answer = storages.answer.bind(storages)
    storages.answer = async (...given) => {
      await new Promise(resolve => setTimeout(resolve, 5))
      return answer(...given)
    }
    const adding = page.add(LINK)
    await vi.waitFor(() => expect(names().length).toBeGreaterThan(5))
    const { calendars: [calendar] } = await page.home()
    const [old] = storages.folders(family)
    const holidays = storages.folder(family, 'Holidays')
    await page.ask('PATCH', `/calendars/${calendar!.id}`, { folder: { id: holidays } })
    await adding
    expect(inside(old!.id)).toEqual([])
    expect(new Set(inside(holidays)).size).toBe(60)
    expect(inside(holidays)).toHaveLength(60)
    // Going back, and removing everything halfway.
    const moving = page.ask('PATCH', `/calendars/${calendar!.id}`, { folder: { id: old!.id } })
    await vi.waitFor(() => expect(inside(old!.id).length).toBeGreaterThan(5))
    expect((await page.ask('DELETE', `/calendars/${calendar!.id}?events=delete`)).status).toBe(204)
    await moving
    expect(names()).toEqual([])
    expect(storages.calendars(family)).toEqual([])
  })

  it('waits when the new folder is deleted, and brings the events along on resuming', async () => {
    const id = await page.add(LINK)
    const { storages } = world.hypersona
    const [old] = storages.folders(family)
    const holidays = storages.folder(family, 'Holidays')
    storages.before = ({ method, url }) => {
      if (method === 'POST' && url === holidays) storages.delete(holidays)
      return undefined
    }
    await page.ask('PATCH', `/calendars/${id}`, { folder: { id: holidays } })
    expect((await page.home()).calendars[0]).toMatchObject({ state: 'paused' })
    expect(inside(old!.id)).toEqual(['camp', 'dinner', 'match'])
    writes()
    await world.pass(5 * HOUR)
    expect(writes()).toEqual([])
    await page.ask('PATCH', `/calendars/${id}`, { following: true })
    expect(inside(old!.id)).toEqual([])
    expect(names()).toEqual(['camp', 'dinner', 'match'])
    expect(world.lines).toEqual([])
  })

  it.each(['move', 'update', 'remove'] as const)('goes on when another app deletes an event while the folder is read (%s)', async (what) => {
    const id = await page.add(LINK)
    const { storages } = world.hypersona
    const [old] = storages.folders(family)
    const dinner = storages.all(family).find(({ summary }) => summary === 'dinner')!['@id']
    // It is in the list of the folder, and gone when it is read.
    storages.before = ({ method, url }) => {
      if (method === 'GET' && url === dinner) storages.delete(dinner)
      return undefined
    }
    if (what === 'move') {
      const holidays = storages.folder(family, 'Holidays')
      await page.ask('PATCH', `/calendars/${id}`, { folder: { id: holidays } })
      expect(inside(old!.id)).toEqual([])
      expect(inside(holidays)).toEqual(['camp', 'match'])
    }
    else if (what === 'update') {
      world.web.set(LINK, file(...NEXT, 'party 2027-01-30T20:00'))
      await world.pass(1.2 * HOUR)
      expect((await page.home()).calendars[0]).toMatchObject({ state: 'following' })
      expect(names()).toEqual(['camp', 'dinner', 'match', 'party'])
    }
    else {
      await page.ask('DELETE', `/calendars/${id}?events=delete`)
      expect(names()).toEqual([])
      expect(storages.calendars(family)).toEqual([])
    }
    expect(world.lines).toEqual([])
  })

  it('has the events come from the link again when the old folder is gone', async () => {
    const id = await page.add(LINK)
    const { storages } = world.hypersona
    storages.delete(storages.folders(family)[0]!.id)
    const holidays = storages.folder(family, 'Holidays')
    await page.ask('PATCH', `/calendars/${id}`, { folder: { id: holidays } })
    expect(inside(holidays)).toEqual(['camp', 'dinner', 'match'])
    expect(await page.details(id)).toMatchObject({ events: 3, state: 'following' })
  })

  it('looks after a move soon when the app ends right after the person asked for it', async () => {
    const id = await page.add(LINK)
    const { storages } = world.hypersona
    await page.ask('PATCH', `/calendars/${id}`, { following: false })
    await world.pass(2 * HOUR)
    const holidays = storages.folder(family, 'Holidays')
    let wakes: number | undefined
    storages.before = ({ method, url }) => {
      if (method === 'PUT' && url === storages.calendars(family)[0]!['@id']) wakes ??= [...world.inside.values()][0]!.wakes
      return undefined
    }
    await page.ask('PATCH', `/calendars/${id}`, { folder: { id: holidays } })
    expect(wakes! - world.now.getTime()).toBeLessThanOrEqual(HOUR / 30)
  })

  it('goes on deleting events when that was broken off', async () => {
    const { storages } = world.hypersona
    const id = await page.add(LINK)
    let left = 1
    storages.before = ({ method }) => method === 'DELETE' && left-- <= 0 ? new Response(null, { status: 500 }) : undefined
    expect((await page.ask('DELETE', `/calendars/${id}?events=delete`)).status).toBe(204)
    expect(names()).toHaveLength(2)
    // To the person it is gone already.
    expect((await page.home()).calendars).toEqual([])
    expect((await page.ask('GET', `/calendars/${id}`)).status).toBe(404)
    storages.before = undefined
    await world.pass(HOUR)
    expect(names()).toEqual([])
    expect(storages.calendars(family)).toEqual([])
  })

  it.each(['keep', 'delete'] as const)('stops following and can %s the events', async (events) => {
    const id = await page.add(LINK)
    const { storages } = world.hypersona
    const own = storages.all(family).find(({ summary }) => summary === 'camp')!['@id']
    storages.change(own, { calendar: undefined })
    expect((await page.ask('DELETE', `/calendars/${id}?events=${events}`)).status).toBe(204)
    expect(storages.calendars(family)).toEqual([])
    expect(names()).toEqual(events === 'keep' ? ['camp', 'dinner', 'match'] : ['camp'])
    expect((await page.home()).calendars).toEqual([])
    expect((await page.ask('GET', `/calendars/${id}`)).status).toBe(404)
    world.opened.length = 0
    await world.pass(2 * DAY)
    expect(world.opened).toEqual([])
  })

  it('takes over the events that stayed when a calendar is followed again', async () => {
    const id = await page.add(LINK)
    const [folder] = world.hypersona.storages.folders(family)
    await page.ask('DELETE', `/calendars/${id}?events=keep`)
    await page.add(LINK, { folder: { id: folder!.id } })
    expect(names()).toEqual(['camp', 'dinner', 'match'])
    const [calendar] = world.hypersona.storages.calendars(family)
    expect(world.hypersona.storages.all(family).every(event => event.calendar === calendar!['@id'])).toBe(true)
  })

  it('pauses when the folder was deleted, and makes a new one on resuming', async () => {
    const id = await page.add(LINK)
    const { storages } = world.hypersona
    storages.delete(storages.folders(family)[0]!.id)
    world.web.set(LINK, file(...NEXT, 'party 2027-01-30T20:00'))
    await world.pass(1.2 * HOUR)
    expect((await page.home()).calendars[0]).toMatchObject({ state: 'paused' })
    expect(storages.folders(family)).toEqual([])
    await page.ask('PATCH', `/calendars/${id}`, { following: true })
    expect(storages.folders(family)).toMatchObject([{ title: 'Club' }])
    expect(names()).toEqual(['camp', 'dinner', 'match', 'party'])
    expect(world.lines).toEqual([])
  })
})

describe('what other apps write', () => {
  const ELSEWHERE = 'https://elsewhere.example'

  it('never leads to a request outside the storage, for a calendar that an event names', async () => {
    const { storages } = world.hypersona
    await page.add(LINK)
    const [folder] = storages.folders(family)
    const named = [`${ELSEWHERE}/calendar`, 'https://hypersona.test/p/someone/r/calendar', `${family.replace(/storage$/u, 'r/')}../../someone/r/calendar`]
    storages.all(family).forEach((event, index) => storages.change(event['@id'], { calendar: named[index] }))
    const asked: string[] = []
    storages.before = ({ url }) => void asked.push(url)
    await page.add(LINK, { folder: { id: folder!.id } })
    expect(asked.filter(url => url.includes('someone'))).toEqual([])
    expect(world.hypersona.elsewhere).toEqual([])
    // They belong to something this app does not know, so they stay as they are.
    expect(storages.all(family).map(({ calendar }) => calendar)).toEqual(expect.arrayContaining(named))
  })

  it('never leads to a request outside the storage, for the folder of a synced calendar', async () => {
    const { storages } = world.hypersona
    await page.add(LINK)
    storages.change(storages.calendars(family)[0]!['@id'], { folder: `${ELSEWHERE}/folder/` })
    world.web.set(LINK, file(...NEXT, 'party 2027-01-30T20:00'))
    await world.pass(1.2 * HOUR)
    expect((await page.home()).calendars[0]).toMatchObject({ state: 'paused' })
    // Also not when the app finds the calendar for the first time.
    await page.ask('DELETE', '/me')
    page = new Page(world, await world.connected(NOOR))
    storages.change(storages.calendars(family)[0]!['@id'], { paused: false })
    expect((await page.home()).calendars).toHaveLength(1)
    await world.pass(1.2 * HOUR)
    expect(world.hypersona.elsewhere).toEqual([])
    expect(names()).toHaveLength(3)
  })

  it('never gives a token to anyone but Hypersona', async () => {
    const { fetch, auth } = new Hypersona(settings, world.hypersona.fetch, () => world.now).access(family)
    await auth.fresh!()
    const headers = { Authorization: 'Bearer old' }
    expect((await fetch(`${ELSEWHERE}/a`, { headers })).status).toBe(401)
    expect((await fetch(`${ELSEWHERE}/b`)).status).toBe(401)
    expect(world.hypersona.elsewhere.map(({ url }) => url)).toEqual([`${ELSEWHERE}/a`, `${ELSEWHERE}/b`])
    expect((await fetch(family, { headers })).status).toBe(200)
  })

  it('shows the website of a link that another app changed', async () => {
    const { storages } = world.hypersona
    await page.add(LINK)
    world.web.set('https://other.example.org/b.ics', file(...NEXT))
    storages.change(storages.calendars(family)[0]!['@id'], { link: 'https://other.example.org/b.ics' })
    await world.pass(1.2 * HOUR)
    expect((await page.home()).calendars[0]).toMatchObject({ site: 'other.example.org' })
  })
})

describe('while Hypersona does not answer', () => {
  it.each([503, 429, 'nothing'] as const)('says so, and shows the calendars once it does (%s)', async (status) => {
    const id = await page.add(LINK)
    world.hypersona.storages.before = () => {
      if (status === 'nothing') throw new TypeError('No connection')
      return new Response(null, { status })
    }
    expect((await page.ask('GET', '/home')).status).toBe(500)
    expect((await page.ask('GET', `/calendars/${id}`)).status).toBe(500)
    expect((await page.ask('POST', '/look', { link: LINK, timeZone: 'Europe/Brussels' })).status).toBe(200)
    world.hypersona.storages.before = undefined
    expect((await page.home()).calendars[0]!.coming).toHaveLength(2)
  })

  it('leaves out only the event that can’t be read, and says so', async () => {
    await page.add(LINK)
    const dinner = world.hypersona.storages.all(family).find(({ summary }) => summary === 'dinner')!['@id']
    world.hypersona.storages.before = ({ url }) => url === dinner ? new Response(null, { status: 503 }) : undefined
    const [calendar] = (await page.home()).calendars
    expect(calendar).toMatchObject({ unread: true })
    expect(calendar!.coming.map(({ title }) => title)).toContain('match')
    expect(calendar!.coming.map(({ title }) => title)).not.toContain('dinner')
    world.hypersona.storages.before = undefined
    expect((await page.home()).calendars[0]).not.toHaveProperty('unread')
  })

  it('tries again less and less often, and brings everything up to date after that', async () => {
    await page.add(LINK)
    world.web.set(LINK, file(...NEXT, 'party 2027-01-30T20:00'))
    world.hypersona.storages.before = () => new Response(null, { status: 503 })
    await world.pass(3 * DAY)
    expect(world.lines.length).toBeGreaterThan(3)
    expect(world.lines.length).toBeLessThan(9)
    world.hypersona.storages.before = undefined
    await world.pass(DAY)
    expect(names()).toContain('party')
  })

  it('says so to someone who has nothing here yet', async () => {
    world.hypersona.storages.before = () => new Response(null, { status: 503 })
    expect((await page.ask('GET', '/home')).status).toBe(500)
  })

  it('adds an event once when an answer was lost, also when the calendar says something else by then', async () => {
    const { storages } = world.hypersona
    const answer = storages.answer.bind(storages)
    let lose = true
    storages.answer = async (request, storage) => {
      const said = await answer(request, storage)
      if (!lose || !request.headers.has('Idempotency-Key') || request.url.endsWith('/r/top')) return said
      lose = false
      throw new TypeError('No connection')
    }
    const said = (hour: number) => file(...NEXT.map(event => `${event} DESCRIPTION:Updated-${hour}`))
    world.web.set(LINK, said(0))
    const id = await page.add(LINK)
    expect(lose).toBe(false)
    world.web.set(LINK, said(1))
    await world.pass(1.2 * HOUR)
    expect(storages.all(family).map(({ summary, description }) => `${summary} ${description}`).sort()).toEqual(['camp Updated-1', 'dinner Updated-1', 'match Updated-1'])
    expect(await page.details(id)).toMatchObject({ events: 3 })
  })

  it('looks for lost events also when the website says that nothing changed', async () => {
    const { storages } = world.hypersona
    const answer = storages.answer.bind(storages)
    const id = await page.add(LINK)
    const tagged = (...events: string[]) => (options: RequestInit) => new Headers(options.headers).get('If-None-Match') === `"${events.length}"`
      ? new Response(null, { status: 304 })
      : new Response(file(...events), { headers: { ETag: `"${events.length}"` } })
    world.web.set(LINK, tagged(...NEXT))
    await world.pass(1.2 * HOUR)
    storages.answer = async (request, storage) => {
      const said = await answer(request, storage)
      if (request.headers.has('Idempotency-Key')) throw new TypeError('No connection')
      return said
    }
    world.web.set(LINK, tagged(...NEXT, 'party 2027-01-30T20:00'))
    await world.pass(1.2 * HOUR)
    expect(names()).toContain('party')
    storages.answer = answer
    world.web.set(LINK, tagged(...NEXT))
    await world.pass(1.2 * HOUR)
    expect(names()).toEqual(['camp', 'dinner', 'match'])
    expect(await page.details(id)).toMatchObject({ events: 3 })
  })

  it('tries less and less often to write what Hypersona does not take', async () => {
    const id = await page.add(LINK)
    world.web.set(LINK, file(...NEXT, 'party 2027-01-30T20:00'))
    world.hypersona.storages.before = ({ headers }) => headers.has('Idempotency-Key') ? new Response(null, { status: 507 }) : undefined
    world.opened.length = 0
    await world.pass(3 * DAY)
    expect(world.opened.length).toBeLessThan(9)
    expect((await page.details(id)).updates).toMatchObject([{ problem: 'not_saved' }, { added: 3 }])
    world.hypersona.storages.before = undefined
    await world.pass(DAY)
    expect(names()).toContain('party')
    // Every hour again, give or take five minutes.
    world.opened.length = 0
    await world.pass(10 * HOUR)
    expect(world.opened.length).toBeGreaterThanOrEqual(9)
    expect(world.opened.length).toBeLessThanOrEqual(11)
  })
})

describe('the person’s permission', () => {
  it('shows that it was taken back, also when nothing else has to be asked', async () => {
    const taken = async () => {
      world.hypersona.allowed.delete(family)
      return page.home()
    }
    expect(await taken()).toMatchObject({ personas: [{ connected: false }], calendars: [] })
    await world.connected(NOOR)
    const id = await page.add(LINK)
    expect((await page.home()).calendars[0]!.coming).toHaveLength(2)
    const home = await taken()
    expect(home).toMatchObject({ personas: [{ connected: false, waiting: true }], calendars: [] })
    await world.connected(NOOR)
    expect((await page.home()).calendars).toMatchObject([{ id }])
    world.hypersona.allowed.delete(family)
    expect((await page.ask('GET', `/calendars/${id}`)).status).toBe(404)
  })

  it('does not say that a calendar was removed where it can’t be', async () => {
    const id = await page.add(LINK)
    world.hypersona.allowed.delete(family)
    // The first time the app finds out while removing, the second time it knows.
    for (let count = 0; count < 2; count++) expect((await page.ask('DELETE', `/calendars/${id}?events=delete`)).status).toBe(404)
    expect((await page.home()).calendars).toEqual([])
    expect(world.hypersona.storages.calendars(family)).toHaveLength(1)
    await world.connected(NOOR)
    await page.home()
    expect((await page.ask('DELETE', `/calendars/${id}?events=delete`)).status).toBe(204)
    expect(world.hypersona.storages.calendars(family)).toEqual([])
    expect(names()).toEqual([])
  })

  it('removes a persona after a month in which only a part of the permission was left', async () => {
    await page.add(LINK)
    world.hypersona.storages.before = ({ headers }) => headers.has('Idempotency-Key') ? Response.json({ code: 'consent_required' }, { status: 403 }) : undefined
    world.web.set(LINK, file(...NEXT, 'party 2027-04-10T10:00'))
    await world.pass(28 * DAY)
    const count = () => [...world.inside.values()][0]!.sql.exec('SELECT * FROM persona').length
    expect(count()).toBe(1)
    await world.pass(5 * DAY)
    expect(count()).toBe(0)
  })

  it('waits when a persona takes it back, and goes on once it is given again', async () => {
    await page.add(LINK)
    world.hypersona.allowed.delete(family)
    world.web.set(LINK, file(...NEXT, 'party 2027-01-30T20:00'))
    await world.pass(1.2 * HOUR)
    expect(await page.home()).toMatchObject({ personas: [{ connected: false, waiting: true }], calendars: [] })
    world.opened.length = 0
    await world.pass(5 * DAY)
    expect(world.opened).toEqual([])
    expect(world.lines).toEqual([])
    world.hypersona.visitor = NOOR
    const again = await world.connected(NOOR)
    await new Page(world, again).home()
    await world.pass(1_000)
    expect(names()).toContain('party')
    expect((await new Page(world, again).home()).calendars).toMatchObject([{ state: 'following' }])
  })

  it('shows at once that a persona is no longer connected, whatever is asked first', async () => {
    const id = await page.add(LINK)
    const [persona] = (await page.home()).personas
    for (const [method, path, body] of [['GET', `/personas/${persona!.id}/folders`], ['PATCH', `/calendars/${id}`, { following: false }]] as const) {
      world.hypersona.allowed.delete(family)
      expect((await page.ask(method, path, body)).status).toBe(404)
      expect((await page.home()).personas).toMatchObject([{ connected: false }])
      await world.connected(NOOR)
      expect((await page.home()).personas).toMatchObject([{ connected: true }])
    }
  })

  it('asks for a new token when Hypersona ends one early', async () => {
    const id = await page.add(LINK)
    let once = true
    world.hypersona.storages.before = () => once ? (once = false, Response.json({ code: 'invalid_token' }, { status: 401 })) : undefined
    expect((await page.ask('PATCH', `/calendars/${id}`, { following: false })).status).toBe(204)
    expect((await page.home()).personas).toMatchObject([{ connected: true }])
  })

  it('finds the calendars again that a persona already had', async () => {
    await page.add(LINK)
    expect((await page.ask('DELETE', '/me')).status).toBe(204)
    writes()
    const again = new Page(world, await world.connected(NOOR))
    expect((await again.home()).calendars).toMatchObject([{ name: 'Club', site: 'club.example.org', state: 'following' }])
    await world.pass(1_000)
    expect(writes()).toEqual([])
    expect((await again.home()).calendars[0]!.coming).toHaveLength(2)
  })

  it('keeps two personas apart', async () => {
    noor = await world.connected(NOOR, NOOR_AT_WORK)
    page = new Page(world, noor)
    const [, work] = (await page.home()).personas
    await page.add(LINK, { persona: work!.id })
    expect(names()).toEqual([])
    expect(world.hypersona.storages.all(world.hypersona.storage(NOOR_AT_WORK))).toHaveLength(3)
  })

  it('stops an update that is under way when everything is removed, and opens no other link', async () => {
    const { storages } = world.hypersona
    const other = 'https://school.example.org/agenda.ics'
    world.web.set(other, file(...NEXT))
    await page.add(LINK)
    await page.add(other, { folder: { name: 'School' } })
    const answer = storages.answer.bind(storages)
    storages.answer = async (...given) => {
      await new Promise(resolve => setTimeout(resolve, 5))
      return answer(...given)
    }
    const more = Array.from({ length: 100 }, (_, index) => `e${index} 2027-03-01T10:00`)
    for (const link of [LINK, other]) world.web.set(link, file(...NEXT, ...more))
    world.opened.length = 0
    const round = world.pass(1.2 * HOUR)
    await vi.waitFor(() => expect(names().length).toBeGreaterThan(10))
    expect((await page.ask('DELETE', '/me')).status).toBe(204)
    const then = names().length
    await round
    expect(then).toBeLessThan(100)
    expect(names().length).toBeLessThanOrEqual(then + 6)
    expect(world.opened).toHaveLength(1)
    expect(storages.calendars(family)).toHaveLength(2)
  })

  it('stops for good when everything is removed', async () => {
    await page.add(LINK)
    await page.ask('DELETE', '/me')
    world.opened.length = 0
    await world.pass(5 * DAY)
    expect(world.opened).toEqual([])
    expect(names()).toHaveLength(3)
  })

  it('goes on by itself when Hypersona said no by mistake', async () => {
    await page.add(LINK)
    world.hypersona.allowed.delete(family)
    await world.pass(2 * HOUR)
    expect((await page.home()).personas).toMatchObject([{ connected: false }])
    world.hypersona.allowed.add(family)
    world.web.set(LINK, file(...NEXT, 'party 2027-01-20T20:00'))
    await world.pass(DAY + HOUR)
    expect((await page.home()).personas).toMatchObject([{ connected: true }])
    expect(names()).toContain('party')
  })

  it('removes a persona after a month without permission, and nothing in Hypersona', async () => {
    world.hypersona.visitor = NOOR_AT_WORK
    await noor.connect(world.hypersona, '/auth/connect')
    const [first, second] = (await page.home()).personas
    await page.add(LINK, { persona: first!.id })
    world.hypersona.allowed.delete(family)
    await world.pass(29 * DAY)
    expect((await page.home()).personas).toHaveLength(2)
    await world.pass(3 * DAY)
    expect(await page.home()).toMatchObject({ personas: [{ id: second!.id, connected: true }], calendars: [] })
    expect(names()).toHaveLength(3)
  })

  it('notices that a persona without calendars lost its permission', async () => {
    await page.home()
    world.hypersona.allowed.delete(family)
    await world.pass(DAY + HOUR)
    expect([...world.inside.values()][0]!.sql.exec('SELECT allowed FROM persona')).toEqual([{ allowed: 0 }])
    await world.pass(32 * DAY)
    expect([...world.inside.values()][0]!.sql.exec('SELECT * FROM persona')).toEqual([])
  })
})

describe('what is kept', () => {
  it('is only which personas are connected and how the last update of each went', async () => {
    world.web.set(LINK, file(...NEXT.map(event => `${event} DESCRIPTION:private-words`), 'secret-party 2027-01-30T20:00'))
    const id = await page.add(LINK, { name: 'Running', folder: { name: 'Sports' } })
    await page.home()
    await world.pass(2.2 * HOUR)
    const { sql } = [...world.inside.values()][0]!
    const tables = sql.exec('SELECT name FROM sqlite_master WHERE type = \'table\'').map(({ name }) => name as string)
    expect(tables).toEqual(['persona', 'signed_out', 'opened'])
    const [persona] = sql.exec('SELECT * FROM persona')
    expect(Object.keys(persona!)).toEqual(['id', 'storage', 'name', 'added', 'allowed', 'lost', 'due', 'updated', 'failures'])
    expect(persona).toMatchObject({ storage: family, name: 'Family', allowed: 1, lost: null, failures: 0 })
    // When links were opened, without which, until the first update after an hour.
    expect(sql.exec('SELECT * FROM opened')).toEqual([])
    const kept = JSON.stringify(tables.map(name => sql.exec(`SELECT * FROM ${name}`)))
    for (const other of ['club.example.org', 'secret-key', 'Running', 'Sports', 'match', 'private-words', 'Bearer', id.split('.')[1]!]) expect(kept).not.toContain(other)
    expect(JSON.stringify([await page.home(), await page.details(id)])).not.toContain('secret-key')
  })
})

describe('a series', () => {
  it('shows when it happens next, long after it was written', async () => {
    world.web.set(LINK, file('training 2024-01-02T19:00 RRULE:FREQ=WEEKLY EXDATE;TZID=Europe/Brussels:20270112T190000', 'birthday 2024-03-05 RRULE:FREQ=YEARLY'))
    await page.add(LINK)
    expect(world.hypersona.storages.all(family)).toHaveLength(2)
    const [calendar] = (await page.home()).calendars
    expect(calendar!.coming.map(({ start }) => start.slice(0, 10))).toEqual(['2027-01-19', '2027-01-26', '2027-02-02'])
    expect(calendar!.next).toEqual({ title: 'training', start: '2027-01-19T19:00:00+01:00' })
    world.now = new Date('2027-03-11T12:00:00Z')
    expect((await page.home()).calendars[0]!.next).toMatchObject({ title: 'training', start: '2027-03-16T19:00:00+01:00' })
  })
})
