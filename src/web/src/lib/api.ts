import type { CalendarChange, CalendarDetails, Folder, Home, LinkProblem, Look, NewCalendar } from '../../../shared/api.ts'

/** Nobody is signed in (any more). */
export class SignedOut extends Error {}

/** What was asked for is not there (any more). */
export class NotFound extends Error {}

/** Whether trying again can't help: the session has ended, or the calendar was removed. */
export const isOver = (error: unknown): boolean => error instanceof SignedOut || error instanceof NotFound

async function ask<T>(method: string, path: string, body?: unknown): Promise<T> {
  const answer = await fetch(`/api${path}`, {
    method,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })
  if (answer.status === 401) throw new SignedOut()
  if (answer.status === 404) throw new NotFound()
  if (!answer.ok) throw new Error(`${method} ${answer.status}`)
  return await (answer.status === 204 ? undefined : answer.json()) as T
}

/** Where the person is, by its IANA name. */
const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

const of = (id: string) => `/calendars/${encodeURIComponent(id)}`

export const api = {
  home: () => ask<Home>('GET', '/home'),
  look: (link: string) => ask<Look>('POST', '/look', { link, timeZone: timeZone() }),
  folders: (persona: string) => ask<Folder[]>('GET', `/personas/${encodeURIComponent(persona)}/folders`),
  add: (calendar: Omit<NewCalendar, 'timeZone'>) => ask<{ id: string }>('POST', '/calendars', { ...calendar, timeZone: timeZone() }),
  details: (id: string) => ask<CalendarDetails>('GET', of(id)),
  updateNow: (id: string) => ask<undefined>('POST', `${of(id)}/update`),
  follow: (id: string, following: boolean) => ask<undefined>('PATCH', of(id), { following }),
  change: (id: string, change: CalendarChange) => ask<undefined>('PATCH', of(id), change),
  replaceLink: (id: string, link: string) => ask<{ problem?: LinkProblem }>('PUT', `${of(id)}/link`, { link }),
  remove: (id: string, events: 'keep' | 'delete') => ask<undefined>('DELETE', `${of(id)}?events=${events}`),
  signOut: () => ask<undefined>('POST', '/sign-out'),
}
