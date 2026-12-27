/**
 * Reads a calendar file (iCalendar, RFC 5545) into events as Hypersona keeps them. Anyone can write such a file, so
 * nothing in it is trusted: what cannot be read is counted and skipped, and every part has a limit.
 *
 * A repeating event is one event with its rule. A time of it that was cancelled or moved is in its `exceptions`, by the
 * start it had, and a moved time is an event of its own, which names that start in `occurrence`.
 */
import ICAL from 'ical.js'
import { blocksOf, CalendarError, type Block } from './lines.ts'
import { plainText, webAddress } from './text.ts'
import { momentIn, utcOf, written, zoneLike, zoneNamed, type Local, type Rules } from './zones.ts'

export { CalendarError }

export interface CalendarEvent {
  /** Names the event within its calendar, the same at every reading. */
  key: string
  /** The event's own name in the calendar. The times of one series share it. */
  uid?: string
  /** The start this time of a series had, when it stands on its own because it was moved or added. */
  occurrence?: string
  summary: string
  start: string
  end?: string
  allDay?: true
  timeZone: string
  recurrence?: string
  exceptions?: string[]
  location?: string
  description?: string
  url?: string
}

export interface Reading {
  /** What the calendar calls itself. */
  name?: string
  /** What happens next comes first, then what is over, the latest first. */
  events: CalendarEvent[]
  /** Events that never end in the file, or have no start that can be read. */
  unreadable: number
  /** The names of those events. Of one without a name nobody can say which it is. */
  unreadableNames: string[]
  /** Events that did not fit under `most`. */
  leftOut: number
  /** Coming events that begin at this moment or later did not all fit. */
  fullFrom?: string
}

export interface Options {
  /** The person's time zone, by its IANA name: for whole days, and for times that name no zone. */
  timeZone: string
  now: Date
  /** What ended before this is left out. */
  from: Date
  most: number
}

/** A time in the file: a moment, or a whole day. */
interface Time { local: Local, zone: string | undefined, day: boolean }

/** An event while its series is put together. */
interface Draft {
  uid: string | undefined
  start: Time
  /** The zone the event is planned in. */
  zone: string
  at: number
  ends: number | undefined
  /** The start it had, when it is one time of a series. */
  replaces: Time | undefined
  cancelled: boolean
  sequence: number
  rule: string | undefined
  block: Block
}

const DAY = 24 * 60 * 60_000
const LONGEST = { summary: 500, location: 1_000, description: 10_000, uid: 1_000, rule: 1_000 }
const MOST_EXCEPTIONS = 1_000
/** Times of all events together. A file that names more takes too long to work out, and is refused whole. */
const MOST_TIMES = 50_000

export function readCalendar(text: string, options: Options): Reading {
  const { calendar, events, unfinished, zones } = blocksOf(text)
  const named = first(calendar, 'X-WR-TIMEZONE')
  const said = named === undefined ? undefined : zoneNamed(named, options.timeZone)
  // Many calendars say UTC when nobody chose a zone.
  const home = said === undefined || said === 'UTC' ? options.timeZone : said
  const context: Context = { ...options, home, zoneOf: zoneFinder(zones, home, options), times: 0 }

  const unreadable: Block[] = []
  const drafts: Draft[] = []
  for (const block of events) {
    const draft = draftOf(block, context)
    if (draft) drafts.push(draft)
    else unreadable.push(block)
  }

  const found = [...seriesOf(drafts).values()].flatMap(series => eventsOf(series, context))
  const now = options.now.getTime()
  const kept = [...new Map(found.map(item => [item.event.key, item])).values()].sort(inOrder(now))
  const next = kept[options.most]
  const name = plainText(first(calendar, 'X-WR-CALNAME') ?? first(calendar, 'NAME') ?? '', 200)
  return {
    ...(name === undefined ? {} : { name }),
    events: kept.slice(0, options.most).map(item => item.event),
    unreadable: unfinished + unreadable.length,
    unreadableNames: unreadable.flatMap(block => uidOf(block) ?? []),
    leftOut: Math.max(0, kept.length - options.most),
    ...(next !== undefined && next.over > now ? { fullFrom: next.event.start } : {}),
  }
}

interface Context extends Options {
  /** The zone the calendar says it is in, else the person's. */
  home: string
  zoneOf: (name: string) => string
  /** How many times were read so far. */
  times: number
}

interface Found {
  event: CalendarEvent
  at: number
  /** When it is over. A repeating event without an end is never over. */
  over: number
}

function inOrder(now: number): (a: Found, b: Found) => number {
  return (a, b) => {
    const over = Number(a.over <= now) - Number(b.over <= now)
    if (over !== 0) return over
    return a.over <= now ? b.at - a.at : a.at - b.at
  }
}

// Reading one event

/** The parsed parameters and values of a property's line, or undefined when it cannot be read. */
function parsed(line: string | undefined): { parameters: Record<string, unknown>, type: string, values: unknown[] } | undefined {
  if (line === undefined) return undefined
  try {
    const [, parameters, type, ...values] = ICAL.parse.property(line) as [string, Record<string, unknown>, string, ...unknown[]]
    return { parameters, type, values }
  }
  catch {
    return undefined
  }
}

function first(block: Block, property: string): string | undefined {
  const value = parsed(block.get(property)?.[0])?.values[0]
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

function uidOf(block: Block): string | undefined {
  return first(block, 'UID')?.slice(0, LONGEST.uid)
}

/** Every time a property names. One of its values can be a period, of which the start is taken. */
function timesOf(block: Block, property: string, context: Context): Time[] {
  const times: Time[] = []
  for (const line of block.get(property) ?? []) {
    const found = parsed(line)
    const zone = found?.parameters['tzid']
    for (const value of found?.values ?? []) {
      const time = timeOf(Array.isArray(value) ? value[0] : value, typeof zone === 'string' ? zone : undefined, context)
      if (++context.times > MOST_TIMES) throw new CalendarError('too_large')
      if (time) times.push(time)
      if (times.length >= MOST_EXCEPTIONS) return times
    }
  }
  return times
}

function timeOf(value: unknown, zone: string | undefined, context: Context): Time | undefined {
  const match = typeof value === 'string' ? /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d):(\d\d)?(Z?))?$/u.exec(value) : null
  if (!match) return undefined
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(part => Number(part ?? 0)) as [number, number, number, number, number, number]
  const local = { year, month, day, hour, minute, second }
  // A day such as 31 February is no day.
  const at = new Date(utcOf(local))
  if (year < 1900 || year > 2200 || at.getUTCMonth() !== month - 1 || at.getUTCDate() !== day || at.getUTCHours() !== hour) return undefined
  const isDay = match[4] === undefined
  return { local, day: isDay, zone: isDay ? undefined : match[7] === 'Z' ? 'UTC' : zone === undefined ? undefined : context.zoneOf(zone) }
}

/** The moment of a time. A whole day begins at midnight where the person is. */
function momentOf(time: Time, context: Context): number {
  return momentIn(time.local, time.day ? context.timeZone : time.zone ?? context.home)
}

function draftOf(block: Block, context: Context): Draft | undefined {
  const [start] = timesOf(block, 'DTSTART', context)
  if (!start) return undefined
  const [replaces] = timesOf(block, 'RECURRENCE-ID', context)
  const rule = replaces ? undefined : ruleOf(block.get('RRULE')?.[0])
  // A time written in UTC happens at a place too: once, it is shown in the calendar's zone. A rule counts in its own.
  const zone = start.day ? context.timeZone : start.zone === undefined || (start.zone === 'UTC' && rule === undefined) ? context.home : start.zone
  const at = momentOf(start, context)
  return {
    uid: uidOf(block),
    start,
    zone,
    at,
    ends: endOf(block, start, at, context),
    replaces,
    cancelled: first(block, 'STATUS')?.toUpperCase() === 'CANCELLED',
    sequence: Number(parsed(block.get('SEQUENCE')?.[0])?.values[0]) || 0,
    rule,
    block,
  }
}

function endOf(block: Block, start: Time, at: number, context: Context): number | undefined {
  const [end] = timesOf(block, 'DTEND', context)
  const written = end?.day === start.day ? momentOf(end, context) : undefined
  const length = lengthOf(block)
  if (start.day) {
    if (written !== undefined && written > at) return written
    return dayAfter(start, Math.max(1, Math.round(length / DAY)), context)
  }
  const ends = written ?? at + length
  return ends > at ? ends : undefined
}

function dayAfter({ local }: Time, days: number, context: Context): number {
  const day = new Date(utcOf(local) + days * DAY)
  return momentIn({ year: day.getUTCFullYear(), month: day.getUTCMonth() + 1, day: day.getUTCDate(), hour: 0, minute: 0, second: 0 }, context.timeZone)
}

/** The length a DURATION gives, in milliseconds, and 0 without one. */
function lengthOf(block: Block): number {
  const value = first(block, 'DURATION')
  if (value === undefined) return 0
  try {
    const length = ICAL.Duration.fromString(value).toSeconds() * 1000
    return length > 0 && length < 366 * DAY ? length : 0
  }
  catch {
    return 0
  }
}

/** The rule as the file wrote it, when it is one a calendar shows: it repeats by the day or slower. */
function ruleOf(line: string | undefined): string | undefined {
  const rule = line?.slice(line.indexOf(':') + 1).trim().replace(/;$/u, '').toUpperCase()
  if (rule === undefined || rule.length > LONGEST.rule || !/^[A-Z0-9=;,+-]+$/u.test(rule)) return undefined
  if (!/^(?:DAILY|WEEKLY|MONTHLY|YEARLY)$/u.test(partsOf(rule)?.get('FREQ') ?? '')) return undefined
  return parsed(`RRULE:${rule}`) ? rule : undefined
}

/** The parts of a rule by name, or undefined when one is not a name and a value, or is there twice. */
function partsOf(rule: string): Map<string, string> | undefined {
  const parts = new Map<string, string>()
  for (const part of rule.split(';')) {
    const [name, value, more] = part.split('=')
    if (!name || !value || more !== undefined || parts.has(name)) return undefined
    parts.set(name, value)
  }
  return parts
}

// Putting the times of a series together

/** The drafts of one event: itself, and its times that were moved or cancelled. */
interface Series { name: string, main: Draft | undefined, times: Draft[] }

function seriesOf(drafts: Draft[]): Map<string, Series> {
  const all = new Map<string, Series>()
  const latest = new Map<string, number>()
  const of = (key: string): Series => {
    const series = all.get(key) ?? { name: key, main: undefined, times: [] }
    all.set(key, series)
    return series
  }
  // Without a UID an event is known by its words and its start.
  const named = drafts.map(draft => ({ draft, uid: draft.uid ?? `${(first(draft.block, 'SUMMARY') ?? '').slice(0, 200)} ${new Date(draft.at).toISOString()}` }))
  for (const { draft, uid } of named) {
    if (!draft.replaces) latest.set(uid, Math.max(draft.sequence, latest.get(uid) ?? 0))
  }
  for (const { draft, uid } of named) {
    if (draft.replaces) {
      of(uid).times.push(draft)
      continue
    }
    // Only the latest version of an event counts, wherever it is in the file.
    if (draft.sequence < latest.get(uid)!) continue
    const series = of(uid)
    // Some files give every event the same UID: those stay events of their own.
    if (!series.main || draft.at === series.main.at) series.main = draft
    else of(`${uid} at ${new Date(draft.at).toISOString()}`).main = draft
  }
  return all
}

function eventsOf({ name, main, times }: Series, context: Context): Found[] {
  const latest = latestVersions(times, context)
  const own = latest.filter(({ draft }) => !draft.cancelled).map(({ draft, had }) => foundOf(draft, wordsOf(draft.block), name, had))
  if (!main || main.cancelled) return kept(main ? [] : own, context)

  const replaced = latest.map(({ had }) => had)
  const skipped = new Set([...timesOf(main.block, 'EXDATE', context).map(time => startOn(time, main, context)), ...replaced])
  // One event can have a thousand added times, so its words are read once for all of them.
  const words = wordsOf(main.block)
  const endFrom = (time: Time, at: number): number | undefined => {
    if (main.ends === undefined) return undefined
    const length = main.ends - main.at
    return main.start.day ? dayAfter(time, Math.round(length / DAY), context) : at + length
  }
  const added = timesOf(main.block, 'RDATE', context)
    .map(time => ({ time, at: startOn(time, main, context) }))
    .filter(({ at }) => at !== main.at && !skipped.has(at))
    .map(({ time, at }) => foundOf({ ...main, at, rule: undefined, ends: endFrom(time, at) }, words, name, at))

  // An event that happens once, and that time was cancelled or moved, is gone itself.
  if (main.rule === undefined && skipped.has(main.at)) return kept([...added, ...own], context)
  const exceptions = main.rule === undefined ? [] : [...skipped].sort((a, b) => a - b).slice(-MOST_EXCEPTIONS)
  return kept([foundOf(main, words, name, undefined, exceptions), ...added, ...own], context)
}

/** Each moved or cancelled time once, by the start it had. */
function latestVersions(times: Draft[], context: Context): { draft: Draft, had: number }[] {
  const latest = new Map<number, Draft>()
  for (const draft of times) {
    const had = momentOf(draft.replaces!, context)
    const before = latest.get(had)
    if (!before || draft.sequence >= before.sequence) latest.set(had, draft)
  }
  return [...latest].map(([had, draft]) => ({ draft, had }))
}

/** The start of the series on the day or moment a time names: some files name only the day of a time with an hour. */
function startOn(time: Time, main: Draft, context: Context): number {
  if (time.day === main.start.day) return momentOf(time, context)
  const { year, month, day } = time.local
  return main.start.day
    ? momentIn({ year, month, day, hour: 0, minute: 0, second: 0 }, context.timeZone)
    : momentIn({ ...main.start.local, year, month, day }, main.start.zone ?? context.home)
}

function kept(found: Found[], context: Context): Found[] {
  const from = context.from.getTime()
  return found.filter(({ over }) => over > from)
}

/** With only these parts a rule is sure to end by its count: it has a time in each of its weeks, or on one day in seven. */
const COUNTED = new Set(['FREQ', 'COUNT', 'INTERVAL', 'BYDAY', 'WKST'])

/** A moment after the last time of a rule, close enough to know that it is long over. */
function lastOf(rule: string, at: number): number {
  const parts = partsOf(rule)
  const [, year, month, day] = /^(\d{4})(\d\d)(\d\d)/u.exec(parts?.get('UNTIL') ?? '') ?? []
  if (year !== undefined) return Date.UTC(Number(year), Number(month) - 1, Number(day)) + 2 * DAY
  const count = Number(parts?.get('COUNT'))
  const counted = parts && /^(?:DAILY|WEEKLY)$/u.test(parts.get('FREQ') ?? '') && [...parts.keys()].every(name => COUNTED.has(name))
  if (counted && count > 0) return at + (count * Math.max(1, Number(parts.get('INTERVAL') ?? 1)) + 1) * 7 * DAY
  return Number.POSITIVE_INFINITY
}

type Words = Pick<CalendarEvent, 'summary' | 'location' | 'description' | 'url'>

function wordsOf(block: Block): Words {
  const word = (property: string, longest: number) => plainText(first(block, property) ?? '', longest)
  const location = word('LOCATION', LONGEST.location)
  const description = word('DESCRIPTION', LONGEST.description)
  const url = webAddress(first(block, 'URL') ?? '')
  return {
    summary: word('SUMMARY', LONGEST.summary) ?? 'Untitled event',
    ...(location === undefined ? {} : { location }),
    ...(description === undefined ? {} : { description }),
    ...(url === undefined ? {} : { url }),
  }
}

function foundOf(draft: Draft, words: Words, name: string, had?: number, exceptions: number[] = []): Found {
  const { zone, at, ends, rule, uid } = draft
  const event: CalendarEvent = {
    // The moment in UTC, not as it is written: that changes with the person's time zone.
    key: had === undefined ? name : `${name} ${new Date(had).toISOString()}`,
    ...(uid === undefined ? {} : { uid }),
    ...(had === undefined ? {} : { occurrence: written(had, zone) }),
    ...words,
    start: written(at, zone),
    ...(ends === undefined ? {} : { end: written(ends, zone) }),
    ...(draft.start.day ? { allDay: true as const } : {}),
    timeZone: zone,
    ...(rule === undefined ? {} : { recurrence: rule }),
    ...(exceptions.length === 0 ? {} : { exceptions: exceptions.map(moment => written(moment, zone)) }),
  }
  const length = (ends ?? at) - at
  return { event, at, over: (rule === undefined ? at : lastOf(rule, at)) + length }
}

// Time zones the file wrote out

/** Finds the IANA zone for each name a file uses: by the name, else by the rules the file gives for it. */
function zoneFinder(zones: string[], home: string, { timeZone, now }: Options): (name: string) => string {
  const written = new Map<string, ICAL.Timezone>()
  for (const text of zones.slice(0, 50)) {
    const zone = writtenZone(text)
    if (zone) written.set(zone.tzid, zone)
  }
  // Comparing the clocks of a written zone with those of every other zone is slow, so it is done once for each.
  const alike = new Map<string, string | undefined>()
  const like = (name: string): string | undefined => {
    const zone = written.get(name)
    if (zone && !alike.has(name)) alike.set(name, zoneLike(rulesOf(zone), now.getUTCFullYear(), timeZone))
    return alike.get(name)
  }
  const known = new Map<string, string>()
  return (name) => {
    const zone = known.get(name) ?? zoneNamed(name, timeZone) ?? like(name) ?? home
    if (known.size < 100) known.set(name, zone)
    return zone
  }
}

const MOST_RULES = 20
/** The clocks of today are all that is asked for, so older rules begin here. This year has a 29 February. */
const RULES_FROM = 1972

/**
 * A zone the file wrote out, or undefined when its rules cannot be followed. The rules are looked at after the text was
 * parsed, because the parser reads some text in ways a pattern would miss.
 */
function writtenZone(text: string): ICAL.Timezone | undefined {
  try {
    const zone = ICAL.Component.fromString(text)
    const ruled = zone.getAllSubcomponents().filter(part => part.hasProperty('rrule'))
    if (ruled.length > MOST_RULES || !ruled.every(startLater)) return undefined
    return new ICAL.Timezone(zone)
  }
  catch {
    return undefined
  }
}

/**
 * Lets the yearly rule of a part begin in 1972 at the earliest: every change of the clocks since its start is worked out,
 * and files begin in 1601 or in the year 1. Says whether the rule can be followed.
 */
function startLater(part: ICAL.Component): boolean {
  const start = part.getFirstPropertyValue('dtstart')
  const rule = part.getFirstPropertyValue('rrule')
  if (!(start instanceof ICAL.Time) || !(rule instanceof ICAL.Recur) || !isYearly(rule)) return false
  if (rule.until && rule.until.year < RULES_FROM) part.removeAllProperties('rrule')
  else if (start.year < RULES_FROM) start.year = RULES_FROM
  return true
}

/** Only rules such as "the last Sunday of March" are followed: any other could name more changes than can be counted. */
function isYearly({ freq, interval, count, parts }: ICAL.Recur): boolean {
  const { BYMONTH: months, BYDAY: days, ...others } = parts as Record<string, unknown[] | undefined>
  return freq === 'YEARLY' && interval === 1 && !count && Object.keys(others).length === 0
    && months?.length === 1 && days?.length === 1 && /^[+-]?[1-5][A-Z]{2}$/u.test(String(days[0]))
}

function rulesOf(zone: ICAL.Timezone): Rules {
  return local => Math.round(zone.utcOffset(new ICAL.Time({ ...local, isDate: false }, ICAL.Timezone.localTimezone)) / 60)
}
