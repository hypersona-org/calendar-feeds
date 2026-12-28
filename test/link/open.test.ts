import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { openLink, type Internet, type Opening } from '../../src/server/link/open.ts'

const LINK = 'https://school.example.org/secret-key/agenda.ics'

interface Asked { url: string, headers: Headers }

/** An internet in which each address gives a fixed answer, and that writes down what was asked. */
function internet(answers: Record<string, () => Response | Promise<Response>>, names: Record<string, string[]> = {}): Internet & { asked: Asked[] } {
  const asked: Asked[] = []
  return {
    asked,
    resolve: host => Promise.resolve(names[host] ?? ['93.184.215.14']),
    fetch: async (url, options) => {
      expect(options.redirect).toBe('manual')
      asked.push({ url, headers: new Headers(options.headers) })
      const answer = answers[url]
      if (!answer) throw new TypeError(`fetch failed for ${url}`)
      return answer()
    },
  }
}

const open = (net: Internet, more: Partial<Opening> = {}, link = LINK) => openLink(link, { internet: net, ownDomains: ['hypersona.org'], ...more })
const to = (address: string, status = 302) => () => new Response('moved', { status, headers: { Location: address } })
const problem = (word: string, status?: number) => ({ state: 'failed', problem: word, ...(status === undefined ? {} : { status }) })

describe('opening a link', () => {
  it('gives the text and the version', async () => {
    const net = internet({ [LINK]: () => new Response('BEGIN:VCALENDAR é', { headers: { ETag: '"1"' } }) })
    expect(await open(net)).toEqual({ state: 'read', text: 'BEGIN:VCALENDAR é', version: { host: 'school.example.org', tag: '"1"' } })
  })

  it('reads the letters the website says it writes in', async () => {
    const latin = (type: string) => internet({ [LINK]: () => new Response(new Uint8Array([0x63, 0x61, 0x66, 0xE9]), { headers: { 'Content-Type': type } }) })
    expect(await open(latin('text/calendar; charset=iso-8859-1'))).toMatchObject({ text: 'café' })
    expect(await open(latin('text/calendar; charset="windows-1252"'))).toMatchObject({ text: 'café' })
    expect(await open(latin('text/calendar; charset=nonsense'))).toMatchObject({ text: 'caf\uFFFD' })
  })

  it('sends nothing that tells who asks', async () => {
    const net = internet({ [LINK]: () => new Response('x') })
    await open(net)
    expect([...net.asked[0]!.headers.keys()].sort()).toEqual(['accept', 'user-agent'])
  })

  it('asks only for what changed when it knows a version', async () => {
    const net = internet({ [LINK]: () => new Response(null, { status: 304 }) })
    expect(await open(net, { version: { host: 'school.example.org', tag: '"1"' } })).toEqual({ state: 'unchanged' })
    expect(net.asked[0]!.headers.get('If-None-Match')).toBe('"1"')
    expect(await open(net)).toEqual(problem('unreachable', 304))
  })

  it('says in a fixed word what is wrong', async () => {
    for (const [status, word] of [[404, 'gone'], [410, 'gone'], [401, 'not_shared'], [403, 'not_shared'], [429, 'busy'], [503, 'busy'], [418, 'unreachable'], [206, 'unreachable']] as const) {
      expect(await open(internet({ [LINK]: () => new Response('no', { status }) })), String(status)).toEqual(problem(word, status))
    }
    expect(await open(internet({}))).toEqual(problem('unreachable'))
    expect(await open(internet({}, { 'school.example.org': [] }))).toEqual(problem('unreachable'))
    expect(await open(internet({}), {}, 'agenda')).toEqual(problem('not_a_link'))
  })

  it('never says the address, whatever goes wrong', async () => {
    const failing: Internet = { resolve: () => Promise.reject(new Error(LINK)), fetch: () => Promise.reject(new Error(LINK)) }
    expect(JSON.stringify(await open(failing))).not.toContain('secret-key')
  })
})

describe('an address that leads elsewhere', () => {
  it('is followed, also when it is written as a path, and the version stays with its own website', async () => {
    const net = internet({
      [LINK]: to('/new.ics', 301),
      'https://school.example.org/new.ics': to('https://files.example.net/a.ics', 307),
      'https://files.example.net/a.ics': () => new Response('x', { headers: { ETag: '"2"' } }),
    })
    const versions = () => net.asked.splice(0).map(({ headers }) => headers.get('If-None-Match'))
    expect(await open(net, { version: { host: 'school.example.org', tag: '"1"' } })).toMatchObject({ state: 'read', version: { host: 'files.example.net', tag: '"2"' } })
    expect(versions()).toEqual(['"1"', '"1"', null])
    await open(net, { version: { host: 'files.example.net', tag: '"2"' } })
    expect(versions()).toEqual([null, null, '"2"'])
  })

  it('is refused when it leads to a place that is not public', async () => {
    for (const place of ['http://school.example.org/a', 'https://127.0.0.1/', 'https://[::1]/', 'https://db.internal/', 'https://app.hypersona.org/admin', 'https://school.example.org:22/', 'file:///etc/passwd', '//169.254.169.254/latest']) {
      const net = internet({ [LINK]: to(place) })
      expect(await open(net), place).toEqual(problem('not_public'))
      expect(net.asked).toHaveLength(1)
    }
  })

  it('stops after five times, and when no address is given', async () => {
    const net = internet({ [LINK]: to(LINK) })
    expect(await open(net)).toEqual(problem('unreachable'))
    expect(net.asked).toHaveLength(6)
    expect(await open(internet({ [LINK]: () => new Response(null, { status: 302 }) }))).toEqual(problem('unreachable'))
  })
})

describe('a name that leads to a private network', () => {
  it('is never asked, also when only one of its addresses is private', async () => {
    for (const ips of [['10.0.0.1'], ['93.184.215.14', '127.0.0.1'], ['fd00::1']]) {
      const net = internet({ [LINK]: () => new Response('x') }, { 'school.example.org': ips })
      expect(await open(net)).toEqual(problem('not_public'))
      expect(net.asked).toEqual([])
    }
  })

  it('is refused behind another website too', async () => {
    const net = internet({ [LINK]: to('https://inside.example.net/') }, { 'inside.example.net': ['192.168.1.1'] })
    expect(await open(net)).toEqual(problem('not_public'))
    expect(net.asked).toHaveLength(1)
  })
})

describe('a server that sends too much or too slowly', () => {
  const limits = { bytes: 1_000, milliseconds: 50, redirects: 5 }
  const flow = (pull: (controller: ReadableStreamDefaultController<Uint8Array>) => void | Promise<void>, stopped: () => void) =>
    () => new Response(new ReadableStream({ pull, cancel: stopped }))

  it('is stopped at the size limit, whatever it says about its size', async () => {
    let sent = 0
    let stopped = false
    const endless = flow((controller) => {
      sent += 100
      controller.enqueue(new Uint8Array(100))
    }, () => { stopped = true })
    expect(await open(internet({ [LINK]: endless }), { limits })).toEqual(problem('too_large'))
    expect(sent).toBeLessThan(2_000)
    expect(stopped).toBe(true)
    expect(await open(internet({ [LINK]: () => new Response('x', { headers: { 'Content-Length': '5000' } }) }), { limits })).toEqual(problem('too_large'))
    expect(await open(internet({ [LINK]: () => new Response('x'.repeat(1_000)) }), { limits })).toMatchObject({ state: 'read' })
  })

  it('is stopped at the size limit after unpacking: a small answer can hold a great deal', async () => {
    const packed = gzipSync('x'.repeat(20_000_000))
    const server = createServer((_, answer) => answer.writeHead(200, { 'Content-Encoding': 'gzip' }).end(packed))
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    try {
      const { port } = server.address() as AddressInfo
      const limits = { bytes: 5_000_000, milliseconds: 5_000, redirects: 5 }
      expect(packed.length).toBeLessThan(limits.bytes)
      expect(await open(internet({ [LINK]: () => fetch(`http://127.0.0.1:${port}/`) }), { limits })).toEqual(problem('too_large'))
    }
    finally {
      server.close()
    }
  })

  it('is stopped at the time limit, also when it sends a little all the time', async () => {
    const drip = flow(async (controller) => {
      await new Promise(resolve => setTimeout(resolve, 5))
      controller.enqueue(new Uint8Array(1))
    }, () => undefined)
    expect(await open(internet({ [LINK]: drip }), { limits })).toEqual(problem('too_slow'))
    expect(await open(internet({ [LINK]: () => new Promise(() => undefined) }), { limits })).toEqual(problem('too_slow'))
    expect(await open({ resolve: () => new Promise(() => undefined), fetch: () => Promise.reject(new Error('never asked')) }, { limits })).toEqual(problem('too_slow'))
  })
})
