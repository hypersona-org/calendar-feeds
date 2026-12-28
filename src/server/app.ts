import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { createMiddleware } from 'hono/factory'
import { secureHeaders } from 'hono/secure-headers'
import { OAuthError, type StartOptions } from '@hypersona-org/sdk/oauth'
import { CALLBACK, CLIENT_DOCUMENT, clientDocument } from './auth/client.ts'
import { Cookies, PENDING, SESSION, type Session } from './auth/cookies.ts'
import { Hypersona } from './auth/hypersona.ts'
import { visitorOf } from './auth/visitor.ts'
import type { Log } from './log.ts'
import type { Person } from './person/person.ts'
import type { Settings } from './settings.ts'
import { asChange, asFollowing, asLink, asLookAt, asNewCalendar } from './asked.ts'

/** What the server needs from the place it runs. */
export interface Surroundings {
  settings: Settings
  /** Answers a request for a file of the page. */
  page: (request: Request) => Promise<Response>
  /** The database of one person, by their identifier. */
  person: (identifier: string) => Person
  /** Counts one more try to sign in, and says whether this visitor may. */
  mayTry: (visitor: string) => Promise<boolean>
  /** The IP address a request came from. */
  from: (request: Request) => string
  /** Reaches Hypersona. */
  fetch: typeof fetch
  log: Log
  now: () => Date
}

interface Variables { Variables: { session: Session } }

const COOKIE = { path: '/', secure: true, httpOnly: true, sameSite: 'Lax' } as const

/** Every address the app answers. It knows nothing of Cloudflare: `src/worker/index.ts` gives it what it needs. */
export function createApp({ settings, page, person, mayTry, from, fetch, log, now }: Surroundings) {
  const cookies = new Cookies(settings.cookieKey, now)
  const hypersona = new Hypersona(settings, fetch, now)
  const app = new Hono<Variables>()

  app.use(secureHeaders({
    // Only what the page itself needs: its own files, and no page of another site may frame it.
    contentSecurityPolicy: {
      defaultSrc: ["'none'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'"],
      fontSrc: ["'self'"],
      connectSrc: ["'self'"],
      manifestSrc: ["'self'"],
      formAction: ["'self'"],
      baseUri: ["'none'"],
      frameAncestors: ["'none'"],
    },
    xFrameOptions: 'DENY',
    referrerPolicy: 'no-referrer',
    strictTransportSecurity: 'max-age=31536000; includeSubDomains',
    permissionsPolicy: { camera: [], geolocation: [], microphone: [] },
  }))
  for (const own of ['/healthz', '/auth/*', '/api/*']) {
    app.use(own, async (c, next) => {
      await next()
      c.header('Cache-Control', 'no-store')
    })
  }

  app.get('/healthz', c => c.json({ status: 'ok' }))
  app.get(CLIENT_DOCUMENT, c => c.json(clientDocument(settings), 200, { 'Cache-Control': 'no-cache' }))

  async function toHypersona(c: Context<Variables>, options: StartOptions): Promise<Response> {
    try {
      const { to, pending } = await hypersona.start(options)
      setCookie(c, PENDING.name, await cookies.sealPending(pending), { ...COOKIE, maxAge: PENDING.seconds })
      return c.redirect(to)
    }
    catch (error) {
      log('connect.not_started', error)
      // Hypersona doesn't know the kind of data that this app asks for, or not yet. Trying again doesn't help then.
      const refused = error instanceof OAuthError && error.code === 'invalid_authorization_details'
      return c.redirect(refused ? '/?connect=not_open' : '/?connect=failed')
    }
  }

  // Hypersona counts what it is asked by the address it comes from, which is the same for everyone who uses this app. So
  // nobody may use that up alone: whoever tries too often is stopped before Hypersona is asked anything.
  app.use('/auth/*', async (c, next) => {
    // When the counting itself fails, nobody is kept out for it.
    if (!await mayTry(visitorOf(from(c.req.raw))).catch(() => true)) return c.redirect('/?connect=failed')
    return next()
  })

  app.get('/auth/sign-in', c => toHypersona(c, {}))

  /** Connects one more persona, or with `persona` one they connected before, whose access they may have taken back. */
  app.get('/auth/connect', async (c) => {
    const id = c.req.query('persona')
    if (id === undefined) return toHypersona(c, { persona: 'ask' })
    const session = await cookies.openSession(getCookie(c, SESSION.name))
    const storage = session && await person(session.person).storage(session.since, id)
    // Hypersona does not ask again by itself when someone stopped the app, so it is asked to show its page.
    return toHypersona(c, storage === undefined ? {} : { loginHint: storage, review: true })
  })

  app.get(CALLBACK, async (c) => {
    const pending = await cookies.openPending(getCookie(c, PENDING.name))
    deleteCookie(c, PENDING.name, COOKIE)
    if (pending === undefined) return c.redirect('/?connect=failed')
    try {
      // Whoever Hypersona names is signed in from here on. A person never gets a persona of the one before them.
      const { person: identifier, storage, name, allowed } = await hypersona.finish(settings.address + CALLBACK + new URL(c.req.url).search, pending)
      const id = await person(identifier).keep(now().getTime(), storage, name, allowed)
      setCookie(c, SESSION.name, await cookies.sealSession(identifier), { ...COOKIE, maxAge: SESSION.seconds })
      return c.redirect(allowed ? '/' : `/?connect=${id}`)
    }
    catch (error) {
      if ((error as { code?: unknown }).code === 'access_denied') return c.redirect('/')
      log('connect.not_finished', error)
      return c.redirect('/?connect=failed')
    }
  })

  // What changes something has to come from the app's own page.
  app.use('/api/*', async (c, next) => {
    if (c.req.method !== 'GET' && c.req.header('Origin') !== settings.address) return c.json({ error: 'cross_site' }, 403)
    return next()
  }, bodyLimit({ maxSize: 10_000, onError: c => c.json({ error: 'too_large' }, 413) }))

  app.use('/api/*', createMiddleware<Variables>(async (c, next) => {
    const session = await cookies.openSession(getCookie(c, SESSION.name))
    if (!session) return c.json({ error: 'signed_out' }, 401)
    c.set('session', session)
    return next()
  }))

  /** Answers with what the person's database says. It says nothing when the session has ended there. */
  function answer(c: Context<Variables>, said: object | 'done' | 'not_found' | undefined): Response {
    if (said === undefined) return c.json({ error: 'signed_out' }, 401)
    if (said === 'not_found') return c.json({ error: 'not_found' }, 404)
    return said === 'done' ? c.body(null, 204) : c.json(said)
  }

  /** The database of who asks, and when their session began. */
  const asking = (c: Context<Variables>): [Person, number] => [person(c.var.session.person), c.var.session.since]

  app.get('/api/home', async (c) => {
    const [who, since] = asking(c)
    return answer(c, await who.home(since))
  })

  app.post('/api/look', async (c) => {
    const [who, since] = asking(c)
    const asked = asLookAt(await bodyOf(c))
    return asked ? answer(c, await who.look(since, asked)) : wrong(c)
  })

  app.get('/api/personas/:id/folders', async (c) => {
    const [who, since] = asking(c)
    return answer(c, await who.folders(since, c.req.param('id')))
  })

  app.post('/api/calendars', async (c) => {
    const [who, since] = asking(c)
    const asked = asNewCalendar(await bodyOf(c))
    if (!asked) return wrong(c)
    const added = await who.add(since, asked)
    return typeof added === 'object' && 'refused' in added ? c.json({ error: added.refused }, 409) : answer(c, added)
  })

  app.get('/api/calendars/:id', async (c) => {
    const [who, since] = asking(c)
    return answer(c, await who.details(since, c.req.param('id')))
  })

  app.patch('/api/calendars/:id', async (c) => {
    const [who, since] = asking(c)
    const asked = await bodyOf(c)
    const following = asFollowing(asked)
    if (following !== undefined) return answer(c, await who.follow(since, c.req.param('id'), following))
    const change = asChange(asked)
    if (!change) return wrong(c)
    const changed = await who.change(since, c.req.param('id'), change)
    return typeof changed === 'object' ? c.json({ error: changed.refused }, 409) : answer(c, changed)
  })

  app.post('/api/calendars/:id/update', async (c) => {
    const [who, since] = asking(c)
    return answer(c, await who.updateNow(since, c.req.param('id')))
  })

  app.put('/api/calendars/:id/link', async (c) => {
    const [who, since] = asking(c)
    const link = asLink(await bodyOf(c))
    return link === undefined ? wrong(c) : answer(c, await who.replaceLink(since, c.req.param('id'), link))
  })

  app.delete('/api/calendars/:id', async (c) => {
    const [who, since] = asking(c)
    const events = c.req.query('events')
    return events === 'keep' || events === 'delete' ? answer(c, await who.remove(since, c.req.param('id'), events)) : wrong(c)
  })

  app.post('/api/sign-out', async (c) => {
    const { person: identifier, since } = c.var.session
    await person(identifier).signOut(since, now().getTime())
    deleteCookie(c, SESSION.name, COOKIE)
    return c.body(null, 204)
  })

  /** Removes everything the app keeps about the person. What is in their Hypersona stays there. */
  app.delete('/api/me', async (c) => {
    const [who, since] = asking(c)
    if (!await who.forget(since)) return answer(c, undefined)
    deleteCookie(c, SESSION.name, COOKIE)
    return c.body(null, 204)
  })

  // An address of the API or of signing in that does not exist is never answered with the page.
  for (const own of ['/api/*', '/auth/*']) app.all(own, c => c.json({ error: 'not_found' }, 404))

  app.on(['GET', 'HEAD'], '*', async c => {
    const found = await page(c.req.raw)
    return new Response(found.body, found)
  })

  app.notFound(c => c.json({ error: 'not_found' }, 404))
  app.onError((error, c) => {
    log('request.failed', error)
    return c.json({ error: 'failed' }, 500)
  })
  return app
}

const bodyOf = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined)

const wrong = (c: Context): Response => c.json({ error: 'wrong_request' }, 400)
