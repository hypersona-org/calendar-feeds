import { afterEach, describe, expect, it, vi } from 'vitest'
import { log } from '../src/server/log.ts'
import { readSettings } from '../src/server/settings.ts'
import { newServiceKey } from './hypersona.ts'

const key = await newServiceKey()
const good = { APP_URL: 'https://feeds.example', HYPERSONA_URL: 'https://app.hypersona.org', COOKIE_KEY: 'A'.repeat(43), SERVICE_KEY: JSON.stringify(key) }

describe('the settings', () => {
  it('are read', () => {
    expect(readSettings(good)).toMatchObject({ address: 'https://feeds.example', cookieKey: new Uint8Array(32), serviceKey: { kid: key.kid } })
    expect(readSettings({ ...good, HYPERSONA_VERIFICATION: '' })).not.toHaveProperty('verification')
    expect(readSettings({ ...good, HYPERSONA_VERIFICATION: 'hsv_0123abc' }).verification).toBe('hsv_0123abc')
  })

  it('stop the app when one is missing or wrong, and never say what it held', () => {
    const publicOnly = JSON.stringify({ ...key, d: undefined })
    for (const [name, value] of [['APP_URL', undefined], ['APP_URL', 'https://feeds.example/'], ['HYPERSONA_URL', 'hypersona'], ['COOKIE_KEY', 'c2VjcmV0'], ['SERVICE_KEY', undefined], ['SERVICE_KEY', '{"d":"c2VjcmV0"'], ['SERVICE_KEY', publicOnly], ['SERVICE_KEY', 'null'], ['HYPERSONA_VERIFICATION', 'c2VjcmV0']] as const) {
      const read = () => readSettings({ ...good, [name]: value })
      expect(read).toThrow(name)
      expect(read).not.toThrow(/c2VjcmV0/u)
    }
  })
})

describe('the log', () => {
  afterEach(() => vi.restoreAllMocks())

  it('holds what kind of error it was, never its message', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    log('connect.not_finished', Object.assign(new TypeError('https://secret.example/link'), { code: 'invalid_grant', status: 400 }))
    log('request.failed', Object.assign(new Error('x'), { code: 'https://secret.example/link' }))
    log('request.failed', undefined)
    expect(warn.mock.calls).toEqual([[{ event: 'connect.not_finished', error: 'TypeError', code: 'invalid_grant', status: 400 }]])
    expect(error.mock.calls).toEqual([[{ event: 'request.failed', error: 'Error' }], [{ event: 'request.failed', error: 'unknown' }]])
  })
})
