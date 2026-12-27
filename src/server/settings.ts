import { base64url } from 'jose'

/** What the app has to be told before it can run. */
export interface Settings {
  /** Its own address, without a slash at the end. */
  address: string
  /** The address of the Hypersona it works with. */
  hypersona: string
  /** Seals the cookies: 32 bytes. */
  cookieKey: Uint8Array
  /** Signs in for the app itself: a private P-256 or P-384 key, with a `kid`. */
  serviceKey: ServiceKey
  /** Shows Hypersona who registered the app. Everyone can read it in the client document. */
  verification?: string
}

export type ServiceKey = JsonWebKey & { kid: string }

/** Reads the settings as they come from the environment. An error names the setting and never says what it held. */
export function readSettings(given: Partial<Record<'APP_URL' | 'HYPERSONA_URL' | 'COOKIE_KEY' | 'SERVICE_KEY' | 'HYPERSONA_VERIFICATION', string>>): Settings {
  return {
    address: address('APP_URL', given.APP_URL),
    hypersona: address('HYPERSONA_URL', given.HYPERSONA_URL),
    cookieKey: cookieKey(given.COOKIE_KEY),
    serviceKey: serviceKey(given.SERVICE_KEY),
    ...verification(given.HYPERSONA_VERIFICATION),
  }
}

function address(name: string, value = ''): string {
  if (!URL.canParse(value) || new URL(value).origin !== value) throw new Error(`${name} is not an address such as https://app.example`)
  return value
}

function verification(value = ''): Pick<Settings, 'verification'> {
  if (value === '') return {}
  if (!/^hsv_\w+$/u.test(value)) throw new Error('HYPERSONA_VERIFICATION is not a value such as hsv_...')
  return { verification: value }
}

function cookieKey(value = ''): Uint8Array {
  if (!/^[\w-]{43}$/u.test(value)) throw new Error('COOKIE_KEY is not 32 bytes in base64url')
  return base64url.decode(value)
}

function serviceKey(value = ''): ServiceKey {
  let key: Partial<ServiceKey> | null = null
  try {
    key = JSON.parse(value) as Partial<ServiceKey> | null
  }
  catch {
    // What could not be read is not repeated: it may be most of a key.
  }
  if (key?.kty !== 'EC' || !key.x || !key.y || !key.d || !/^[\w-]{1,64}$/u.test(key.kid ?? '')) {
    throw new Error('SERVICE_KEY is not a private EC key in JSON, with a kid')
  }
  return key as ServiceKey
}
