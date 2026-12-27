/** The lines of a calendar file (RFC 5545, 3.1), sorted into its events and its time zones. */

/** One BEGIN to END block, with its own lines by property name. Blocks inside it, such as an alarm, are left out. */
export type Block = Map<string, string[]>

export interface Blocks {
  /** The lines of the calendar itself, such as its name. */
  calendar: Block
  events: Block[]
  /** Events that begin and never end. */
  unfinished: number
  /** Each time zone the file wrote out, as text. */
  zones: string[]
}

export type CalendarProblem = 'not_a_calendar' | 'incomplete' | 'too_large'

export class CalendarError extends Error {
  readonly code: CalendarProblem

  constructor(code: CalendarProblem) {
    super(code)
    this.name = 'CalendarError'
    this.code = code
  }
}

/** Longer lines are cut: no field an event keeps comes near it. */
const LONGEST_LINE = 100_000
/** A property that repeats, such as a cancelled time, is read this many times for one event. */
const MOST_REPEATS = 1_000
const LONGEST_ZONE = 200
/** Blocks inside each other. A calendar needs three: an alarm in an event in the calendar. */
const DEEPEST = 10
/** A file with more events is refused whole. Reading a part would make the rest look deleted. */
const MOST_EVENTS = 20_000

/**
 * Reads the file in one pass. A file that is no calendar is refused, and so is one that stops before its end: the
 * events it lacks would look as if someone deleted them.
 */
export function blocksOf(text: string): Blocks {
  const found: Blocks = { calendar: new Map(), events: [], unfinished: 0, zones: [] }
  const open: string[] = []
  let event: Block | undefined
  let zone: string[] | undefined
  let started = false
  let ended = false

  for (const line of unfolded(text)) {
    const [, name = '', rest = ''] = /^([\w-]+)([:;].*)?$/su.exec(line) ?? []
    const property = name.toUpperCase()
    const inside = property === 'BEGIN' || property === 'END' ? rest.slice(1).trim().toUpperCase() : ''
    if (!started) {
      if (property !== 'BEGIN' || inside !== 'VCALENDAR') throw new CalendarError('not_a_calendar')
      started = true
    }
    if (property === 'BEGIN') {
      if (open.length === DEEPEST) throw new CalendarError('not_a_calendar')
      open.push(inside)
      if (inside === 'VCALENDAR') ended = false
      if (inside === 'VEVENT') {
        if (event) found.unfinished++
        event = new Map()
      }
      if (inside === 'VTIMEZONE') zone = []
    }
    const within = open.at(-1)
    if (zone && zone.length < LONGEST_ZONE) zone.push(line)
    if (property === 'END') {
      // An END that closes nothing is skipped; one that closes an outer block closes those inside it too.
      const from = open.lastIndexOf(inside)
      if (from >= 0) open.length = from
      if (inside === 'VCALENDAR') ended = true
      if (inside === 'VEVENT' && event) {
        if (found.events.length === MOST_EVENTS) throw new CalendarError('too_large')
        found.events.push(event)
        event = undefined
      }
      if (event && !open.includes('VEVENT')) {
        found.unfinished++
        event = undefined
      }
      if (inside === 'VTIMEZONE' && zone) {
        if (zone.length < LONGEST_ZONE) found.zones.push(zone.join('\r\n'))
        zone = undefined
      }
    }
    else if (property !== 'BEGIN' && property !== '') {
      if (within === 'VEVENT' && event) keep(event, property, line)
      if (within === 'VCALENDAR') keep(found.calendar, property, line)
    }
  }
  if (!started) throw new CalendarError('not_a_calendar')
  if (!ended) throw new CalendarError('incomplete')
  return found
}

function keep(block: Block, property: string, line: string): void {
  const lines = block.get(property)
  if (!lines) block.set(property, [line])
  else if (lines.length < MOST_REPEATS) lines.push(line)
}

/** Each line that is not empty, with the lines it was folded over put back together. */
function* unfolded(text: string): Generator<string> {
  let line = ''
  let at = text.startsWith('\uFEFF') ? 1 : 0
  while (at < text.length) {
    let end = at
    while (end < text.length && text[end] !== '\n' && text[end] !== '\r') end++
    const part = text.slice(at, end)
    if (part.startsWith(' ') || part.startsWith('\t')) {
      if (line.length < LONGEST_LINE) line += part.slice(1)
    }
    else {
      if (line.trim() !== '') yield line.slice(0, LONGEST_LINE)
      line = part
    }
    at = text[end] === '\r' && text[end + 1] === '\n' ? end + 2 : end + 1
  }
  if (line.trim() !== '') yield line.slice(0, LONGEST_LINE)
}
