import { expect, it } from 'vitest'
import { belgianHolidays } from '../../src/server/calendar/holidays.ts'

const days = (year: number) => belgianHolidays(new Date(Date.UTC(year, 5, 1))).events.filter(({ start }) => start.startsWith(String(year))).map(({ start, summary }) => `${start.slice(5, 10)} ${summary}`)

it('knows the ten holidays of a year', () => {
  expect(days(2027)).toEqual([
    '01-01 New Year’s Day', '03-29 Easter Monday', '05-01 Labour Day', '05-06 Ascension Day', '05-17 Whit Monday',
    '07-21 Belgian National Day', '08-15 Assumption of Mary', '11-01 All Saints’ Day', '11-11 Armistice Day', '12-25 Christmas Day',
  ])
})

it('finds Easter, also in its earliest and latest years', () => {
  const mondays = { 2008: '03-24', 2024: '04-01', 2025: '04-21', 2026: '04-06', 2028: '04-17', 2038: '04-26' }
  for (const [year, day] of Object.entries(mondays)) expect(days(Number(year))).toContain(`${day} Easter Monday`)
})

it('gives three years of whole days in Brussels, each with a name of its own', () => {
  const { events } = belgianHolidays(new Date('2026-12-27T11:00:00Z'))
  expect(events).toHaveLength(30)
  expect(new Set(events.map(({ key }) => key)).size).toBe(30)
  expect(events.find(({ key }) => key === 'national-day-2027')).toEqual({
    key: 'national-day-2027', uid: 'national-day-2027', summary: 'Belgian National Day', allDay: true, timeZone: 'Europe/Brussels',
    start: '2027-07-21T00:00:00+02:00', end: '2027-07-22T00:00:00+02:00',
  })
})
