/**
 * Time zones as calendar files name them. A stored event names its zone the IANA way (`Europe/Brussels`), so that every
 * app that shows a repeating event keeps its hour when the clocks change. Files also use Outlook's names
 * (`Romance Standard Time`), a path that ends in the name, or a name of their own with its rules written out.
 */
import { findIana } from 'windows-iana'

/** The clocks of a zone, as a file describes them: how far they are ahead of UTC at a time they show, in minutes. */
export type Rules = (local: Local) => number

export interface Local { year: number, month: number, day: number, hour: number, minute: number, second: number }

/**
 * The clocks of each zone that was asked for. They outlive the file, so a file may not make them grow: a zone has one
 * place whatever capitals a file writes it in, and a name that is no zone has none.
 */
const formats = new Map<string, Intl.DateTimeFormat>()

function formatOf(zone: string): Intl.DateTimeFormat | undefined {
  const name = zone.toLowerCase()
  const format = formats.get(name) ?? makeFormat(zone)
  if (format) formats.set(name, format)
  return format
}

function makeFormat(zone: string): Intl.DateTimeFormat | undefined {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
  }
  catch {
    return undefined
  }
}

/**
 * The IANA name for what a file calls a zone, or undefined when the name alone does not say. One of Outlook's names
 * covers several zones: the person's own is taken when it is one of them.
 */
export function zoneNamed(name: string, likely: string): string | undefined {
  const plain = name.trim().replace(/^"|"$/gu, '')
  if (plain === '' || plain.length > 200) return undefined
  if (/^(?:UTC|GMT|Z)$/iu.test(plain)) return 'UTC'
  // A path such as `/example.org/20260101_1/Europe/Brussels`. A bare offset is no zone: it knows no summer time.
  const parts = plain.split('/').filter(part => part !== '')
  for (const count of [parts.length, 3, 2]) {
    const zone = parts.slice(-count).join('/')
    const format = count <= parts.length && /^[A-Za-z]+(?:\/[\w+-]+){1,2}$/u.test(zone) ? formatOf(zone) : undefined
    // Not every app takes `europe/brussels`, so an odd spelling becomes the platform's. A usual one stays as it is,
    // because the platform still gives some zones an old name, such as Kiev for Kyiv.
    if (format) return /^[A-Z][a-z]+(?:[/_][A-Z][a-z]+)+$/u.test(zone) ? zone : format.resolvedOptions().timeZone
  }
  const known: string[] = findIana(plain)
  return known.includes(likely) ? likely : known[0]
}

/** How far the clocks of a zone are ahead of UTC at a moment, in minutes. */
export function offsetAt(at: number, zone: string): number {
  const format = formatOf(zone)
  if (!format) throw new Error('Not a time zone')
  const part = Object.fromEntries(format.formatToParts(at).map(({ type, value }) => [type, Number(value)]))
  const shown = Date.UTC(part.year!, part.month! - 1, part.day, part.hour, part.minute, part.second)
  return Math.round((shown - Math.floor(at / 1000) * 1000) / 60_000)
}

export function utcOf({ year, month, day, hour, minute, second }: Local): number {
  return Date.UTC(year, month - 1, day, hour, minute, second)
}

/** The moment the clocks of a zone show this. A time the clocks skip in spring is read as the hour after it. */
export function momentIn(local: Local, zone: string): number {
  const shown = utcOf(local)
  const near = shown - offsetAt(shown, zone) * 60_000
  const before = shown - offsetAt(near - 3 * 60 * 60_000, zone) * 60_000
  // Where the clocks show a time twice, or never, the offset from before the change counts, as RFC 5545 asks.
  if (offsetAt(before, zone) * 60_000 === shown - before) return before
  const at = shown - offsetAt(near, zone) * 60_000
  return offsetAt(at, zone) * 60_000 === shown - at ? at : before
}

/** A moment written with the offset of the zone, `2027-01-12T17:00:00+01:00`. */
export function written(at: number, zone: string): string {
  const offset = offsetAt(at, zone)
  const two = (value: number) => String(value).padStart(2, '0')
  const ahead = Math.abs(offset)
  const shown = new Date(at + offset * 60_000).toISOString().slice(0, 19)
  return `${shown}${offset < 0 ? '-' : '+'}${two(Math.floor(ahead / 60))}:${two(ahead % 60)}`
}

/**
 * The IANA zone whose clocks agree with rules a file wrote out under a name of its own. The person's own zone is tried
 * first, because many zones share their rules. Compared in each month of a year near the event.
 */
export function zoneLike(rules: Rules, year: number, likely: string): string | undefined {
  const samples = Array.from({ length: 12 }, (_, month) => ({ year, month: month + 1, day: 15, hour: 12, minute: 0, second: 0 }))
  const wanted = samples.map(rules)
  const agrees = (zone: string) => samples.every((local, index) => offsetAt(utcOf(local) - wanted[index]! * 60_000, zone) === wanted[index])
  if (agrees(likely)) return likely
  return Intl.supportedValuesOf('timeZone').find(agrees)
}
