/** A made-up family and its calendars, as the server gives them to the page. */
import type { Calendar, CalendarDetails, Folder, Found, Happening, Home } from '../../src/shared/api.ts'

/** Sunday 27 December 2026, 11:52 in Brussels. */
export const NOW = '2026-12-27T11:52:00+01:00'

const at = (day: string, time: string, title: string): Happening => ({ title, start: `${day}T${time}:00+01:00` })
const whole = (first: string, after: string, title: string): Happening => ({ title, start: `${first}T00:00:00+01:00`, end: `${after}T00:00:00+01:00`, allDay: true })
const updated = (minutes: number) => new Date(Date.parse(NOW) - minutes * 60_000).toISOString()

export const PERSONAS = [{ id: 'p1', name: 'Personal', connected: true }, { id: 'p2', name: 'Family', connected: true }]

export const AGENDA: Calendar = {
  id: 'c1', name: 'Sam’s agenda', persona: 'p1', folder: 'Events', colour: 'blue', source: 'google', site: 'calendar.google.com', state: 'following', updated: updated(12),
  coming: [at('2026-12-28', '09:30', 'Dentist'), at('2026-12-29', '12:30', 'Lunch with Noor'), at('2026-12-30', '11:00', 'Call the bank'), at('2027-01-04', '14:00', 'Haircut'), at('2027-01-06', '10:00', 'Library'), at('2027-01-11', '09:00', 'Garage'), at('2027-01-12', '16:00', 'Bike repair'), at('2027-01-18', '09:00', 'Physio')],
  next: at('2026-12-28', '09:30', 'Dentist'),
}
export const CLUB: Calendar = {
  id: 'c2', name: 'Running club', persona: 'p1', folder: 'Running', colour: 'orange', source: 'web', site: 'runningclub.example', state: 'following', updated: updated(40),
  coming: [at('2026-12-27', '10:00', 'Long run'), at('2026-12-29', '19:00', 'Interval training'), at('2026-12-31', '16:00', 'New Year’s Eve run'), ...['03', '05', '07', '10', '12', '17', '19'].map(day => at(`2027-01-${day}`, '10:00', 'Long run'))],
  next: at('2026-12-29', '19:00', 'Interval training'),
}
export const WORK: Calendar = { id: 'c3', name: 'Old work agenda', persona: 'p1', folder: 'Work', colour: 'green', source: 'outlook', site: 'outlook.office365.com', state: 'paused', updated: updated(90_000), coming: [] }
export const SCHOOL: Calendar = {
  id: 'c4', name: 'School calendar', persona: 'p2', folder: 'School', colour: 'pink', source: 'web', site: 'school.example', state: 'following', updated: updated(25),
  coming: [whole('2026-12-28', '2027-01-04', 'Christmas holidays'), whole('2027-01-04', '2027-01-05', 'School starts again'), whole('2027-01-15', '2027-01-16', 'Study day')],
  next: whole('2027-01-04', '2027-01-05', 'School starts again'),
}
export const SHARED: Calendar = {
  id: 'c5', name: 'Shared family', persona: 'p2', folder: 'Events', colour: 'green', source: 'apple', site: 'p01-caldav.icloud.com', state: 'following', updated: updated(25),
  coming: [at('2026-12-31', '19:00', 'Dinner at Grandma’s'), at('2027-01-01', '12:00', 'New Year’s lunch'), at('2027-01-09', '15:00', 'Zoo'), at('2027-01-16', '14:00', 'Birthday party')],
  next: at('2026-12-31', '19:00', 'Dinner at Grandma’s'),
}
export const TRIPS: Calendar = {
  id: 'c6', name: 'Family trips', persona: 'p2', folder: 'Family trips', colour: 'sun', source: 'google', site: 'calendar.google.com', state: 'following', updated: updated(0),
  coming: [at('2027-01-02', '10:15', 'Train to Ghent')],
  next: at('2027-01-02', '10:15', 'Train to Ghent'),
}

export const HOME: Home = { personas: PERSONAS, calendars: [AGENDA, CLUB, WORK, SCHOOL, SHARED] }
export const EMPTY: Home = { personas: PERSONAS, calendars: [] }
export const BROKEN_CLUB: Calendar = { ...CLUB, state: 'needs_link', updated: '2026-12-26T17:00:00+01:00' }
export const PROBLEMS: Home = {
  personas: [PERSONAS[0]!, { ...PERSONAS[1]!, connected: false }],
  calendars: [AGENDA, BROKEN_CLUB, WORK, { ...SCHOOL, state: 'waiting' }, { ...SHARED, state: 'waiting' }],
}

export const FOUND: Found = {
  name: 'Family trips', source: 'google', site: 'calendar.google.com', events: 48, until: '2027-08-20T00:00:00+02:00',
  next: [at('2027-01-02', '10:15', 'Train to Ghent'), whole('2027-02-15', '2027-02-20', 'Ski week'), { title: 'Weekend at the coast', start: '2027-04-03T00:00:00+02:00', end: '2027-04-05T00:00:00+02:00', allDay: true }],
}
export const FOLDERS: Folder[] = [{ id: 'f1', name: 'Events' }, { id: 'f2', name: 'Holidays' }, { id: 'f3', name: 'School' }]

export const DETAILS: CalendarDetails = {
  ...AGENDA, events: 212, open: 'https://app.hypersona.org/',
  updates: [{ at: updated(12), added: 2, changed: 1, removed: 0 }, { at: updated(72), added: 0, changed: 0, removed: 0 }, { at: updated(132), added: 0, changed: 0, removed: 0 }],
}
export const BROKEN: CalendarDetails = { ...BROKEN_CLUB, events: 31, updates: [{ at: updated(52), problem: 'gone' }, { at: '2026-12-26T17:00:00+01:00', added: 0, changed: 0, removed: 0 }] }
