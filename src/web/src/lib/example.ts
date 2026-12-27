/** The calendars of the made-up family that the first page shows. */
import type { Calendar, Colour, Happening } from '../../../shared/api.ts'
import { dayOf } from './days.ts'

export function exampleCalendars(now: Date): Calendar[] {
  const at = (day: number, hour: number, title: string): Happening => {
    const start = dayOf(now, day)
    start.setHours(Math.floor(hour), (hour % 1) * 60)
    return { title, start: start.toISOString() }
  }
  const whole = (day: number, days: number, title: string): Happening => ({ title, start: written(dayOf(now, day)), end: written(dayOf(now, day + days)), allDay: true })
  const calendar = (colour: Colour, coming: Happening[]): Calendar => ({ id: colour, name: '', persona: '', folder: '', colour, source: 'web', site: '', state: 'following', coming })
  return [
    calendar('blue', [at(1, 9.5, 'Dentist'), at(2, 12.5, 'Lunch with Noor'), at(3, 11, 'Call the bank')]),
    calendar('orange', [at(0, 10, 'Long run'), at(2, 19, 'Interval training'), at(4, 16, 'Trail run')]),
    calendar('pink', [whole(1, 7, 'School holidays')]),
    calendar('green', [at(4, 19, 'Dinner at Grandma’s'), at(5, 12, 'Family lunch')]),
  ]
}

function written(day: Date): string {
  const two = (value: number) => String(value).padStart(2, '0')
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}T00:00:00Z`
}
