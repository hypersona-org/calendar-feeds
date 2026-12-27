/**
 * Opens a calendar's link. The link is a secret of the person, and what answers can be anyone's server, so every step
 * has a limit, and what goes wrong is a fixed word: never the address, and never what the server said.
 */
import { addressOf, checked, isPublicIp, type AddressProblem } from './address.ts'

export type LinkProblem =
  | AddressProblem
  /** The calendar is not there (any more). */
  | 'gone'
  /** The calendar is there, but not for everyone who has the link. */
  | 'not_shared'
  /** The website asks us to come back later, or has a problem of its own. */
  | 'busy'
  | 'unreachable'
  | 'too_slow'
  | 'too_large'

export type Opened =
  | { state: 'read', text: string, version: string | undefined }
  /** Nothing changed since the version that was read before. */
  | { state: 'unchanged' }
  | { state: 'failed', problem: LinkProblem }

export interface Internet {
  fetch: (url: string, options: RequestInit) => Promise<Response>
  /** The IP addresses of a name. Throws, or finds none, when the name does not exist. */
  resolve: (host: string) => Promise<string[]>
}

export interface Limits { bytes: number, milliseconds: number, redirects: number }

export const LIMITS: Limits = { bytes: 5 * 1024 * 1024, milliseconds: 10_000, redirects: 5 }

export interface Opening {
  internet: Internet
  /** The domains of this service, which it never opens. */
  ownDomains: readonly string[]
  /** What the server called the version read before (its ETag). */
  version?: string
  limits?: Limits
}

/** What ends the opening of a link. */
class Stop extends Error {
  readonly problem: LinkProblem

  constructor(problem: LinkProblem) {
    super(problem)
    this.name = 'Stop'
    this.problem = problem
  }
}

export async function openLink(link: string, opening: Opening): Promise<Opened> {
  const { milliseconds } = opening.limits ?? LIMITS
  const ending = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  // The clock runs over everything: a server that sends one byte a second is stopped too.
  const tooSlow = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Stop('too_slow')), milliseconds)
  })
  try {
    return await Promise.race([follow(link, opening, ending.signal), tooSlow])
  }
  catch (error) {
    return { state: 'failed', problem: error instanceof Stop ? error.problem : 'unreachable' }
  }
  finally {
    clearTimeout(timer)
    ending.abort()
  }
}

async function follow(link: string, opening: Opening, signal: AbortSignal): Promise<Opened> {
  const { internet, ownDomains, version, limits = LIMITS } = opening
  const given = addressOf(link, ownDomains)
  if ('problem' in given) throw new Stop(given.problem)
  let url = given.url

  for (let redirects = 0; redirects <= limits.redirects; redirects++) {
    await mustBePublic(url, internet)
    const answer = await internet.fetch(url.href, {
      // Each address a website sends us on to is checked like the first.
      redirect: 'manual',
      signal,
      headers: {
        'Accept': 'text/calendar, text/plain;q=0.5, */*;q=0.1',
        'User-Agent': 'CalendarFeeds',
        // The version belongs to the website that gave it.
        ...(version !== undefined && url.host === given.url.host ? { 'If-None-Match': version } : {}),
      },
    })
    if (answer.status === 304 && version !== undefined) return { state: 'unchanged' }
    if (answer.status === 200) return { state: 'read', text: await textOf(answer, limits.bytes), version: versionOf(answer) }

    await answer.body?.cancel()
    if (![301, 302, 303, 307, 308].includes(answer.status)) throw new Stop(problemOf(answer.status))
    url = next(answer.headers.get('Location'), url, ownDomains)
  }
  throw new Stop('unreachable')
}

function next(location: string | null, from: URL, ownDomains: readonly string[]): URL {
  if (location === null || !URL.canParse(location, from.href)) throw new Stop('unreachable')
  const address = checked(new URL(location, from), ownDomains)
  if ('problem' in address) throw new Stop(address.problem)
  return address.url
}

/**
 * Refuses a name that leads to a private network. The request itself looks the name up again, so a name can change in
 * between: the Worker has no private network to reach, and this check stands beside that.
 */
async function mustBePublic(url: URL, internet: Internet): Promise<void> {
  const addresses = await internet.resolve(url.hostname)
  if (addresses.length === 0) throw new Stop('unreachable')
  if (!addresses.every(isPublicIp)) throw new Stop('not_public')
}

function problemOf(status: number): LinkProblem {
  if (status === 404 || status === 410) return 'gone'
  if (status === 401 || status === 403) return 'not_shared'
  return status === 429 || status >= 500 ? 'busy' : 'unreachable'
}

function versionOf(answer: Response): string | undefined {
  const version = answer.headers.get('ETag')
  return version === null || version.length > 200 ? undefined : version
}

/** The text of an answer, counted as it comes in and after unpacking: what a server says about its size is not relied on. */
async function textOf(answer: Response, most: number): Promise<string> {
  if (Number(answer.headers.get('Content-Length') ?? 0) > most) {
    await answer.body?.cancel()
    throw new Stop('too_large')
  }
  const reader = answer.body?.getReader()
  if (!reader) return ''
  const decoder = new TextDecoder()
  let text = ''
  let bytes = 0
  for (;;) {
    const { done, value } = await reader.read() as { done: boolean, value: Uint8Array | undefined }
    if (done || value === undefined) return text + decoder.decode()
    bytes += value.byteLength
    if (bytes > most) {
      await reader.cancel()
      throw new Stop('too_large')
    }
    text += decoder.decode(value, { stream: true })
  }
}
