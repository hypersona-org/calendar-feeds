/** The built page, served with the headers of the real server, and a made-up API behind it. */
import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, normalize } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright'
import { createApp } from '../../src/server/app.ts'
import { NOW } from './family.ts'

const DIST = new URL('../../dist/web/', import.meta.url).pathname
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }

// The page asks the made-up API of each test, so nothing here reaches Hypersona or a database.
const unused = () => { throw new Error('Not in these tests') }
const app = createApp({
  settings: { address: 'http://localhost', hypersona: 'https://hypersona.test', cookieKey: new Uint8Array(32), serviceKey: { kid: 'none' } },
  person: unused,
  mayTry: unused,
  from: unused,
  fetch: unused,
  log: unused,
  now: () => new Date(NOW),
  async page(request) {
    const path = normalize(new URL(request.url).pathname)
    // As Cloudflare does: a page without its .html.
    const file = path.startsWith('/legal/') ? `${path}.html` : extname(path) in TYPES ? path : '/index.html'
    return new Response(new Uint8Array(await readFile(join(DIST, file))), { headers: { 'Content-Type': TYPES[extname(file)]! } })
  },
})

export interface Site { browser: Browser, address: string, close: () => Promise<void> }

export async function openSite(): Promise<Site> {
  const server: Server = createServer((request, response) => {
    void (async () => {
      const answer = await app.request(`http://localhost${request.url}`, { method: request.method! })
      response.writeHead(answer.status, Object.fromEntries(answer.headers))
      response.end(Buffer.from(await answer.arrayBuffer()))
    })()
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
  return {
    browser,
    address: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    async close() {
      await browser.close()
      server.closeAllConnections()
      server.close()
    },
  }
}

export const SIZES = { desktop: { width: 1280, height: 860 }, phone: { width: 390, height: 844 } }

export interface Call { method: string, path: string, body: unknown }

export interface Visit { page: Page, calls: Call[], problems: string[] }

/** What the API answers, by method and path. A number is a status without a body. */
export type Answers = Record<string, unknown>

/** Opens the page as someone in Brussels on 27 December 2026. `answers` can be changed while the page is open. */
export async function visit(site: Site, size: keyof typeof SIZES, answers: Answers, path = '/'): Promise<Visit> {
  const context = await site.browser.newContext({ viewport: SIZES[size], deviceScaleFactor: 2, timezoneId: 'Europe/Brussels', locale: 'en-GB', reducedMotion: 'reduce', hasTouch: size === 'phone' })
  const page = await context.newPage()
  await page.clock.setFixedTime(NOW)
  const calls: Call[] = []
  const problems: string[] = []
  page.on('pageerror', error => problems.push(error.message))
  page.on('console', (message) => {
    // A refused style, script or font is a mistake against the Content-Security-Policy.
    if (/Content Security Policy|Vue warn/u.test(message.text())) problems.push(message.text())
  })
  await page.route('**/api/**', async (route) => {
    const request = route.request()
    const { pathname, search } = new URL(request.url())
    const called = `${pathname.slice(4)}${search}`
    calls.push({ method: request.method(), path: called, body: request.postDataJSON() as unknown })
    const answer = answers[`${request.method()} ${called}`]
    if (typeof answer === 'number') await route.fulfill({ status: answer })
    else await (answer === undefined ? route.fulfill({ status: 500 }) : route.fulfill({ json: answer }))
  })
  await page.goto(`${site.address}${path}`)
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => document.fonts.ready)
  return { page, calls, problems }
}
