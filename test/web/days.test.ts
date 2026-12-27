import { describe, expect, it } from 'vitest'
import type { Calendar, Happening } from '../../src/shared/api.ts'
import { busyDays, comingDays, dateTile, daysWords, howMany, isComing, momentWords, timeWords, updatedWords, whenWords } from '../../src/web/src/lib/days.ts'

// Sunday 27 December 2026, a little before noon, wherever the tests run.
const NOW = new Date(2026, 11, 27, 11, 52)
const at = (day: number, hour: number, minute = 0, hours?: number): Happening => ({
  title: 'Something',
  start: new Date(2026, 11, day, hour, minute).toISOString(),
  ...(hours === undefined ? {} : { end: new Date(2026, 11, day, hour + hours, minute).toISOString() }),
})
/** Whole days, with the first day after them, as a calendar file has it. */
const whole = (start: string, end?: string): Happening => ({ title: 'Something', start, allDay: true, ...(end === undefined ? {} : { end }) })
const calendar = (...coming: Happening[]) => ({ id: 'c1', colour: 'blue', coming }) as unknown as Calendar

describe('the coming days', () => {
  it('starts today and names the days after it', () => {
    const { days } = comingDays([], NOW, 7)
    expect(days.map(({ name, number }) => `${name} ${number}`)).toEqual(['Today 27', 'Mon 28', 'Tue 29', 'Wed 30', 'Thu 31', 'Fri 1', 'Sat 2'])
    expect(comingDays([], NOW, 2, 1).days.map(({ name, today }) => [name, today])).toEqual([['Mon', false], ['Tue', false]])
  })

  it('puts what has a time in its day, in order, and leaves out what is outside the days', () => {
    const { days, bars } = comingDays([calendar(at(28, 19), at(26, 9), at(28, 9, 30), at(40, 9))], NOW, 7)
    expect(days.map(({ events }) => events.map(({ time }) => time))).toEqual([[], ['09:30', '19:00'], [], [], [], [], []])
    expect(bars).toEqual([])
  })

  it('draws whole days as a bar that ends on their last day, and cuts it at the edge', () => {
    const { bars, lanes } = comingDays([calendar(whole('2026-12-24', '2026-12-29'), whole('2026-12-28', '2027-01-30'), whole('2026-12-29'))], NOW, 7)
    expect(bars.map(({ from, to, lane }) => [from, to, lane])).toEqual([[0, 1, 0], [1, 6, 1], [2, 2, 0]])
    expect(lanes).toBe(2)
  })

  it('keeps a late evening in its own day, and draws what takes more than a day as a bar', () => {
    const { days, bars } = comingDays([calendar(at(28, 22, 0, 5), at(29, 8, 0, 30))], NOW, 7)
    expect(days[1]!.events).toHaveLength(1)
    expect(bars.map(({ from, to }) => [from, to])).toEqual([[2, 3]])
  })

  it('marks which of the coming four weeks hold something', () => {
    const busy = busyDays([whole('2026-12-20', '2026-12-29'), at(31, 9), whole('2027-01-22', '2027-03-01')], NOW)
    expect(busy).toHaveLength(28)
    expect(busy.flatMap((is, day) => is ? [day] : [])).toEqual([0, 1, 4, 26, 27])
  })
})

describe('words for days', () => {
  it('says when something is', () => {
    expect([at(27, 15), at(28, 9, 30), at(29, 19), whole('2026-12-30'), at(35, 14), at(26, 8)].map(event => whenWords(event, NOW)))
      .toEqual(['Today, 15:00', 'Tomorrow, 09:30', 'Tuesday, 19:00', 'Wednesday', 'Monday 4 January', 'Today'])
    expect(timeWords(at(28, 9, 30))).toBe('09:30')
    expect(timeWords(whole('2026-12-30'))).toBeUndefined()
  })

  it('says which days something takes', () => {
    expect([at(28, 10, 15), whole('2026-12-28'), whole('2027-01-02', '2027-01-04'), whole('2027-02-15', '2027-02-20'), whole('2026-12-21', '2027-01-04')].map(daysWords))
      .toEqual(['Monday, 10:15', 'Monday', 'Saturday and Sunday', 'Monday to Friday', 'Until 3 January'])
    expect(dateTile(whole('2027-02-15'))).toEqual({ day: 15, month: 'Feb', weekday: 'Mon' })
  })

  it('knows what is still to come', () => {
    expect([at(27, 10), at(27, 11, 0, 2), at(27, 15), whole('2026-12-27'), whole('2026-12-26'), whole('2026-12-20', '2026-12-27')].map(event => isComing(event, NOW)))
      .toEqual([false, true, true, true, false, false])
  })

  it('says when a calendar was updated', () => {
    const ago = (minutes: number) => updatedWords(new Date(NOW.getTime() - minutes * 60_000).toISOString(), NOW)
    expect([ago(0), ago(1), ago(59), ago(60), ago(1439), ago(1440)])
      .toEqual(['Updated just now', 'Updated 1 minute ago', 'Updated 59 minutes ago', 'Updated 1 hour ago', 'Updated 23 hours ago', 'Last updated on 26 December'])
    expect(updatedWords(undefined, NOW)).toBe('Not updated yet')
    expect([at(27, 11, 40), at(26, 17), at(20, 17)].map(({ start }) => momentWords(start, NOW))).toEqual(['Today, 11:40', 'Yesterday, 17:00', '20 December, 17:00'])
  })

  it('says how much a calendar holds', () => {
    const until = (year: number, month: number) => new Date(year, month, 20).toISOString()
    expect(howMany({ events: 48, until: until(2027, 7) }, NOW)).toBe('48 events, until August')
    expect(howMany({ events: 1, until: until(2028, 7) }, NOW)).toBe('1 event, until August 2028')
    expect(howMany({ events: 1200, until: until(2025, 7) }, NOW)).toBe('1,200 events, all in the past')
    expect(howMany({ events: 3 }, NOW)).toBe('3 events')
  })
})
