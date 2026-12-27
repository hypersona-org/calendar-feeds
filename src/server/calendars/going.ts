/**
 * How a synced calendar is going, as its own document in the person's Hypersona says it. Any app can write there, so
 * whatever this app can't read counts as absent, and so does what says that it lies in the future.
 */
import { createHash } from 'node:crypto'
import type { LinkProblem, Update, UpdateProblem } from '../../shared/api.ts'
import { zoneNamed } from '../calendar/zones.ts'
import type { Version } from '../link/open.ts'
import type { CalendarUpdate, ProblemName, SyncedCalendarData } from './kinds.ts'

const HOUR = 60 * 60_000
const DAY = 24 * HOUR
/** After this long without a calendar behind it, a link is no longer tried. */
const PATIENCE = 14 * DAY
/** Updates that are kept. */
const HISTORY = 10

const PROBLEM_NAMES: Record<UpdateProblem, ProblemName> = {
  not_a_link: 'WrongLink', not_public: 'WrongLink', not_a_calendar: 'NoCalendar', gone: 'Gone', not_shared: 'NotShared', busy: 'Busy',
  unreachable: 'Unreachable', too_slow: 'TooSlow', too_large: 'TooLarge', not_saved: 'NotSaved',
}
const PROBLEMS = {
  WrongLink: 'not_a_link', NoCalendar: 'not_a_calendar', Gone: 'gone', NotShared: 'not_shared', Busy: 'busy',
  Unreachable: 'unreachable', TooSlow: 'too_slow', TooLarge: 'too_large', NotSaved: 'not_saved', OtherProblem: 'unreachable',
} as const satisfies Record<ProblemName, UpdateProblem>
/** What a website says when the link itself is wrong. A website that is only down says none of these. */
const WRONG_LINK = new Set<UpdateProblem>(['not_a_link', 'not_public', 'not_a_calendar', 'gone', 'not_shared', 'too_large'] satisfies LinkProblem[])

type Going = Pick<SyncedCalendarData, 'updates'>

/** The latest updates that changed something, began to fail or worked again, the newest first. */
export function historyOf({ updates = [] }: Going, now: number): Update[] {
  return newestFirst(updates, now).map(({ at, added = 0, changed = 0, removed = 0, problem }) => ({
    at: new Date(at).toISOString(),
    ...(problem === undefined ? { added, changed, removed } : { problem: PROBLEMS[problem] }),
  }))
}

/** How many events the calendar had when it last worked. */
export function totalOf({ updates = [] }: Going, now: number): number {
  return newestFirst(updates, now).find(({ total }) => total !== undefined)?.total ?? 0
}

/** What fails since when, or undefined when the latest update worked. */
export function failureOf(going: Going, now: number): { problem: UpdateProblem, since: number } | undefined {
  const [latest] = historyOf(going, now)
  return latest && 'problem' in latest ? { problem: latest.problem, since: Date.parse(latest.at) } : undefined
}

/** The updates with one more that worked. */
export function withSuccess({ updates = [] }: Going, now: number, told: { added: number, changed: number, removed: number, total: number }): CalendarUpdate[] {
  return newestFirst([{ at: new Date(now).toISOString(), ...told }, ...updates], now)
}

/** The updates with one more that failed. What already failed goes on failing since the same moment. */
export function withFailure(going: Going, now: number, problem: UpdateProblem): CalendarUpdate[] {
  const since = failureOf(going, now)?.since
  return newestFirst([{ at: new Date(since ?? now).toISOString(), problem: PROBLEM_NAMES[problem] }, ...withoutFailure(going, now)], now)
}

/** The updates until the calendar began to fail. */
export function withoutFailure(going: Going, now: number): CalendarUpdate[] {
  const updates = newestFirst(going.updates ?? [], now)
  return failureOf(going, now) ? updates.slice(1) : updates
}

export function isSame(one: UpdateProblem, other: UpdateProblem): boolean {
  return PROBLEM_NAMES[one] === PROBLEM_NAMES[other]
}

function newestFirst(updates: CalendarUpdate[], now: number): CalendarUpdate[] {
  return updates.filter(({ at }) => Date.parse(at) <= now).toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, HISTORY)
}

// When to try again, and when to stop

/** Whether the person has to replace the link: it was wrong for a day, or nothing came from it for two weeks. */
export function needsLink(going: Going, now: number): boolean {
  const failure = failureOf(going, now)
  if (failure === undefined || failure.problem === 'not_saved') return false
  return now - failure.since >= (WRONG_LINK.has(failure.problem) ? DAY : PATIENCE)
}

/** Whether nothing came from the link for so long that it is no longer tried. */
export function isGivenUp(going: Going, now: number): boolean {
  const failure = failureOf(going, now)
  return failure !== undefined && failure.problem !== 'not_saved' && now - failure.since >= PATIENCE
}

/**
 * Whether to try a calendar now, when the last round of updates was at `before`. One that fails is tried again after an
 * hour, two hours more, four, up to a day.
 */
export function isTime(going: Going, before: number | undefined, now: number): boolean {
  const failure = failureOf(going, now)
  if (failure === undefined || before === undefined) return true
  return !isGivenUp(going, now) && triesIn(now - failure.since) > triesIn(before - failure.since)
}

function triesIn(milliseconds: number): number {
  // The hourly round can come some minutes early, and a try that is due then does not wait for the next.
  const hours = Math.max(0, (milliseconds + 10 * 60_000) / HOUR)
  return hours < 31 ? Math.floor(Math.log2(hours + 1)) : 5 + Math.floor((hours - 31) / 24)
}

/** When to try again what failed so many times before: after an hour, two hours, four, up to a day. */
export function later(now: number, failures: number): number {
  return now + Math.min(HOUR * 2 ** failures, DAY)
}

// The sync token

/** What this app notes when it read a calendar. It counts only for the link that was read. */
export interface Note {
  /** What the calendar said, as a hash. */
  digest: string
  at: number
  /** When the calendar began to miss most of its events. */
  doubtful?: number | undefined
  /** What the website called this version of it. */
  version?: Version | undefined
}

/** Stands in the place of a sync token once the person removes a calendar with its events, until all of them are gone. */
export const REMOVING = 'removing'

export function tokenOf(link: string, { digest, at, doubtful, version }: Note): string {
  return JSON.stringify([hash(link), digest, at, doubtful ?? null, version?.host ?? null, version?.tag ?? null])
}

/** The note about a link, `other` when it was about another link, or undefined when there is none. */
export function noteOf({ link, syncToken }: Pick<SyncedCalendarData, 'link' | 'syncToken'>, now: number): Note | 'other' | undefined {
  const [about, digest, at, doubtful, host, tag] = parsed(syncToken)
  if (typeof about !== 'string' || typeof digest !== 'string' || typeof at !== 'number' || at > now) return undefined
  if (about !== hash(link)) return 'other'
  return {
    digest, at,
    ...(typeof doubtful === 'number' && doubtful <= now ? { doubtful } : {}),
    ...(typeof host === 'string' && typeof tag === 'string' && /^[\x20-\x7e]{1,200}$/u.test(tag) ? { version: { host, tag } } : {}),
  }
}

function parsed(token: string | undefined): unknown[] {
  try {
    const said = JSON.parse(token ?? '[]') as unknown
    return Array.isArray(said) ? said : []
  }
  catch {
    return []
  }
}

export function hash(text: string): string {
  return createHash('sha256').update(text).digest('base64url').slice(0, 22)
}

export function zoneOf({ timeZone }: Pick<SyncedCalendarData, 'timeZone'>): string {
  return zoneNamed(timeZone ?? 'UTC', 'UTC') ?? 'UTC'
}
