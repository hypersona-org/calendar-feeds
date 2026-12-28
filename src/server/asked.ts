/** Reads what the page asks. Anyone who is signed in can send something else, so each part is looked at. */
import { COLOURS, type CalendarChange, type Colour, type LookAt, type NewCalendar } from '../shared/api.ts'

type Fields = Record<string, unknown>

export function asLookAt(asked: unknown): LookAt | undefined {
  const { link, timeZone } = fieldsOf(asked)
  return isText(link, LONGEST_LINK) && isZone(timeZone) ? { link, timeZone } : undefined
}

export function asNewCalendar(asked: unknown): NewCalendar | undefined {
  const { link, name, persona, folder, colour, timeZone } = fieldsOf(asked)
  const into = folderOf(folder)
  if (!isText(link, LONGEST_LINK) || !isText(name, LONGEST_NAME) || !isText(persona, LONGEST_NAME) || !into || !isColour(colour) || !isZone(timeZone)) return undefined
  return { link, name: name.trim(), persona, folder: into, colour, timeZone }
}

export function asFollowing(asked: unknown): boolean | undefined {
  const { following } = fieldsOf(asked)
  return typeof following === 'boolean' ? following : undefined
}

export function asChange(asked: unknown): CalendarChange | undefined {
  const { name, colour, folder } = fieldsOf(asked)
  const into = folderOf(folder)
  if ((name !== undefined && !isText(name, LONGEST_NAME)) || (colour !== undefined && !isColour(colour)) || (folder !== undefined && !into)) return undefined
  if (name === undefined && colour === undefined && !into) return undefined
  return { ...(name === undefined ? {} : { name: name.trim() }), ...(colour === undefined ? {} : { colour }), ...(into ? { folder: into } : {}) }
}

export function asLink(asked: unknown): string | undefined {
  const { link } = fieldsOf(asked)
  return isText(link, LONGEST_LINK) ? link : undefined
}

const LONGEST_LINK = 3_000
/** The longest name that `readCalendar` gives is shorter. */
const LONGEST_NAME = 260

function fieldsOf(asked: unknown): Fields {
  return typeof asked === 'object' && asked !== null ? asked as Fields : {}
}

function folderOf(folder: unknown): NewCalendar['folder'] | undefined {
  const { id, name } = fieldsOf(folder)
  if (isText(id, LONGEST_LINK)) return { id }
  return isText(name, LONGEST_NAME) ? { name: name.trim() } : undefined
}

function isText(value: unknown, longest: number): value is string {
  return typeof value === 'string' && value.trim() !== '' && value.length <= longest
}

function isColour(value: unknown): value is Colour {
  return COLOURS.includes(value as Colour)
}

function isZone(value: unknown): value is string {
  if (!isText(value, 100)) return false
  try {
    return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone !== ''
  }
  catch {
    return false
  }
}
