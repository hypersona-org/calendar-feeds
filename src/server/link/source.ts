/** Where a link leads, in the words the page uses, and where it may never lead. */
import { HOLIDAYS_LINK, type Source } from '../../shared/api.ts'

/**
 * The domains Hypersona runs on Cloudflare, this service's own among them. A new one has to be added here: inside
 * Cloudflare a request to them skips the protection that a request from outside meets.
 */
export const OWN_DOMAINS = ['hypersona.org', 'hypersona.app', 'hypersona.eu', 'shapehub.org'] as const

const HOSTS: [Source, RegExp][] = [
  ['google', /^calendar\.google\.com$/u],
  ['outlook', /^outlook\.(?:live|office|office365)\.com$|^outlook\.cloud\.microsoft$/u],
  ['apple', /(?:^|\.)icloud\.com$/u],
]

/** The kind of place a link comes from, and the website, which is all of the link that is ever shown. */
export function sourceOf(link: string, own: string): { source: Source, site: string } {
  const site = link === HOLIDAYS_LINK ? new URL(own).hostname : new URL(link).hostname
  return { source: HOSTS.find(([, host]) => host.test(site))?.[0] ?? 'web', site }
}
