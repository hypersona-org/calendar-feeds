export const SOURCE_CODE = 'https://github.com/hypersona-org/calendar-feeds'
export const CHRONICLE = 'https://chronicle.hypersona.org'
export const SIGN_IN = '/auth/sign-in'

/** Where the person connects a persona: one they connected before, or one they still choose. */
export function connectAddress(persona?: string): string {
  return persona === undefined ? '/auth/connect' : `/auth/connect?persona=${encodeURIComponent(persona)}`
}
