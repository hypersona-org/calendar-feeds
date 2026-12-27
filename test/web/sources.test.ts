import { expect, it } from 'vitest'
import { pageInstead, placeOf, updateWords } from '../../src/web/src/lib/sources.ts'

it('recognises the page of a calendar app in place of the calendar’s link', () => {
  expect(pageInstead('https://calendar.google.com/calendar/u/0/r/week')).toBe('google')
  expect(pageInstead(' calendar.google.com/calendar/u/0/r ')).toBe('google')
  expect(pageInstead('https://outlook.live.com/calendar/0/view/week')).toBe('outlook')
  expect(pageInstead('https://outlook.cloud.microsoft/calendar')).toBe('outlook')
  expect(pageInstead('https://www.icloud.com/calendar')).toBe('apple')
})

it('leaves a calendar’s link alone', () => {
  for (const link of [
    'https://calendar.google.com/calendar/ical/someone%40example.org/private-0/basic.ics',
    'https://outlook.office365.com/owa/calendar/0/0/calendar.ics',
    'webcal://p01-caldav.icloud.com/published/2/abc',
    'https://calendar.google.com.example.org/calendar',
    'school.example/agenda',
    'not a link',
    '',
  ]) expect(pageInstead(link), link).toBeUndefined()
})

it('says what an update did', () => {
  const at = '2026-12-27T11:40:00Z'
  expect(updateWords({ at, added: 2, changed: 1, removed: 0 })).toBe('2 added, 1 changed')
  expect(updateWords({ at, added: 0, changed: 0, removed: 0 })).toBe('Nothing new')
  expect(updateWords({ at, problem: 'gone' })).toBe('Link not found')
  expect(updateWords({ at, problem: 'not_saved' })).toBe('Not saved yet')
})

it('names where a calendar is changed', () => {
  expect(placeOf('google', 'calendar.google.com')).toBe('Google')
  expect(placeOf('web', 'school.example')).toBe('school.example')
})
