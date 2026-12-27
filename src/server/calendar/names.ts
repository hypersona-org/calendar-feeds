/**
 * What an event is called within its calendar. The file and the events in Hypersona get their names here, both by the
 * same rules, so that an event is found again.
 */
import type { CalendarEvent } from './read.ts'

type Named = Pick<CalendarEvent, 'uid' | 'occurrence' | 'summary' | 'start'>

/** The UIDs that more than one event has. Some files give every event the same. */
export function sharedNames(events: Named[]): Set<string> {
  const starts = new Map<string, number>()
  const shared = new Set<string>()
  for (const { uid, occurrence, start } of events) {
    // The times of one series share its UID, and are known by the start they had.
    if (uid === undefined || occurrence !== undefined) continue
    const at = Date.parse(start)
    if ((starts.get(uid) ?? at) !== at) shared.add(uid)
    starts.set(uid, at)
  }
  return shared
}

/** The name of an event: its UID, with its start when other events have that UID too. Without one its words and its start. */
export function keyOf({ uid, occurrence, summary, start }: Named, shared?: Set<string>): string {
  const at = (moment: string) => new Date(moment).toISOString()
  const name = uid ?? `${summary.slice(0, 200)} ${at(occurrence ?? start)}`
  if (occurrence !== undefined) return `${name} ${at(occurrence)}`
  return shared?.has(name) ? `${name} at ${at(start)}` : name
}
