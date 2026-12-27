/** How to find a calendar's link, for each place people keep one. */
import type { Source } from '../../../shared/api.ts'
import type { Step } from '../components/HelpPicture.vue'

export interface Help {
  steps: Step[]
  tip: string
  /** The page of the calendar app where the steps start. */
  open?: { name: string, address: string }
  /** The steps do not work on a phone. */
  computerOnly?: true
}

export const HELP: Record<Source, Help> = {
  google: {
    steps: [
      { title: 'Settings for my calendars', press: 'Family trips', icon: 'calendar', lines: [[70], [55, 64]], text: 'Choose your calendar in the list on the left.' },
      { press: 'Integrate calendar', lines: [[60, 80], [72, 50]], text: 'Choose *Integrate calendar*.' },
      { label: 'Secret address in iCal format', press: '••••••••••••', after: 'copy', lines: [[52], [78]], text: 'Copy the *Secret address in iCal format*.' },
    ],
    tip: 'Google shows this link on a computer only. Keep it to yourself: whoever has it can read this calendar.',
    open: { name: 'Open Google’s settings', address: 'https://calendar.google.com/calendar/r/settings' },
    computerOnly: true,
  },
  outlook: {
    steps: [
      { title: 'Calendar', press: 'Shared calendars', lines: [[60], [66, 48]], text: 'In Settings, choose *Calendar*, then *Shared calendars*.' },
      { title: 'Publish a calendar', press: 'Can view all details', after: 'open', lines: [[], [44]], button: 'Publish', text: 'Pick your calendar and *Can view all details*. Choose *Publish*.' },
      { label: 'ICS', press: 'https://outlook…ics', after: 'copy', lines: [[70], [60]], text: 'Copy the *ICS* link, not the HTML one.' },
    ],
    tip: 'No Publish button? Your work or school may have switched it off.',
    open: { name: 'Open Outlook’s settings', address: 'https://outlook.live.com/calendar/0/options/calendar/SharedCalendars' },
  },
  apple: {
    steps: [
      { title: 'iCloud', press: 'Family trips', icon: 'calendar', after: 'info', lines: [[60], [66, 48]], text: 'Choose the round button beside your calendar.' },
      { title: 'Family trips', press: 'Public Calendar', after: 'switch', lines: [[70], [52]], text: 'Switch on *Public Calendar*.' },
      { title: 'Public Calendar', press: 'Copy link', icon: 'link', lines: [[82], [40]], text: 'Choose *Copy*.' },
    ],
    tip: 'You need a computer or tablet. Whoever has the link can read this calendar.',
    open: { name: 'Open iCloud Calendar', address: 'https://www.icloud.com/calendar/' },
    computerOnly: true,
  },
  web: {
    steps: [
      { title: 'School calendar', press: 'Subscribe', icon: 'subscribe', lines: [[84, 60], [48]], text: 'On their calendar page, look for *Subscribe*, *iCal* or *Export*.' },
      { press: 'Copy link address', icon: 'link', lines: [[60], [74, 52]], text: 'Right-click it, or press it long on a phone, and copy the link.' },
    ],
    tip: 'The right link often ends in .ics or starts with webcal://.',
  },
}
