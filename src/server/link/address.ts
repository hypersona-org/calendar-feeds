/**
 * The address of a calendar, as a person pastes it. It decides where this service sends a request, so only an ordinary
 * public website is let through: https, on its standard port, by a name that belongs to the public internet.
 */
export type AddressProblem = 'not_a_link' | 'not_public'

export type Address = { url: URL } | { problem: AddressProblem }

const LONGEST = 2_000
/** Names that are kept for networks of their own (RFC 6761, RFC 6762, RFC 8375, ICANN) and never name a public website. */
const PRIVATE_NAMES = new Set(['alt', 'arpa', 'corp', 'example', 'home', 'internal', 'intranet', 'invalid', 'lan', 'local', 'localdomain', 'localhost', 'mail', 'onion', 'private', 'test'])

/**
 * @param ownDomains the domains of this service. Inside Cloudflare a request to them skips the protection that a request
 * from outside meets, so none is ever sent there.
 */
export function addressOf(text: string, ownDomains: readonly string[]): Address {
  const pasted = text.trim()
  if (pasted === '' || pasted.length > LONGEST || /\s/u.test(pasted)) return { problem: 'not_a_link' }
  // Calendars are shared as webcal:// too, and people paste an address without https://. Both are opened over https.
  const typed = pasted.replace(/^(?:webcals?|https?):\/\//iu, 'https://')
  const whole = /^[a-z][a-z\d+.-]*:\/\//iu.test(typed) ? typed : `https://${typed}`
  if (!URL.canParse(whole)) return { problem: 'not_a_link' }
  return checked(new URL(whole), ownDomains)
}

/** The same rules for an address that a website sends us on to. */
export function checked(url: URL, ownDomains: readonly string[]): Address {
  if (url.protocol !== 'https:') return { problem: 'not_public' }
  if (url.port !== '' || url.username !== '' || url.password !== '') return { problem: 'not_public' }
  const host = url.hostname.toLowerCase().replace(/\.$/u, '')
  const labels = host.split('.')
  const last = labels.at(-1)!
  // `URL` has already turned every way to write an IPv4 address (0x7f.1, 2130706433) into four numbers.
  if (host.startsWith('[') || /^\d+$/u.test(last)) return { problem: 'not_public' }
  if (labels.length < 2) return { problem: 'not_a_link' }
  if (PRIVATE_NAMES.has(last)) return { problem: 'not_public' }
  if (ownDomains.some(domain => host === domain || host.endsWith(`.${domain}`))) return { problem: 'not_public' }
  const clean = new URL(url)
  clean.hostname = host
  clean.hash = ''
  return { url: clean }
}

/** Whether an IP address belongs to the public internet. Anything that is not clearly public is not. */
export function isPublicIp(ip: string): boolean {
  if (/^\d+\.\d+\.\d+\.\d+$/u.test(ip)) {
    const parts = ip.split('.').map(Number)
    return parts.every(part => part <= 255) && isPublicV4(parts as [number, number, number, number])
  }
  const words = wordsOf(ip)
  if (!words) return false
  const [first, second] = words as [number, number]
  // Only 2000::/3 is given out. In it, these carry an IPv4 address or are kept for examples and tests.
  if (first < 0x2000 || first > 0x3FFF) return false
  if (first === 0x2002) return false
  if (first === 0x2001 && (second < 0x200 || second === 0xDB8)) return false
  return !(first === 0x3FFF && second < 0x1000)
}

function isPublicV4([a, b, c]: [number, number, number, number]): boolean {
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false
  if (a === 100 && b >= 64 && b <= 127) return false
  if (a === 169 && b === 254) return false
  if (a === 172 && b >= 16 && b <= 31) return false
  if (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) return false
  if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return false
  return !(a === 203 && b === 0 && c === 113)
}

/** The eight numbers of an IPv6 address, or undefined when it is none. */
export function wordsOf(ip: string): number[] | undefined {
  if (!ip.includes(':') || !URL.canParse(`https://[${ip}]/`)) return undefined
  const [head = '', tail] = new URL(`https://[${ip}]/`).hostname.slice(1, -1).split('::')
  const words = (part: string) => part === '' ? [] : part.split(':').map(word => Number.parseInt(word, 16))
  const [before, after] = [words(head), words(tail ?? '')]
  return tail === undefined ? before : [...before, ...Array<number>(8 - before.length - after.length).fill(0), ...after]
}
