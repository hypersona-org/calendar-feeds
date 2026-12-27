/**
 * Makes the two secrets of the app and writes them as lines of a settings file: `npm run --silent keys > .dev.vars`.
 * Whoever has them can sign in as the app, so they belong in that file or in Cloudflare's secrets and nowhere else.
 */
import { base64url, calculateJwkThumbprint, exportJWK, generateKeyPair } from 'jose'

const { privateKey } = await generateKeyPair('ES256', { extractable: true })
const key = await exportJWK(privateKey)
const kid = (await calculateJwkThumbprint(key)).slice(0, 16)

process.stdout.write(`COOKIE_KEY=${base64url.encode(crypto.getRandomValues(new Uint8Array(32)))}\n`)
process.stdout.write(`SERVICE_KEY='${JSON.stringify({ ...key, kid })}'\n`)
