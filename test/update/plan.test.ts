import { describe, expect, it } from 'vitest'
import type { CalendarEvent } from '../../src/server/calendar/read.ts'
import { keptOf, PATIENCE, planUpdate } from '../../src/server/update/plan.ts'

const NOW = new Date('2027-01-10T12:00:00Z')
const DAY = 24 * 60 * 60_000
/** An event a number of days from now. */
const event = (key: string, days: number, more: Partial<CalendarEvent> = {}): CalendarEvent => {
  const start = NOW.getTime() + days * DAY
  return { key, uid: key, summary: `Event ${key}`, start: new Date(start).toISOString(), end: new Date(start + 3_600_000).toISOString(), timeZone: 'Europe/Brussels', ...more }
}
const nothing = { add: [], change: [], remove: [], rename: [], doubtful: false }
const plan = (before: CalendarEvent[], after: CalendarEvent[], since?: Date) => planUpdate(before.map(keptOf), after, NOW, since)
const ten = Array.from({ length: 10 }, (_, index) => event(`e${index}`, index + 1))

describe('an update', () => {
  it('adds everything the first time, and nothing when nothing changed', () => {
    expect(plan([], ten)).toEqual({ ...nothing, add: ten })
    expect(plan(ten, [...ten].reverse())).toEqual(nothing)
    expect(plan([], [])).toEqual(nothing)
  })

  it('finds what is new, changed and gone', () => {
    const moved = event('e1', 5)
    const late = event('new', 3)
    expect(plan(ten, [moved, late, ...ten.slice(3), ten[0]!])).toEqual({ ...nothing, add: [late], change: [moved], remove: ['e2'] })
  })

  it('does not take the order of an event’s fields for a change', () => {
    const { summary, ...rest } = ten[0]!
    expect(plan([ten[0]!], [{ summary, ...rest }])).toEqual(nothing)
    expect(plan([ten[0]!], [{ ...ten[0]!, location: 'Ghent' }]).change).toHaveLength(1)
  })
})

describe('what is over', () => {
  const past = [event('old', -30), event('older', -60)]

  it('stays when the calendar no longer tells about it', () => {
    expect(plan([...past, ...ten], ten)).toEqual(nothing)
    expect(plan(past, [])).toEqual(nothing)
    // The calendar still tells about the last 30 days, not about the time before.
    expect(plan([...past, ...ten], [past[0]!, ...ten])).toEqual(nothing)
  })

  it('stays when it was a series that ended by its count or on a day', () => {
    for (const recurrence of ['FREQ=WEEKLY;COUNT=3', 'FREQ=WEEKLY;UNTIL=20250301T000000Z']) {
      const lessons = event('lessons', -800, { recurrence })
      expect(plan([lessons, ...ten], ten), recurrence).toEqual(nothing)
    }
    expect(plan([event('goes on', -800, { recurrence: 'FREQ=WEEKLY' }), ...ten], ten).remove).toEqual(['goes on'])
  })

  it('goes when the calendar still tells about the time before it', () => {
    expect(plan([...past, ...ten], [past[1]!, ...ten]).remove).toEqual(['old'])
  })

  it('counts a series as over after its last day only', () => {
    const series = (key: string, recurrence: string) => event(key, -100, { recurrence })
    const all = [series('ended', 'FREQ=WEEKLY;UNTIL=20261201T100000Z'), series('running', 'FREQ=WEEKLY;UNTIL=20270201'), series('endless', 'FREQ=WEEKLY')]
    expect(plan([...all, ...ten], ten).remove).toEqual(['running', 'endless'])
  })
})

describe('a calendar that is not itself', () => {
  it('takes nothing away when it is empty, however long that lasts', () => {
    for (const before of [ten, ten.slice(0, 1)]) {
      expect(plan(before, [])).toEqual({ ...nothing, doubtful: true })
      expect(plan(before, [], new Date(0))).toEqual({ ...nothing, doubtful: true })
    }
  })

  it('changes only what it still tells when most of it is missing', () => {
    const moved = event('e0', 7)
    expect(plan(ten, [moved, event('new', 3)])).toEqual({ ...nothing, change: [moved], doubtful: true })
    expect(plan(ten, ten.slice(5))).toMatchObject({ doubtful: false, remove: ['e0', 'e1', 'e2', 'e3', 'e4'] })
    expect(plan(ten, ten.slice(6))).toMatchObject({ doubtful: true, remove: [] })
    // Four events or fewer are soon most of a small calendar.
    expect(plan(ten.slice(0, 5), ten.slice(0, 1))).toMatchObject({ doubtful: false, remove: ['e1', 'e2', 'e3', 'e4'] })
  })

  it('believes a small calendar after a week', () => {
    const since = (time: number) => plan(ten, ten.slice(8), new Date(NOW.getTime() - time))
    expect(since(PATIENCE - 1)).toMatchObject({ doubtful: true, remove: [] })
    expect(since(PATIENCE).remove).toHaveLength(8)
  })

  it('recognises its events when they all get another name', () => {
    const again = ten.map((one, index) => ({ ...one, key: `other ${index}`, uid: `other ${index}` }))
    expect(plan(ten, again)).toEqual({ ...nothing, rename: ten.map(({ key }, index) => ({ from: key, to: `other ${index}` })) })
  })

  it('keeps two events that say the same apart', () => {
    const twice = [ten[0]!, { ...ten[0]!, key: 'twin' }]
    expect(plan([], twice).add).toHaveLength(2)
    expect(plan(twice, twice.map(one => ({ ...one, key: `${one.key} 2` }))).rename).toHaveLength(2)
    expect(plan(twice, [ten[0]!]).remove).toEqual(['twin'])
  })
})
