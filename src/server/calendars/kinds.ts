/**
 * The two kinds of document the app works with, from Hypersona's `calendar` package. An event has the fields of an event
 * in an .ics file. A synced calendar is a calendar kept elsewhere, with its link and the person's choices.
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
}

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
  },
}
