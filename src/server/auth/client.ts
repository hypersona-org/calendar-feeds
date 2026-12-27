/**
 * The app's client ID document, which it serves itself. Its address is the app's client ID. Hypersona reads who the app
 * is from it, where people may be sent back to, and the public key with which the app signs in for itself while a
 * person is away.
 */
import type { Settings } from '../settings.ts'

export const CLIENT_DOCUMENT = '/client.json'
export const CALLBACK = '/auth/callback'

export function clientId(address: string): string {
  return address + CLIENT_DOCUMENT
}

export function clientDocument({ address, serviceKey, verification }: Settings): Record<string, unknown> {
  const id = clientId(address)
  // Named one by one, so that the private part can never come along.
  const { kty, crv, x, y, kid } = serviceKey
  return {
    '@context': ['https://www.w3.org/ns/cid/v1'],
    id,
    'client_id': id,
    'client_name': 'Calendar Feeds',
    'client_uri': `${address}/`,
    'logo_uri': `${address}/icon-512.png`,
    'tos_uri': `${address}/legal/terms`,
    'policy_uri': `${address}/legal/privacy`,
    'redirect_uris': [address + CALLBACK],
    'grant_types': ['authorization_code'],
    'response_types': ['code'],
    'token_endpoint_auth_method': 'none',
    ...(verification === undefined ? {} : { 'hypersona_verification': verification }),
    'authentication': [{ id: `${id}#${kid}`, type: 'JsonWebKey', controller: id, publicKeyJwk: { kty, crv, x, y } }],
  }
}
