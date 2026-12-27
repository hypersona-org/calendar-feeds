import { describe, expect, it } from 'vitest'
import { createApp } from '../src/server/app.ts'

const page = { fetch: () => Promise.resolve(new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } })) }
const app = createApp(page)

describe('the app', () => {
  it('says that it is up', async () => {
    const answer = await app.request('/healthz')
    expect(answer.status).toBe(200)
    expect(await answer.json()).toEqual({ status: 'ok' })
  })

  it('answers every address with the headers that protect the page', async () => {
    for (const address of ['/', '/healthz', '/api/nothing']) {
      const { headers } = await app.request(address)
      const policy = headers.get('Content-Security-Policy') ?? ''
      expect(policy).toContain("default-src 'none'")
      expect(policy).toContain("frame-ancestors 'none'")
      expect(policy).not.toContain('unsafe')
      expect(headers.get('X-Frame-Options')).toBe('DENY')
      expect(headers.get('X-Content-Type-Options')).toBe('nosniff')
      expect(headers.get('Referrer-Policy')).toBe('no-referrer')
      expect(headers.get('Strict-Transport-Security')).toContain('max-age=31536000')
    }
  })

  it('never answers an unknown address of the API with the page', async () => {
    const answer = await app.request('/api/nothing')
    expect(answer.status).toBe(404)
    expect(await answer.json()).toEqual({ error: 'not_found' })
  })

  it('answers only reads outside the API', async () => {
    expect((await app.request('/', { method: 'POST' })).status).toBe(404)
  })
})
