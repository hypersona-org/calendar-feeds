/**
 * Moves a calendar's events to the folder the person chose. Hypersona can't move a document, so each event is written in
 * the new folder and then deleted from the old one. Whatever ends this halfway, the next update goes on with it.
 */
import { upcomingOf } from './agenda.ts'
import { movingOf, zoneOf } from './going.ts'
import type { EventData } from './kinds.ts'
import { parallel } from './parallel.ts'
import { emptyWhenGone, eventOf, type PersonaStorage, type SyncedCalendar } from './storage.ts'

export async function move({ resource, data }: SyncedCalendar, storage: PersonaStorage, { now, stopped }: { now: () => number, stopped: () => boolean }): Promise<void> {
  const moving = movingOf(data)
  if (!moving) return
  const own = async (folder: string) => (await storage.events(folder)).filter(one => one.data.calendar === resource)
  const there = await own(data.folder)
  const left = (await Promise.all(moving.from.map(folder => own(folder).catch(emptyWhenGone)))).flat()
  const known = new Set(there.map(one => nameOf(one.data)))
  await parallel(left, async (one) => {
    if (stopped()) return
    // It was written there before, and not yet deleted here.
    if (known.has(nameOf(one.data))) return storage.removeEvent(one.resource, resource)
    known.add(nameOf(one.data))
    const moved = await storage.moveEvent(one, data.folder)
    if (moved) there.push(moved)
  })
  if (stopped()) return
  const upcoming = upcomingOf(there.map(one => ({ resource: one.resource, event: eventOf(one.data) })), now(), zoneOf(data)).map(one => one.resource)
  // Unless the person chose yet another folder by now, or removes the calendar.
  await storage.changeCalendar(resource, latest => latest.syncToken === data.syncToken ? { syncToken: moving.token, upcoming } : {})
}

/** Always with its start: two events with one UID must not be taken for one that was moved already. */
function nameOf(event: EventData): string {
  return `${eventOf(event).key} ${Date.parse(event.start)}`
}
