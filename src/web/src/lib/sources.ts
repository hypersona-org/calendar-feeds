/** The places people keep their calendars, and what to say when a link from there does not work. */
import type { LinkProblem, Source, Update, UpdateProblem } from '../../../shared/api.ts'

export const SOURCES: Source[] = ['google', 'outlook', 'apple', 'web']

export const SOURCE_NAMES: Record<Source, string> = { google: 'Google', outlook: 'Outlook', apple: 'Apple', web: 'School, club, other' }

/** Where a person changes the calendar's events. */
export function placeOf(source: Source, site: string): string {
  return source === 'web' ? site : SOURCE_NAMES[source]
}

/**
 * The page of a calendar app that a person copied from the address bar in place of the calendar's link. Only that
 * person can open it.
 */
export function pageInstead(text: string): Exclude<Source, 'web'> | undefined {
  const address = /^[a-z]+:\/\//iu.test(text.trim()) ? text.trim() : `https://${text.trim()}`
  if (!URL.canParse(address)) return undefined
  const { hostname, pathname } = new URL(address)
  if (hostname === 'calendar.google.com' && !pathname.startsWith('/calendar/ical/')) return 'google'
  if (/^outlook\.(?:live|office|office365)\.com$|^outlook\.cloud\.microsoft$/u.test(hostname) && !pathname.endsWith('.ics')) return 'outlook'
  if (/^(?:www\.)?icloud\.com$/u.test(hostname)) return 'apple'
  return undefined
}

export const PAGE_INSTEAD = {
  google: ['That is Google’s page for you, not the calendar’s link', 'Only you can open it. The link we need is three steps away.'],
  outlook: ['That is Outlook’s page, not the calendar’s link', 'The link we need ends in .ics. It is three steps away.'],
  apple: ['That is iCloud’s page for you, not the calendar’s link', 'Only you can open it. The link we need is three steps away.'],
} as const

/** What is wrong with a link, and what the person can do. */
const PROBLEMS: Record<LinkProblem, readonly [string, string]> = {
  not_a_link: ['That is not a link', 'A calendar’s link starts with https:// or webcal://.'],
  not_public: ['We can’t open this address', 'Only calendars on a public website can be followed.'],
  not_a_calendar: ['There is no calendar behind this link', 'It opens a web page. The right link often ends in .ics.'],
  gone: ['There is no calendar behind this link any more', 'Copy the link again where the calendar is now.'],
  not_shared: ['This calendar is not shared by link', 'Switch sharing on first, then copy the link again.'],
  busy: ['This website is too busy right now', 'Try again in a few minutes.'],
  unreachable: ['We can’t reach this website', 'Check the link, or try again in a few minutes.'],
  too_slow: ['This website takes too long to answer', 'Try again in a few minutes.'],
  too_large: ['This calendar is too large', 'We read calendars of up to 5 MB.'],
}

/** What is wrong with this link. Only a calendar app has sharing to switch on: any other website just did not let us in. */
export function problemWords(problem: LinkProblem, link: string): readonly [string, string] {
  const isApp = /^(?:[a-z]+:\/\/)?(?:[\w-]+\.)*(?:google\.com|icloud\.com|outlook\.(?:live|office|office365)\.com|outlook\.cloud\.microsoft)(?:[/:]|$)/iu.test(link.trim())
  if (problem === 'not_shared' && !isApp) return ['This website did not let us in', 'Copy the link again and check that it is complete. If it is, the website may not allow apps like ours.']
  return PROBLEMS[problem]
}

/** When the mistake is this service's own, and says nothing about the link. */
export const OURS = ['Something went wrong on our side', 'It is not your link. Try again in a moment.'] as const

const SHORT_PROBLEMS: Record<UpdateProblem, string> = {
  not_a_link: 'Link not right', not_public: 'Link not right', not_a_calendar: 'No calendar found', gone: 'Link not found', not_shared: 'No longer shared',
  busy: 'Website was busy', unreachable: 'Website not reached', too_slow: 'Website too slow', too_large: 'Calendar too large',
  not_saved: 'Not saved yet',
}

/** "2 added, 1 changed", "Nothing new" or what went wrong. */
export function updateWords(update: Update): string {
  if ('problem' in update) return SHORT_PROBLEMS[update.problem]
  const parts = (['added', 'changed', 'removed'] as const).filter(what => update[what] > 0).map(what => `${update[what]} ${what}`)
  return parts.length === 0 ? 'Nothing new' : parts.join(', ')
}
