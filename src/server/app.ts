import { Hono } from 'hono'
import { secureHeaders } from 'hono/secure-headers'

export interface Web {
  /** Answers a request for a file of the page. */
  fetch(request: Request): Promise<Response>
}

/** Every address the app answers. It knows nothing of Cloudflare: `src/worker/index.ts` gives it what it needs. */
export function createApp(web: Web): Hono {
  const app = new Hono()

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

  app.get('/healthz', c => c.json({ status: 'ok' }, 200, { 'Cache-Control': 'no-store' }))

  // An address of the API that does not exist is never answered with the page.
  app.all('/api/*', c => c.json({ error: 'not_found' }, 404, { 'Cache-Control': 'no-store' }))

  app.on(['GET', 'HEAD'], '*', async c => {
    const found = await web.fetch(c.req.raw)
    return new Response(found.body, found)
  })

  app.notFound(c => c.json({ error: 'not_found' }, 404))
  return app
}
