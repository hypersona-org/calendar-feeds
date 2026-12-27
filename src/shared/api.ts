/** What the page and the server say to each other, as JSON under `/api`. */

export const COLOURS = ['sun', 'blue', 'orange', 'pink', 'green'] as const
export type Colour = typeof COLOURS[number]

/** Where a calendar comes from. `web` is any other website, such as a school's. */
export type Source = 'google' | 'outlook' | 'apple' | 'web'

export interface Persona {
  id: string
  name: string
  /** False once the person took the access back: its calendars wait until it is connected again. */
  connected: boolean
}

export interface Happening {
  title: string
  /** With its offset. A whole day starts at midnight. */
  start: string
  end?: string
  allDay?: true
}

export type CalendarState =
  | 'following'
  /** The person switched updating off. */
  | 'paused'
  /** The link stopped working and has to be replaced. */
  | 'needs_link'
  /** The persona it goes to is no longer connected. */
  | 'waiting'

export interface Calendar {
  id: string
  name: string
  persona: string
  folder: string
  colour: Colour
  source: Source
  /** The website it comes from, such as `school.example`. The link itself is never sent to the page. */
  site: string
  state: CalendarState
  /** When its events were last known to be up to date. */
  updated?: string
  /** Everything that happens in the coming four weeks, in order. */
  coming: Happening[]
  /** What happens next, also when that is later. */
  next?: Happening
}

/** `GET /api/home`. Answers 401 when nobody is signed in. */
export interface Home {
  personas: Persona[]
  calendars: Calendar[]
}

/** `GET /api/calendars/{id}` */
export interface CalendarDetails extends Calendar {
  events: number
  /** A page where the person can read their events, when Hypersona gives one. */
  open?: string
  /** The latest updates, the newest first. */
  updates: Update[]
}

export type Update = { at: string } & ({ added: number, changed: number, removed: number } | { problem: LinkProblem })

/** Why a link cannot be followed. */
export type LinkProblem =
  | 'not_a_link'
  | 'not_public'
  /** A website answered, but not with a calendar. */
  | 'not_a_calendar'
  | 'gone'
  | 'not_shared'
  | 'busy'
  | 'unreachable'
  | 'too_slow'
  | 'too_large'

/** `POST /api/look`: what a link holds, before anything is kept. */
export interface LookAt {
  link: string
  /** Where the person is, by its IANA name: a calendar can leave out in which time zone it is. */
  timeZone: string
}

export type Look = { found: Found } | { problem: LinkProblem }

export interface Found {
  name?: string
  source: Source
  site: string
  events: number
  /** The start of the last event, or absent when some repeat without end. */
  until?: string
  next: Happening[]
}

/** `GET /api/personas/{id}/folders` */
export interface Folder { id: string, name: string }

/** `POST /api/calendars` */
export interface NewCalendar {
  link: string
  name: string
  persona: string
  /** A folder that exists, or the name of a new one. */
  folder: { id: string } | { name: string }
  colour: Colour
  timeZone: string
}

/** Stands for the Belgian public holidays, which this service knows itself. */
export const HOLIDAYS_LINK = 'holidays:be'
