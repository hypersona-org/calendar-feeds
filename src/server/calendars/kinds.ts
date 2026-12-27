/**
 * The two kinds of document the app works with, from Hypersona's `calendar` package. An event has the fields of an event
 * in an .ics file. A synced calendar is a calendar kept elsewhere, with its link, the person's choices and how it is
 * going. So everything about a calendar is in the person's Hypersona, and nothing of it has to be kept here.
 */
import type { ShapeBinding } from '@hypersona-org/sdk'

export interface EventData {
  summary: string
  start: string
  end?: string
  allDay?: boolean
  timeZone?: string
  recurrence?: string
  exceptions?: string[]
  location?: string
  description?: string
  url?: string
  uid?: string
  /** The start this time of a series had, when it was moved. */
  originalStart?: string
  /** The synced calendar it belongs to. */
  calendar?: string
  // Not read from a calendar, and kept when an app added them.
  attendee?: string[]
  organizer?: string
}

export interface SyncedCalendarData {
  name: string
  link: string
  folder: string
  color?: string
  paused?: boolean
  /** The time zone of the person who follows it. */
  timeZone?: string
  /** The events that come next. */
  upcoming?: string[]
  /** The latest updates that changed something, began to fail or worked again, in no particular order. */
  updates?: CalendarUpdate[]
  /** What this app noted when it last read the calendar. */
  syncToken?: string
}

export interface CalendarUpdate {
  at: string
  added?: number
  changed?: number
  removed?: number
  /** How many events the calendar had after it. */
  total?: number
  problem?: ProblemName
}

/** What went wrong with an update, by the names Hypersona has for it. */
export type ProblemName = 'WrongLink' | 'NoCalendar' | 'Gone' | 'NotShared' | 'Busy' | 'Unreachable' | 'TooSlow' | 'TooLarge' | 'NotSaved' | 'OtherProblem'
const PROBLEM_NAMES: ProblemName[] = ['WrongLink', 'NoCalendar', 'Gone', 'NotShared', 'Busy', 'Unreachable', 'TooSlow', 'TooLarge', 'NotSaved', 'OtherProblem']

const PACKAGE = { slug: 'calendar', version: '1.2.0' }
const ICAL = 'http://www.w3.org/2002/12/cal/ical#'
const OWN = 'https://hypersona.org/ns/calendar#'

export const EVENT: ShapeBinding<EventData> = {
  package: PACKAGE,
  name: 'Event',
  iri: 'https://hypersona.org/shapehub/calendar@1.2.0#Event',
  targetClass: `${ICAL}Vevent`,
  properties: {
    summary: { iri: `${ICAL}summary`, kind: 'string', required: true, minLength: 1 },
    start: { iri: `${ICAL}dtstart`, kind: 'dateTime', required: true },
    end: { iri: `${ICAL}dtend`, kind: 'dateTime', required: false },
    allDay: { iri: `${OWN}allDay`, kind: 'boolean', required: false },
    timeZone: { iri: `${OWN}timeZone`, kind: 'string', required: false, minLength: 1 },
    recurrence: { iri: `${ICAL}rrule`, kind: 'string', required: false },
    exceptions: { iri: `${ICAL}exdate`, kind: 'dateTime', required: false, many: true },
    location: { iri: `${ICAL}location`, kind: 'string', required: false },
    description: { iri: `${ICAL}description`, kind: 'string', required: false },
    url: { iri: `${ICAL}url`, kind: 'iri', required: false },
    uid: { iri: `${ICAL}uid`, kind: 'string', required: false },
    originalStart: { iri: `${ICAL}recurrenceId`, kind: 'dateTime', required: false },
    calendar: { iri: `${OWN}syncedCalendar`, kind: 'iri', required: false },
    attendee: { iri: `${ICAL}attendee`, kind: 'iri', required: false, many: true },
    organizer: { iri: `${ICAL}organizer`, kind: 'iri', required: false },
  },
}

export const SYNCED_CALENDAR: ShapeBinding<SyncedCalendarData> = {
  package: PACKAGE,
  name: 'SyncedCalendar',
  iri: 'https://hypersona.org/shapehub/calendar@1.2.0#SyncedCalendar',
  targetClass: `${OWN}SyncedCalendar`,
  properties: {
    name: { iri: 'https://schema.org/name', kind: 'string', required: true, minLength: 1 },
    link: { iri: `${OWN}link`, kind: 'iri', required: true },
    folder: { iri: `${OWN}folder`, kind: 'iri', required: true },
    color: { iri: `${OWN}color`, kind: 'string', required: false, minLength: 1 },
    paused: { iri: `${OWN}paused`, kind: 'boolean', required: false },
    timeZone: { iri: `${OWN}timeZone`, kind: 'string', required: false, minLength: 1 },
    upcoming: { iri: `${OWN}upcoming`, kind: 'iri', required: false, many: true },
    updates: {
      iri: `${OWN}update`,
      kind: 'node',
      required: false,
      many: true,
      node: { name: 'CalendarUpdate', targetClass: `${OWN}CalendarUpdate` },
      properties: {
        at: { iri: `${OWN}at`, kind: 'dateTime', required: true },
        added: { iri: `${OWN}added`, kind: 'integer', required: false },
        changed: { iri: `${OWN}changed`, kind: 'integer', required: false },
        removed: { iri: `${OWN}removed`, kind: 'integer', required: false },
        total: { iri: `${OWN}total`, kind: 'integer', required: false },
        problem: { iri: `${OWN}problem`, kind: 'enum', required: false, values: Object.fromEntries(PROBLEM_NAMES.map(name => [name, `${OWN}${name}`])) },
      },
    },
    syncToken: { iri: `${OWN}syncToken`, kind: 'string', required: false, minLength: 1 },
  },
}
