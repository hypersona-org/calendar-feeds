import { describe, expect, it } from 'vitest'
import { CalendarError, readCalendar, type Options, type Reading } from '../../src/server/calendar/read.ts'

const options: Options = { timeZone: 'Europe/Brussels', now: new Date('2027-01-10T12:00:00Z'), from: new Date('2026-01-10T12:00:00Z'), most: 2_000 }

const calendar = (...lines: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...lines, 'END:VCALENDAR'].join('\r\n')
const event = (...lines: string[]) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\r\n')
const read = (text: string, more: Partial<Options> = {}): Reading => readCalendar(text, { ...options, ...more })
const one = (...lines: string[]) => {
  const { events } = read(calendar(event(...lines)))
  expect(events).toHaveLength(1)
  return events[0]!
}

describe('one event', () => {
  it('keeps what the calendar says about it', () => {
    const { name, events, unreadable, leftOut } = read(calendar(
      'X-WR-CALNAME:Family trips',
      event('UID:a@example', 'SUMMARY:Train to Ghent', 'DTSTART;TZID=Europe/Brussels:20270116T101500', 'DTEND;TZID=Europe/Brussels:20270116T111500',
        'LOCATION:Platform 4\\, Brussels', 'DESCRIPTION:Bring\\n\\n\\n\\nlunch', 'URL:https://trains.example/1'),
    ))
    expect({ name, unreadable, leftOut }).toEqual({ name: 'Family trips', unreadable: 0, leftOut: 0 })
    expect(events).toEqual([{
      key: 'a@example', uid: 'a@example', summary: 'Train to Ghent', timeZone: 'Europe/Brussels',
      start: '2027-01-16T10:15:00+01:00', end: '2027-01-16T11:15:00+01:00',
      location: 'Platform 4, Brussels', description: 'Bring\n\nlunch', url: 'https://trains.example/1',
    }])
  })

  it('writes the offset of the day itself', () => {
    expect(one('UID:a', 'SUMMARY:x', 'DTSTART;TZID=Europe/Brussels:20270716T101500').start).toBe('2027-07-16T10:15:00+02:00')
    expect(one('UID:a', 'SUMMARY:x', 'DTSTART;TZID=America/New_York:20270716T101500')).toMatchObject({ start: '2027-07-16T10:15:00-04:00', timeZone: 'America/New_York' })
  })

  it('shows a time in UTC where the calendar is, or where the person is', () => {
    expect(one('UID:a', 'SUMMARY:x', 'DTSTART:20270116T091500Z')).toMatchObject({ start: '2027-01-16T10:15:00+01:00', timeZone: 'Europe/Brussels' })
    const { events } = read(calendar('X-WR-TIMEZONE:Asia/Tokyo', event('UID:a', 'DTSTART:20270116T091500Z'), event('UID:b', 'DTSTART:20270116T091500')))
    expect(events.map(({ start }) => start).sort()).toEqual(['2027-01-16T09:15:00+09:00', '2027-01-16T18:15:00+09:00'])
    expect(read(calendar('X-WR-TIMEZONE:UTC', event('UID:a', 'DTSTART:20270116T091500Z'))).events[0]!.timeZone).toBe('Europe/Brussels')
  })

  it('reads a whole day, also without an end or with one that is no later', () => {
    const day = { allDay: true, start: '2027-05-14T00:00:00+02:00', end: '2027-05-15T00:00:00+02:00', timeZone: 'Europe/Brussels' }
    expect(one('UID:a', 'SUMMARY:x', 'DTSTART;VALUE=DATE:20270514', 'DTEND;VALUE=DATE:20270516')).toMatchObject({ ...day, end: '2027-05-16T00:00:00+02:00' })
    expect(one('UID:a', 'SUMMARY:x', 'DTSTART;VALUE=DATE:20270514')).toMatchObject(day)
    expect(one('UID:a', 'SUMMARY:x', 'DTSTART;VALUE=DATE:20270514', 'DTEND;VALUE=DATE:20270514')).toMatchObject(day)
    expect(one('UID:a', 'SUMMARY:x', 'DTSTART;VALUE=DATE:20270514', 'DURATION:P3D').end).toBe('2027-05-17T00:00:00+02:00')
    // The night the clocks change is an hour shorter.
    expect(one('UID:a', 'SUMMARY:x', 'DTSTART;VALUE=DATE:20270328')).toMatchObject({ start: '2027-03-28T00:00:00+01:00', end: '2027-03-29T00:00:00+02:00' })
  })

  it('reads a duration, and leaves out an end that makes no sense', () => {
    expect(one('UID:a', 'DTSTART:20270116T091500Z', 'DURATION:PT1H30M').end).toBe('2027-01-16T11:45:00+01:00')
    expect(one('UID:a', 'DTSTART:20270116T091500Z', 'DTEND:20270116T081500Z')).not.toHaveProperty('end')
    expect(one('UID:a', 'DTSTART:20270116T091500Z', 'DURATION:nonsense')).not.toHaveProperty('end')
    expect(one('UID:a', 'DTSTART:20270116T091500Z')).not.toHaveProperty('end')
  })

  it('puts folded lines back together and accepts any line ending', () => {
    const text = calendar(event('UID:a', 'DTSTART:20270116T091500Z', 'SUMMARY:Lunch with\r\n  No\r\n\tor'))
    expect(read(text).events[0]!.summary).toBe('Lunch with Noor')
    expect(read(`\uFEFF${text.replaceAll('\r\n', '\n')}`).events[0]!.summary).toBe('Lunch with Noor')
  })

  it('gives an event without words a name', () => {
    expect(one('UID:a', 'DTSTART:20270116T091500Z').summary).toBe('Untitled event')
  })

  it('leaves out what is inside an alarm', () => {
    expect(one('UID:a', 'SUMMARY:Dentist', 'DTSTART:20270116T091500Z', 'BEGIN:VALARM', 'SUMMARY:Alarm', 'DESCRIPTION:Beep', 'END:VALARM')).toMatchObject({ summary: 'Dentist' })
    expect(one('UID:a', 'BEGIN:VALARM', 'SUMMARY:Alarm', 'END:VALARM', 'SUMMARY:Dentist', 'DTSTART:20270116T091500Z').summary).toBe('Dentist')
  })
})

describe('time zones', () => {
  const zoneOf = (name: string) => one('UID:a', `DTSTART;TZID=${name}:20270716T101500`).timeZone

  it('knows the names of Outlook, and paths that end in a name', () => {
    expect(zoneOf('Romance Standard Time')).toBe('Europe/Brussels')
    expect(zoneOf('GMT Standard Time')).toBe('Europe/London')
    expect(zoneOf('/calendar.example/20260101_1/Europe/Lisbon')).toBe('Europe/Lisbon')
    expect(zoneOf('/calendar.example/America/Argentina/Buenos_Aires')).toBe('America/Argentina/Buenos_Aires')
    expect(zoneOf('"Europe/Lisbon"')).toBe('Europe/Lisbon')
  })

  const outlook = (name: string, standard: string, daylight: string) => [
    'BEGIN:VTIMEZONE', `TZID:${name}`,
    'BEGIN:STANDARD', 'DTSTART:16010101T030000', `TZOFFSETFROM:${daylight}`, `TZOFFSETTO:${standard}`, 'RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=10', 'END:STANDARD',
    'BEGIN:DAYLIGHT', 'DTSTART:16010101T020000', `TZOFFSETFROM:${standard}`, `TZOFFSETTO:${daylight}`, 'RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=3', 'END:DAYLIGHT',
    'END:VTIMEZONE']

  it('finds the zone behind a name of the file’s own by the rules it gives', () => {
    const at = (standard: string, daylight: string) => read(calendar(...outlook('Customized Time Zone', standard, daylight), event('UID:a', 'DTSTART;TZID=Customized Time Zone:20270716T101500'))).events[0]!
    expect(at('+0100', '+0200')).toMatchObject({ timeZone: 'Europe/Brussels', start: '2027-07-16T10:15:00+02:00' })
    expect(at('+0200', '+0300').start).toBe('2027-07-16T10:15:00+03:00')
  })

  it('writes a zone the way every app knows it, whatever capitals the file uses', () => {
    expect(zoneOf('europe/brussels')).toBe('Europe/Brussels')
    expect(zoneOf('AMERICA/new_york')).toBe('America/New_York')
    expect(zoneOf('Europe/Kyiv')).toBe('Europe/Kyiv')
  })

  it('follows the rules of today, not those that ended long ago', () => {
    const old = ['BEGIN:DAYLIGHT', 'DTSTART:19160501T000000', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0500', 'RRULE:FREQ=YEARLY;BYDAY=1MO;BYMONTH=5;UNTIL=19400501T000000Z', 'END:DAYLIGHT']
    const zone = outlook('Mine', '+0200', '+0300')
    const { events } = read(calendar(...zone.slice(0, 2), ...old, ...zone.slice(2), event('UID:a', 'DTSTART;TZID=Mine:20270716T101500'), event('UID:b', 'DTSTART;TZID=Mine:20270116T101500')))
    expect(events.map(({ start }) => start)).toEqual(['2027-01-16T10:15:00+02:00', '2027-07-16T10:15:00+03:00'])
  })

  it('takes the person’s zone when nothing says which it is', () => {
    expect(zoneOf('My own zone')).toBe('Europe/Brussels')
    expect(zoneOf('"+01:00"')).toBe('Europe/Brussels')
  })

  it('does not follow time zone rules that could go on without end', () => {
    for (const rule of ['FREQ=SECONDLY', 'FREQ=YEARLY;BYSECOND=1,2,3', 'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30', 'FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU;FREQ=SECONDLY']) {
      const text = calendar('BEGIN:VTIMEZONE', 'TZID:Mine', 'BEGIN:STANDARD', 'DTSTART:19000101T000000', 'TZOFFSETFROM:+0900', 'TZOFFSETTO:+0900', `RRULE:${rule}`, 'END:STANDARD', 'END:VTIMEZONE', event('UID:a', 'DTSTART;TZID=Mine:20270716T101500'))
      expect(read(text).events[0]!.timeZone).toBe('Europe/Brussels')
    }
  })
})

describe('a repeating event', () => {
  const lesson = ['UID:lesson', 'SUMMARY:Piano', 'DTSTART;TZID=Europe/Brussels:20270112T170000', 'DTEND;TZID=Europe/Brussels:20270112T174500', 'RRULE:FREQ=WEEKLY;BYDAY=TU']

  it('is one event with its rule and its zone', () => {
    expect(one(...lesson)).toMatchObject({ recurrence: 'FREQ=WEEKLY;BYDAY=TU', timeZone: 'Europe/Brussels', start: '2027-01-12T17:00:00+01:00' })
  })

  it('names the times that are skipped, with the offset of that day', () => {
    expect(one(...lesson, 'EXDATE;TZID=Europe/Brussels:20270209T170000,20270406T170000').exceptions).toEqual(['2027-02-09T17:00:00+01:00', '2027-04-06T17:00:00+02:00'])
    expect(one(...lesson, 'EXDATE:20270209T160000Z', 'EXDATE;VALUE=DATE:20270216').exceptions).toEqual(['2027-02-09T17:00:00+01:00', '2027-02-16T17:00:00+01:00'])
  })

  it('gives a moved time an event of its own and skips the one it had', () => {
    const { events } = read(calendar(event(...lesson), event('UID:lesson', 'SUMMARY:Piano, other room', 'RECURRENCE-ID;TZID=Europe/Brussels:20270119T170000', 'DTSTART;TZID=Europe/Brussels:20270120T180000')))
    expect(events).toHaveLength(2)
    expect(events[0]).toMatchObject({ key: 'lesson', exceptions: ['2027-01-19T17:00:00+01:00'] })
    expect(events[1]).toMatchObject({ key: 'lesson 2027-01-19T16:00:00.000Z', uid: 'lesson', occurrence: '2027-01-19T17:00:00+01:00', start: '2027-01-20T18:00:00+01:00', summary: 'Piano, other room' })
    expect(events[1]).not.toHaveProperty('recurrence')
  })

  it('keeps the same key when the moved time moves again', () => {
    const moved = (to: string) => read(calendar(event(...lesson), event('UID:lesson', 'RECURRENCE-ID:20270119T160000Z', `DTSTART:${to}`))).events[1]!.key
    expect(moved('20270120T170000Z')).toBe(moved('20270121T170000Z'))
  })

  it('only skips a time that was cancelled', () => {
    const { events } = read(calendar(event(...lesson), event('UID:lesson', 'STATUS:CANCELLED', 'RECURRENCE-ID:20270119T160000Z', 'DTSTART:20270119T160000Z')))
    expect(events).toHaveLength(1)
    expect(events[0]!.exceptions).toEqual(['2027-01-19T17:00:00+01:00'])
  })

  it('takes the latest version of a time that was moved twice', () => {
    const { events } = read(calendar(
      event(...lesson),
      event('UID:lesson', 'SEQUENCE:2', 'SUMMARY:new', 'RECURRENCE-ID:20270119T160000Z', 'DTSTART:20270121T160000Z'),
      event('UID:lesson', 'SEQUENCE:1', 'SUMMARY:old', 'RECURRENCE-ID:20270119T160000Z', 'DTSTART:20270120T160000Z'),
    ))
    expect(events.map(({ summary }) => summary)).toEqual(['Piano', 'new'])
  })

  it('keeps one time of a series when the file holds only that time', () => {
    expect(one('UID:lesson', 'RECURRENCE-ID:20270119T160000Z', 'DTSTART:20270120T160000Z')).toMatchObject({ occurrence: '2027-01-19T17:00:00+01:00' })
  })

  it('gives each added time an event of its own', () => {
    const { events } = read(calendar(event('UID:lesson', 'DTSTART;TZID=Europe/Brussels:20270112T170000', 'DURATION:PT45M', 'RRULE:FREQ=WEEKLY;COUNT=2',
      'RDATE;TZID=Europe/Brussels:20270401T170000,20270408T170000', 'RDATE;VALUE=PERIOD:20270415T150000Z/PT1H', 'EXDATE;TZID=Europe/Brussels:20270408T170000')))
    expect(events.map(({ start, end, recurrence }) => [start, end, recurrence])).toEqual([
      ['2027-01-12T17:00:00+01:00', '2027-01-12T17:45:00+01:00', 'FREQ=WEEKLY;COUNT=2'],
      ['2027-04-01T17:00:00+02:00', '2027-04-01T17:45:00+02:00', undefined],
      ['2027-04-15T17:00:00+02:00', '2027-04-15T17:45:00+02:00', undefined],
    ])
  })

  it('counts the days of an added time, also when the clocks change in them', () => {
    const { events } = read(calendar(event('UID:a', 'DTSTART;VALUE=DATE:20270201', 'DTEND;VALUE=DATE:20270204', 'RDATE;VALUE=DATE:20270326,20271029')))
    expect(events.map(({ start, end }) => [start, end])).toEqual([
      ['2027-02-01T00:00:00+01:00', '2027-02-04T00:00:00+01:00'],
      ['2027-03-26T00:00:00+01:00', '2027-03-29T00:00:00+02:00'],
      ['2027-10-29T00:00:00+02:00', '2027-11-01T00:00:00+01:00'],
    ])
  })

  it('repeats whole days', () => {
    expect(one('UID:b', 'SUMMARY:Birthday', 'DTSTART;VALUE=DATE:20200514', 'RRULE:FREQ=YEARLY', 'EXDATE;VALUE=DATE:20270514')).toMatchObject({ allDay: true, recurrence: 'FREQ=YEARLY', exceptions: ['2027-05-14T00:00:00+02:00'] })
  })

  it('stays in UTC when its rule counts there', () => {
    expect(one('UID:a', 'DTSTART:20270112T160000Z', 'RRULE:FREQ=WEEKLY')).toMatchObject({ timeZone: 'UTC', start: '2027-01-12T16:00:00+00:00' })
  })

  it('shows once what repeats by the hour or faster, or by a rule that cannot be read', () => {
    for (const rule of ['FREQ=SECONDLY', 'FREQ=MINUTELY', 'FREQ=HOURLY', 'FREQ=SOMETIMES', 'FREQ=WEEKLY;COUNT=many', 'nonsense', 'FREQ=DAILY\\nX:1', 'FREQ=DAILY;WKST=MO=COUNT=5', 'FREQ=DAILY;COUNT=5;COUNT=6', 'FREQ=DAILY;;COUNT=5']) {
      expect(one('UID:a', 'DTSTART:20270112T160000Z', `RRULE:${rule}`)).not.toHaveProperty('recurrence')
    }
  })

  it('takes a rule that ends in a semicolon', () => {
    expect(one('UID:a', 'DTSTART:20270112T160000Z', 'RRULE:FREQ=WEEKLY;')).toMatchObject({ recurrence: 'FREQ=WEEKLY' })
  })

  it('is gone when the whole series is cancelled', () => {
    expect(read(calendar(event(...lesson, 'STATUS:CANCELLED'))).events).toEqual([])
  })
})

describe('which events are kept', () => {
  it('leaves out what ended before, and rules that ended', () => {
    const { events } = read(calendar(
      event('UID:old', 'DTSTART:20250101T100000Z', 'DTEND:20250101T110000Z'),
      event('UID:ended', 'DTSTART:20240101T100000Z', 'RRULE:FREQ=WEEKLY;UNTIL=20250101T000000Z'),
      event('UID:goes on', 'DTSTART:20240101T100000Z', 'RRULE:FREQ=WEEKLY'),
      event('UID:recent', 'DTSTART:20260601T100000Z'),
    ))
    expect(events.map(({ key }) => key)).toEqual(['goes on', 'recent'])
  })

  it('leaves out a rule that ended by its count, and keeps one that may still go on', () => {
    const series = (rule: string, start = '20200106T100000Z') => read(calendar(event('UID:a', `DTSTART:${start}`, `RRULE:${rule}`))).events.length
    expect(series('FREQ=WEEKLY;COUNT=3')).toBe(0)
    expect(series('COUNT=10;BYDAY=MO,WE;INTERVAL=2;FREQ=WEEKLY')).toBe(0)
    expect(series('FREQ=DAILY;COUNT=5')).toBe(0)
    for (const rule of ['FREQ=WEEKLY;COUNT=400', 'FREQ=WEEKLY;INTERVAL=40;COUNT=10', 'FREQ=DAILY;BYMONTH=2;BYMONTHDAY=29;COUNT=3', 'FREQ=YEARLY;COUNT=10']) expect(series(rule), rule).toBe(1)
    expect(series('FREQ=WEEKLY;COUNT=3', '20261201T100000Z')).toBe(1)
  })

  it('keeps what comes next when there are too many, and says how many are left out', () => {
    const { events, leftOut } = read(calendar(...Array.from({ length: 12 }, (_, month) => event(`UID:${month + 1}`, `DTSTART:2027${String(month + 1).padStart(2, '0')}02T100000Z`))), { most: 3 })
    expect(events.map(({ key }) => key)).toEqual(['2', '3', '4'])
    expect(leftOut).toBe(9)
  })

  it('takes the latest version of an event the file holds twice', () => {
    const { events } = read(calendar(event('UID:a', 'SEQUENCE:3', 'SUMMARY:new', 'DTSTART:20270202T100000Z'), event('UID:a', 'SEQUENCE:1', 'SUMMARY:old', 'DTSTART:20270201T100000Z')))
    expect(events.map(({ summary }) => summary)).toEqual(['new'])
  })

  it('never brings back an older version, also when it comes later in the file or was cancelled since', () => {
    const latest = (...more: string[]) => read(calendar(event('UID:a', 'SEQUENCE:2', 'SUMMARY:new', 'DTSTART:20270201T100000Z', ...more), event('UID:a', 'SEQUENCE:1', 'SUMMARY:old', 'DTSTART:20270201T100000Z'))).events.map(({ summary }) => summary)
    expect(latest()).toEqual(['new'])
    expect(latest('STATUS:CANCELLED')).toEqual([])
  })

  it('keeps every event of a file that gives all of them the same UID', () => {
    const { events } = read(calendar(event('UID:same', 'SUMMARY:one', 'DTSTART:20270201T100000Z'), event('UID:same', 'SUMMARY:two', 'DTSTART:20270202T100000Z')))
    expect(events.map(({ summary }) => summary)).toEqual(['one', 'two'])
    expect(new Set(events.map(({ key }) => key)).size).toBe(2)
  })

  it('knows an event without a UID by its words and its start', () => {
    const text = calendar(event('SUMMARY:one', 'DTSTART:20270201T100000Z'), event('SUMMARY:two', 'DTSTART:20270201T100000Z'))
    expect(read(text).events.map(({ key }) => key)).toEqual(['one 2027-02-01T10:00:00.000Z', 'two 2027-02-01T10:00:00.000Z'])
    expect(read(text, { timeZone: 'Asia/Tokyo' }).events.map(({ key }) => key)).toEqual(read(text).events.map(({ key }) => key))
  })
})

describe('a file that cannot be trusted', () => {
  const refused = (text: string) => {
    try {
      read(text)
    }
    catch (error) {
      return error instanceof CalendarError ? error.code : error
    }
    return undefined
  }

  it('refuses what is no calendar', () => {
    for (const text of ['', '  \r\n', '<!doctype html><title>Sign in</title>', '{"events":[]}', `Hello\r\n${calendar()}`]) expect(refused(text)).toBe('not_a_calendar')
  })

  it('refuses a file that stops halfway, whose missing events would look deleted', () => {
    const whole = calendar(event('UID:a', 'DTSTART:20270116T091500Z'), event('UID:b', 'DTSTART:20270117T091500Z'))
    expect(refused(whole.slice(0, whole.indexOf('UID:b')))).toBe('incomplete')
  })

  it('counts events it cannot read and keeps the others', () => {
    const { events, unreadable } = read(calendar(
      event('UID:1'), event('UID:2', 'DTSTART:garbage'), event('UID:3', 'DTSTART:20270231T100000Z'), event('UID:4', 'DTSTART:99990101T100000Z'),
      event('UID:ok', 'this line is nonsense', 'DTSTART:20270201T100000Z'),
    ))
    expect(events.map(({ key }) => key)).toEqual(['ok'])
    expect(unreadable).toBe(4)
  })

  it('counts an event that never ends in the file', () => {
    const open = 'BEGIN:VEVENT\r\nUID:open\r\nDTSTART:20270201T100000Z'
    const ok = event('UID:ok', 'DTSTART:20270201T100000Z')
    for (const text of [calendar(ok, open), calendar(open, ok), calendar(open, 'BEGIN:VALARM', ok)]) {
      const { events, unreadable } = read(text)
      expect([events.map(({ key }) => key), unreadable]).toEqual([['ok'], 1])
    }
  })

  it('turns HTML into words and never keeps an address that runs something', () => {
    const { description, url, summary } = one('UID:a', 'DTSTART:20270201T100000Z', 'SUMMARY:<b>Party</b> <script>alert(1)</script>', 'DESCRIPTION:<p>Bring &amp; share</p><a href="javascript:alert(1)">here</a>', 'URL:javascript:alert(1)')
    expect(summary).toBe('Party alert(1)')
    expect(description).toBe('Bring & share\nhere')
    expect(url).toBeUndefined()
  })

  it('leaves out characters that hide or turn text around, and cuts what is too long', () => {
    expect(one('UID:a', 'DTSTART:20270201T100000Z', 'SUMMARY:a\u0000b\u202Ec').summary).toBe('abc')
    expect(one('UID:a', 'DTSTART:20270201T100000Z', `SUMMARY:${'😀'.repeat(5_000)}`).summary.length).toBeLessThanOrEqual(500)
    expect(one('UID:a', 'DTSTART:20270201T100000Z', `SUMMARY:a${'😀'.repeat(5_000)}`).summary.isWellFormed()).toBe(true)
  })

  it('refuses a file that holds too much whole, because the part it would leave out would look deleted', () => {
    expect(refused(calendar(...Array<string>(20_001).fill(event('DTSTART:20270201T100000Z'))))).toBe('too_large')
    const series = Array.from({ length: 60 }, (_, i) => event(`UID:${i}`, 'DTSTART:20270201T100000Z', `RDATE:20270301T100000Z${',20270301T100000Z'.repeat(899)}`))
    expect(refused(calendar(...series))).toBe('too_large')
  })

  it('refuses blocks inside blocks without end', () => {
    expect(refused(calendar(...Array<string>(20).fill('BEGIN:VEVENT')))).toBe('not_a_calendar')
  })

  it('reads hostile files of five megabytes in seconds', { timeout: 60_000 }, () => {
    const size = 5 * 1024 * 1024
    const fill = (part: string) => part.repeat(Math.floor(size / part.length))
    const files = {
      empty: fill('\n'),
      folded: calendar(event('UID:a', 'DTSTART:20270201T100000Z', `SUMMARY:x${fill('\r\n y')}`)),
      tags: calendar(event('UID:a', 'DTSTART:20270201T100000Z', `DESCRIPTION:<b>${fill('<')}`)),
      small: calendar(fill(`${event('DTSTART:20270201T100000Z')}\r\n`)),
      series: calendar(fill(`${event('UID:a', 'RECURRENCE-ID:20270201T100000Z', 'DTSTART:20270201T100000Z')}\r\n`)),
      skipped: calendar(event('UID:a', 'DTSTART:20270201T100000Z', 'RRULE:FREQ=DAILY', `EXDATE:20270201T100000Z${fill(',20270201T100000Z')}`)),
      added: calendar(fill(`${event('UID:a', 'DTSTART:20270201T100000Z', `RDATE:20270301T100000Z${',20270301T100000Z'.repeat(999)}`)}\r\n`)),
      opened: calendar(fill('BEGIN:X\r\n')),
      closed: calendar(Array.from({ length: 100_000 }, (_, i) => `BEGIN:X${i}`).join('\r\n'), fill('END:Q\r\n')),
      zones: calendar(...Array.from({ length: 60_000 }, (_, i) => event(`DTSTART;TZID=Zone ${i}:20270201T100000`))),
      capitals: capitals(0),
      words: calendar(...Array.from({ length: 40 }, (_, i) => event(`UID:${i}`, 'DTSTART:20270201T100000Z', `DESCRIPTION:${'<b>long</b> '.repeat(9_000)}`,
        `RDATE:${Array.from({ length: 990 }, (_, day) => new Date(Date.UTC(2027, 2, 1 + day)).toISOString().slice(0, 19).replace(/[-:]/gu, '')).join(',')}`))),
      written: calendar(...yearly('Mine', 1), ...Array.from({ length: 100 }, (_, i) => event(`DTSTART;TZID=Zone ${i}:20270201T100000`)),
        ...Array.from({ length: 19_000 }, (_, i) => event(`UID:${i}`, 'DTSTART;TZID=Mine:20270201T100000'))),
      ancient: calendar(...Array.from({ length: 50 }, (_, i) => yearly(`Zone ${i}`, 20)).flat(), ...Array.from({ length: 5_000 }, (_, i) => event(`UID:${i}`, `DTSTART;TZID=Zone ${i % 50}:20270201T100000`))),
      quoted: ruled(50, part => part.map(line => line.replace('DTSTART:', 'DTSTART;X-A=":":'))),
      spaced: ruled(50, part => part.map(line => line.replace('END:STANDARD', 'END:STANDARD '))),
      inner: ruled(50, part => [part[0]!, 'BEGIN:X', 'DTSTART:20200101T000000', 'END:X', ...part.slice(1)]),
      indented: ruled(50, part => part.flatMap(line => line.startsWith('RRULE') ? ['', `  ${line}`, line] : [line])),
      counted: calendar(event('UID:a', 'DTSTART:20270201T100000Z', `RRULE:FREQ=DAILY;COUNT=5;WKST=MO${'=COUNT'.repeat(150)}=;BYMONTH=1`)),
      ruled: calendar(...Array.from({ length: 50 }, (_, i) => yearly(`Zone ${i}`, 32)).flat(), ...Array.from({ length: 50 }, (_, i) => event(`UID:${i}`, `DTSTART;TZID=Zone ${i}:20270201T100000`))),
    }
    for (const [name, text] of Object.entries(files)) {
      const started = performance.now()
      try {
        read(text)
      }
      catch (error) {
        expect(error, name).toBeInstanceOf(CalendarError)
      }
      const ms = performance.now() - started
      expect(ms, name).toBeLessThan(5_000)
    }
  })

  it('keeps nothing in memory of the names a file made up', { timeout: 60_000 }, () => {
    read(capitals(0))
    const before = process.memoryUsage().rss
    read(capitals(20_000))
    expect(process.memoryUsage().rss - before).toBeLessThan(150 * 1024 * 1024)
  })

  /** One zone in 20,000 mixtures of capitals and small letters. */
  function capitals(from: number): string {
    const letters = [...'america/argentina/comodrivadavia']
    const mixed = (number: number) => letters.map((letter, i) => (number >> (i % 17)) & 1 ? letter.toUpperCase() : letter).join('')
    return calendar(...Array.from({ length: 20_000 }, (_, i) => event(`UID:${i}`, `DTSTART;TZID=${mixed(from + i)}:20270201T100000`)))
  }

  /** Zones with rules since the year 1, each used once, with every part of them written in another way. */
  function ruled(zones: number, change: (part: string[]) => string[]): string {
    const zone = (name: string) => {
      const lines = yearly(name, 20)
      const parts = Array.from({ length: 20 }, (_, i) => change(lines.slice(2 + i * 6, 8 + i * 6)))
      return [...lines.slice(0, 2), ...parts.flat(), 'END:VTIMEZONE']
    }
    return calendar(...Array.from({ length: zones }, (_, i) => zone(`Zone ${i}`)).flat(), ...Array.from({ length: zones }, (_, i) => event(`UID:${i}`, `DTSTART;TZID=Zone ${i}:20270201T100000`)))
  }

  /** A zone of the file's own, like no other, with yearly rules since the year 1. */
  function yearly(name: string, rules: number): string[] {
    const part = (i: number) => ['BEGIN:STANDARD', 'DTSTART:00010101T000000', 'TZOFFSETFROM:+0100', `TZOFFSETTO:+01${String(i + 11)}`, `RRULE:FREQ=YEARLY;BYMONTH=${i % 12 + 1};BYDAY=${i % 4 + 1}SU`, 'END:STANDARD']
    return ['BEGIN:VTIMEZONE', `TZID:${name}`, ...Array.from({ length: rules }, (_, i) => part(i)).flat(), 'END:VTIMEZONE']
  }
})
