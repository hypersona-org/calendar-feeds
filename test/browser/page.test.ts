import type { Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Calendar } from '../../src/shared/api.ts'
import { AGENDA, BROKEN, DETAILS, EMPTY, FOLDERS, FOUND, HOME, PERSONAS, PROBLEMS, TRIPS } from './family.ts'
import { openSite, SIZES, visit, type Answers, type Site, type Visit } from './site.ts'

const LINK = 'https://calendar.google.com/calendar/ical/family/basic.ics'
let site: Site

beforeAll(async () => { site = await openSite() })
afterAll(() => site.close())

/** Nothing sticks out sideways, and nothing was refused by the Content-Security-Policy or complained about by Vue. */
async function isSound({ page, problems }: Visit): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  expect(problems).toEqual([])
}

const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name })
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
/** Chooses as a person does: by pressing what they see. */
const choose = (page: Page, name: string) => page.locator('label', { has: page.getByRole('radio', { name }) }).click()
const sent = ({ calls }: Visit) => calls.filter(({ method }) => method !== 'GET').map(({ method, path, body }) => body === null ? [method, path] : [method, path, body])

describe.concurrent.each(Object.keys(SIZES) as (keyof typeof SIZES)[])('on a %s', (size) => {
  async function open(answers: Answers, path = '/'): Promise<Visit> {
    return visit(site, size, answers, path)
  }

  async function paste(page: Page, link: string): Promise<void> {
    await button(page, 'Add a calendar').first().click()
    await page.getByLabel('The calendar’s link').fill(link)
    await page.keyboard.press('Enter')
  }

  it('shows someone new what it does, and sends them to Hypersona', async () => {
    const shown = await open({ 'GET /home': 401 })
    await heading(shown.page, 'Every calendar you have').waitFor()
    expect(await shown.page.getByRole('link', { name: 'Connect with Hypersona' }).getAttribute('href')).toMatch(/^\//u)
    await isSound(shown)
  })

  it.each([['someone new', 401], ['someone who is signed in', HOME]])('says that connecting did not work to %s, once', async (_, home) => {
    const shown = await open({ 'GET /home': home }, '/?connect=failed')
    const notice = shown.page.getByText('That did not work')
    await notice.waitFor()
    await isSound(shown)
    expect(new URL(shown.page.url()).search).toBe('')
    await shown.page.reload()
    await heading(shown.page, home === 401 ? 'Every calendar you have' : 'Running club').waitFor()
    expect(await notice.count()).toBe(0)
  })

  it('says that it is not open yet', async () => {
    const shown = await open({ 'GET /home': 401 }, '/?connect=not_open')
    await shown.page.getByText('Calendar Feeds isn’t open yet').waitFor()
    await isSound(shown)
    expect(new URL(shown.page.url()).search).toBe('')
  })

  it('starts with a link, or with the Belgian public holidays', async () => {
    const shown = await open({ 'GET /home': EMPTY, 'POST /look': { problem: 'busy' } })
    await heading(shown.page, 'Which calendar comes first?').waitFor()
    await isSound(shown)
    await button(shown.page, 'Try it with Belgian public holidays').click()
    await shown.page.getByText('This website is too busy right now').waitFor()
    expect(sent(shown)).toEqual([['POST', '/look', { link: 'holidays:be', timeZone: 'Europe/Brussels' }]])
  })

  it('shows the coming days and every calendar, and opens one', async () => {
    const shown = await open({ 'GET /home': HOME, 'GET /calendars/c1': DETAILS })
    await heading(shown.page, size === 'phone' ? 'Coming up' : 'Your coming days').waitFor()
    for (const { name } of HOME.calendars) await heading(shown.page, name).waitFor()
    await shown.page.getByText(/^Christmas holidays/u).waitFor()
    await isSound(shown)
    await shown.page.getByRole('link', { name: AGENDA.name }).click()
    await shown.page.getByText('212 events, updated 12 minutes ago').waitFor()
    await shown.page.goBack()
    await heading(shown.page, 'Shared family').waitFor()
  })

  it('takes a calendar from its link to a persona and a folder', async () => {
    const answers: Answers = { 'GET /home': HOME, 'POST /look': { found: FOUND }, 'GET /personas/p1/folders': FOLDERS, 'GET /personas/p2/folders': FOLDERS, 'POST /calendars': { id: TRIPS.id } }
    const shown = await open(answers)
    const { page } = shown
    await paste(page, LINK)
    await page.getByText('48 events, until August').waitFor()
    await isSound(shown)
    await choose(page, 'Family')
    await button(page, /^Family trips new folder/u).click()
    await choose(page, 'Holidays')
    await choose(page, 'pink')
    answers['GET /home'] = { ...HOME, calendars: [...HOME.calendars, TRIPS] }
    await button(page, 'Add to Family').click()
    await page.getByText('Family trips is in your Family persona').waitFor()
    expect(sent(shown)).toEqual([
      ['POST', '/look', { link: LINK, timeZone: 'Europe/Brussels' }],
      ['POST', '/calendars', { link: LINK, name: 'Family trips', persona: 'p2', colour: 'pink', folder: { id: 'f2' }, timeZone: 'Europe/Brussels' }],
    ])
    await isSound(shown)
  })

  it('makes a new folder with the calendar’s name when none is chosen, and says when adding fails', async () => {
    const shown = await open({ 'GET /home': HOME, 'POST /look': { found: FOUND } })
    await paste(shown.page, LINK)
    await button(shown.page, 'Add to Personal').click()
    await shown.page.getByText('That did not work. Try again in a moment.').waitFor()
    expect(sent(shown).at(-1)).toEqual(['POST', '/calendars', { link: LINK, name: 'Family trips', persona: 'p1', colour: 'sun', folder: { name: 'Family trips' }, timeZone: 'Europe/Brussels' }])
  })

  it('lets the arrow keys go through the folders, and Enter choose one', async () => {
    const shown = await open({ 'GET /home': HOME, 'POST /look': { found: FOUND }, 'GET /personas/p1/folders': FOLDERS })
    const { page } = shown
    await paste(page, LINK)
    await button(page, /^Family trips new folder/u).click()
    await page.getByRole('radio', { name: 'New folder' }).focus()
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('Enter')
    await button(page, /^Holidays$/u).waitFor()
    expect(sent(shown)).toHaveLength(1)
  })

  it.each(['google', 'outlook', 'apple', 'web'])('shows where the link is for %s', async (source) => {
    const shown = await open({ 'GET /home': HOME }, `/?add=${source}`)
    const dialog = shown.page.getByRole('dialog', { name: 'Add a calendar' })
    await dialog.getByRole('listitem').first().waitFor()
    expect(await shown.page.getByLabel('The calendar’s link').evaluate(field => field === document.activeElement)).toBe(true)
    // No step is wider than the dialog either.
    expect(await dialog.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0)
    await isSound(shown)
    await shown.page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
  })

  it('knows the address of a calendar page from a calendar’s link, and does not send it', async () => {
    const shown = await open({ 'GET /home': HOME })
    await paste(shown.page, 'calendar.google.com/calendar/u/0/r/week')
    await shown.page.getByText('That is Google’s page for you, not the calendar’s link').waitFor()
    expect(sent(shown)).toEqual([])
    await isSound(shown)
  })

  it('says what is wrong with a link until it is changed', async () => {
    const shown = await open({ 'GET /home': HOME, 'POST /look': { problem: 'not_a_calendar' } })
    await paste(shown.page, 'https://school.example/')
    const notice = shown.page.getByText('There is no calendar behind this link')
    await notice.waitFor()
    await shown.page.getByLabel('The calendar’s link').fill('https://school.example/agenda.ics')
    await notice.waitFor({ state: 'detached' })
    expect(await shown.page.getByLabel('The calendar’s link').inputValue()).toBe('https://school.example/agenda.ics')
  })

  it('says which calendars need something', async () => {
    const shown = await open({ 'GET /home': PROBLEMS, 'GET /calendars/c2': BROKEN })
    await shown.page.getByText('Family is no longer connected').waitFor()
    await shown.page.getByRole('link', { name: 'Connect Family' }).waitFor()
    await isSound(shown)
    await button(shown.page, 'Add new link').click()
    await heading(shown.page, 'This link stopped working').waitFor()
    await isSound(shown)
  })

  it('takes a new link for a calendar, and keeps a refused one in the field', async () => {
    const answers: Answers = { 'GET /home': PROBLEMS, 'GET /calendars/c2': BROKEN, 'PUT /calendars/c2/link': { problem: 'not_shared' } }
    const shown = await open(answers, '/calendars/c2')
    const field = shown.page.getByLabel('The calendar’s link')
    await field.fill('https://runningclub.example/new.ics')
    await field.press('Enter')
    await shown.page.getByText('This website did not let us in').waitFor()
    expect(await field.inputValue()).toBe('https://runningclub.example/new.ics')
    answers['PUT /calendars/c2/link'] = {}
    answers['GET /calendars/c2'] = { ...BROKEN, state: 'following' }
    await field.press('Enter')
    await heading(shown.page, 'This link stopped working').waitFor({ state: 'detached' })
    expect(sent(shown)).toEqual(Array(2).fill(['PUT', '/calendars/c2/link', { link: 'https://runningclub.example/new.ics' }]))
  })

  it('updates, pauses and resumes a calendar', async () => {
    const answers: Answers = { 'GET /home': HOME, 'GET /calendars/c1': DETAILS, 'POST /calendars/c1/update': 204, 'PATCH /calendars/c1': 204, 'PATCH /calendars/c3': 204 }
    const shown = await open(answers, '/calendars/c1')
    const { page } = shown
    const read = page.waitForResponse('**/api/calendars/c1')
    await button(page, 'Update now').click()
    await read
    answers['GET /calendars/c1'] = { ...DETAILS, state: 'paused' }
    await page.getByRole('switch', { name: 'Keep up to date' }).click()
    await page.getByText('212 events, paused').waitFor()
    await page.getByRole('link', { name: 'Your calendars' }).click()
    await button(page, 'Resume').click()
    await expect.poll(() => sent(shown)).toEqual([
      ['POST', '/calendars/c1/update'],
      ['PATCH', '/calendars/c1', { following: false }],
      ['PATCH', '/calendars/c3', { following: true }],
    ])
    await isSound(shown)
  })

  it('shows a new calendar while its events still come in, and then its events', async () => {
    const { updated, next, ...fresh } = TRIPS
    const adding: Calendar = { ...fresh, coming: [], busy: true, written: { done: 20, of: 48 } }
    const answers: Answers = { 'GET /home': HOME, 'POST /look': { found: FOUND }, 'GET /personas/p1/folders': FOLDERS, 'POST /calendars': { id: TRIPS.id } }
    const shown = await open(answers)
    await paste(shown.page, LINK)
    answers['GET /home'] = { ...HOME, calendars: [adding] }
    await button(shown.page, 'Add to Personal').click()
    await shown.page.getByText('We’re adding Family trips to Family').waitFor()
    await shown.page.getByText(size === 'phone' ? 'Adding its events…' : '48 events').waitFor()
    const bar = shown.page.getByRole('progressbar', { name: 'Adding the events of Family trips' })
    expect(await bar.getAttribute('aria-valuenow')).toBe('20')
    expect(await shown.page.getByText('Nothing planned').count()).toBe(0)
    await isSound(shown)
    // The page asks again by itself, and one answer that fails changes nothing.
    answers['GET /home'] = 500
    await shown.page.waitForResponse(answer => answer.url().endsWith('/api/home') && answer.status() === 500)
    expect(await bar.count()).toBe(1)
    answers['GET /home'] = { ...HOME, calendars: [TRIPS] }
    await shown.page.getByText('Family trips is in your Family persona').waitFor()
    expect(await shown.page.getByText('Train to Ghent').filter({ visible: true }).count()).toBeGreaterThan(0)
    expect(await bar.count()).toBe(0)
    await isSound(shown)
  })

  it('shows the days while the calendars load', async () => {
    const { page, problems } = await open({ 'GET /home': HOME })
    let go = () => {}
    const held = new Promise<void>((resolve) => { go = resolve })
    await page.route('**/api/home', async (route) => {
      await held
      await route.fallback()
    })
    await page.reload({ waitUntil: 'domcontentloaded' })
    await heading(page, size === 'phone' ? 'Coming up' : 'Your coming days').waitFor()
    await page.getByRole('status').getByText('Loading').waitFor()
    expect(await page.getByText('Show more days').count()).toBe(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    expect(problems).toEqual([])
    go()
    await heading(page, 'Shared family').waitFor()
  })

  it('opens a calendar at once with what the overview knows, and the rest when it is there', async () => {
    const answers: Answers = { 'GET /home': HOME, 'GET /calendars/c1': DETAILS }
    const shown = await open(answers)
    const { page } = shown
    let go = () => {}
    const held = new Promise<void>((resolve) => { go = resolve })
    await page.route('**/api/calendars/c1', async (route) => {
      await held
      await route.fallback()
    })
    await page.getByRole('link', { name: 'Sam’s agenda' }).click()
    await heading(page, 'Sam’s agenda').waitFor()
    await page.getByText('Updated 12 minutes ago').waitFor()
    await page.getByText('Dentist').waitFor()
    expect(await page.getByText('None yet').count()).toBe(0)
    await isSound(shown)
    go()
    await page.getByText('212 events, updated 12 minutes ago').waitFor()
    await page.getByText('In the folder Events').waitFor()
  })

  it('switches at once, and back when that did not work', async () => {
    const shown = await open({ 'GET /home': HOME, 'GET /calendars/c1': DETAILS }, '/calendars/c1')
    const { page } = shown
    let go = () => {}
    const held = new Promise<void>((resolve) => { go = resolve })
    await page.route('**/api/calendars/c1', async (route) => {
      await held
      await route.fallback()
    })
    const toggle = page.getByRole('switch', { name: 'Keep up to date' })
    await toggle.click()
    await page.getByText('212 events, paused').waitFor()
    expect(await toggle.getAttribute('aria-checked')).toBe('false')
    go()
    await page.getByRole('alert').getByText('That did not work').waitFor()
    await page.getByRole('switch', { name: 'Keep up to date', checked: true }).waitFor()
  })

  it('changes the name, the colour and the folder of a calendar', async () => {
    const answers: Answers = { 'GET /home': HOME, 'GET /calendars/c1': DETAILS, 'GET /personas/p1/folders': FOLDERS, 'PATCH /calendars/c1': 500 }
    const shown = await open(answers, '/calendars/c1')
    const { page } = shown
    await button(page, 'Change').click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText('212 events in Personal').waitFor()
    // Someone can type at once.
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.type('Sam’s calendar')
    await heading(page, 'Sam’s calendar').waitFor()
    await choose(page, 'green')
    await button(page, 'Events').click()
    await choose(page, 'Holidays')
    await dialog.getByText('The 212 events move along to Holidays.').waitFor()
    await isSound(shown)
    await button(page, 'Save').click()
    await dialog.getByText('That did not work. Try again in a moment.').waitFor()
    answers['PATCH /calendars/c1'] = 204
    answers['GET /calendars/c1'] = { ...DETAILS, name: 'Sam’s calendar', colour: 'green', folder: FOLDERS[1]! }
    await button(page, 'Save').click()
    await dialog.waitFor({ state: 'detached' })
    await page.getByText('In the folder Holidays').waitFor()
    expect(sent(shown)).toEqual(Array(2).fill(['PATCH', '/calendars/c1', { name: 'Sam’s calendar', colour: 'green', folder: { id: 'f2' } }]))
  })

  it('sends only what is different, and offers a new folder', async () => {
    const shown = await open({ 'GET /home': HOME, 'GET /calendars/c1': DETAILS, 'GET /personas/p1/folders': FOLDERS, 'PATCH /calendars/c1': 204 }, '/calendars/c1')
    const { page } = shown
    await button(page, 'Change').click()
    await button(page, 'Save').click()
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    expect(sent(shown)).toEqual([])
    await button(page, 'Change').click()
    await button(page, 'Events').click()
    await choose(page, 'New folder')
    await button(page, 'Save').click()
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    expect(sent(shown)).toEqual([['PATCH', '/calendars/c1', { folder: { name: 'Sam’s agenda' } }]])
  })

  it('says so when Hypersona can’t save or show events', async () => {
    const unread = { coming: [], next: undefined, unread: true } as const
    const answers: Answers = {
      'GET /home': { ...HOME, calendars: [{ ...HOME.calendars[0]!, ...unread }] },
      'GET /calendars/c1': { ...DETAILS, ...unread, updates: [{ at: DETAILS.updates[0]!.at, problem: 'not_saved' }] },
    }
    const shown = await open(answers, '/')
    const words = shown.page.getByText('We can’t show the events right now').filter({ visible: true })
    await words.waitFor()
    await shown.page.getByRole('link', { name: DETAILS.name }).click()
    await shown.page.getByText('Not saved yet').waitFor()
    await words.waitFor()
    expect(await shown.page.getByText('Nothing planned').count()).toBe(0)
    await isSound(shown)
  })

  it('removes a calendar and keeps its events, unless the person wants them gone', async () => {
    for (const events of ['keep', 'delete']) {
      const answers: Answers = { 'GET /home': HOME, 'GET /calendars/c1': DETAILS, [`DELETE /calendars/c1?events=${events}`]: 204 }
      const shown = await open(answers, '/calendars/c1')
      await button(shown.page, 'Remove this calendar').click()
      if (events === 'delete') await shown.page.getByRole('switch', { name: 'Keep the events' }).click()
      await shown.page.getByText(events === 'keep' ? 'They stay in Personal as they are now.' : 'They are deleted from Personal.').waitFor()
      await isSound(shown)
      answers['GET /home'] = { ...HOME, calendars: HOME.calendars.filter(({ id }) => id !== 'c1') }
      await button(shown.page, 'Remove').last().click()
      await heading(shown.page, 'Running club').waitFor()
      expect(await heading(shown.page, AGENDA.name).count()).toBe(0)
      expect(sent(shown)).toEqual([['DELETE', `/calendars/c1?events=${events}`]])
    }
  })

  it('offers no way to add a calendar while no persona is connected', async () => {
    const shown = await open({ 'GET /home': { personas: PERSONAS.map(persona => ({ ...persona, connected: false })), calendars: PROBLEMS.calendars } })
    await shown.page.getByRole('link', { name: 'Connect another persona' }).waitFor()
    expect(await button(shown.page, 'Add a calendar').count()).toBe(0)
    await isSound(shown)
  })

  it('says what to switch on when the only persona may not be updated', async () => {
    const persona = { ...PERSONAS[0]!, connected: false }
    const shown = await open({ 'GET /home': { personas: [persona], calendars: [] } })
    await shown.page.getByText(`${persona.name} is not connected`).waitFor()
    await shown.page.getByText('In Hypersona, switch on “Works while you’re away”.').waitFor()
    expect(await shown.page.getByRole('link', { name: `Connect ${persona.name}` }).getAttribute('href')).toBe(`/auth/connect?persona=${persona.id}`)
    await isSound(shown)
  })

  it('says once that a persona which was just connected may not be updated', async () => {
    const [family, work] = [{ ...PERSONAS[0]!, connected: true }, { ...PERSONAS[1]!, connected: false }]
    for (const calendars of [[], HOME.calendars.filter(({ persona }) => persona === family.id)]) {
      const shown = await open({ 'GET /home': { personas: [family, work], calendars } }, `/?connect=${work.id}`)
      const notice = shown.page.getByText(`${work.name} is not connected`)
      await notice.waitFor()
      await isSound(shown)
      await shown.page.reload()
      await shown.page.getByLabel('Your account').waitFor()
      expect(await notice.count()).toBe(0)
      await shown.page.context().close()
    }
  })

  it('signs out', async () => {
    const shown = await open({ 'GET /home': HOME, 'POST /sign-out': 204 })
    await shown.page.getByLabel('Your account').click()
    await button(shown.page, 'Sign out').click()
    await heading(shown.page, 'Every calendar you have').waitFor()
    expect(sent(shown)).toEqual([['POST', '/sign-out']])
  })

  it('says that a failure is its own, and not the link’s', async () => {
    const answers: Answers = { 'GET /home': HOME, 'GET /calendars/c1': DETAILS, 'POST /look': 500, 'POST /calendars/c1/update': 500 }
    const shown = await open(answers)
    await paste(shown.page, LINK)
    await shown.page.getByText('Something went wrong on our side').waitFor()
    await button(shown.page, 'Close').click()
    await shown.page.getByRole('link', { name: AGENDA.name }).click()
    await button(shown.page, 'Update now').click()
    await shown.page.getByText('That did not work. Try again in a moment.').waitFor()
    await shown.page.getByText('212 events, updated 12 minutes ago').waitFor()
    await isSound(shown)
  })

  it('leads to the first page when the session ended, whatever the person was doing', async () => {
    const answers: Answers = { 'GET /home': HOME, 'GET /calendars/c1': DETAILS, 'POST /look': 401, 'POST /calendars': 401, 'DELETE /calendars/c1?events=keep': 401 }
    const looking = await open(answers)
    await paste(looking.page, LINK)
    await heading(looking.page, 'Every calendar you have').waitFor()
    expect(await looking.page.getByRole('dialog').count()).toBe(0)
    const adding = await open({ ...answers, 'POST /look': { found: FOUND } })
    await paste(adding.page, LINK)
    await button(adding.page, 'Add to Personal').click()
    await heading(adding.page, 'Every calendar you have').waitFor()
    expect(await adding.page.getByRole('dialog').count()).toBe(0)
    const removing = await open(answers, '/calendars/c1')
    await button(removing.page, 'Remove this calendar').click()
    await button(removing.page, 'Remove').last().click()
    await heading(removing.page, 'Every calendar you have').waitFor()
    expect(await removing.page.getByRole('dialog').count()).toBe(0)
  })

  it('leads to the overview when a calendar is not there any more', async () => {
    const shown = await open({ 'GET /home': HOME, 'GET /calendars/c1': 404 }, '/calendars/c1')
    await heading(shown.page, 'Shared family').waitFor()
    expect(new URL(shown.page.url()).pathname).toBe('/')
  })

  it('says when it can’t be reached, and tries again', async () => {
    const answers: Answers = { 'GET /home': 500 }
    const shown = await open(answers)
    await heading(shown.page, 'We can’t reach your calendars').waitFor()
    answers['GET /home'] = HOME
    await button(shown.page, 'Try again').click()
    await heading(shown.page, 'Running club').waitFor()
    expect(await heading(shown.page, 'We can’t reach your calendars').count()).toBe(0)
  })
})

describe.concurrent('with an email address as every name', () => {
  // The name Google gives someone's own calendar: long, and with no place to break it.
  const NAME = 'noor.vandenbroucke1984@mail.example'
  const named = <C extends Calendar>(calendar: C): C => ({ ...calendar, name: NAME, ...('folder' in calendar ? { folder: { id: 'f9', name: NAME } } : {}), coming: calendar.coming.map(event => ({ ...event, title: NAME })), ...(calendar.next ? { next: { ...calendar.next, title: NAME } } : {}) })
  const everywhere: Answers = {
    'GET /home': { personas: PROBLEMS.personas.map(persona => ({ ...persona, name: NAME })), calendars: PROBLEMS.calendars.map(named) },
    'GET /calendars/c1': named(DETAILS),
    'GET /calendars/c2': named(BROKEN),
    'POST /look': { found: { ...FOUND, name: NAME, source: 'web', site: `${NAME.replace('@', '.')}`, next: FOUND.next.map(event => ({ ...event, title: NAME })) } },
    'GET /personas/p1/folders': [...FOLDERS, { id: 'f9', name: NAME }],
  }
  const add = (page: Page) => button(page, 'Add a calendar').first().click()
  const find = async (page: Page) => {
    await add(page)
    await page.getByLabel('The calendar’s link').fill(LINK)
    await page.keyboard.press('Enter')
    await button(page, /^Add to/u).waitFor()
  }
  const screens: [string, Answers, string, (page: Page) => Promise<unknown>][] = [
    ['first page', { 'GET /home': 401 }, '/', page => heading(page, 'Every calendar you have').waitFor()],
    ['start', { 'GET /home': EMPTY }, '/', page => heading(page, 'Which calendar comes first?').waitFor()],
    ['overview', everywhere, '/', page => button(page, 'Add new link').waitFor()],
    ['calendar', everywhere, '/calendars/c1', page => button(page, 'Update now').waitFor()],
    ['calendar with a broken link', everywhere, '/calendars/c2', page => heading(page, 'This link stopped working').waitFor()],
    ['dialog to stop', everywhere, '/calendars/c1', page => button(page, 'Remove this calendar').click()],
    ['dialog to change', everywhere, '/calendars/c1', page => button(page, 'Change').click()],
    ['dialog to add', everywhere, '/', add],
    ['steps to find a link', everywhere, '/?add=google', page => page.getByRole('dialog').waitFor()],
    ['calendar that was found', everywhere, '/', find],
    ['list of folders', everywhere, '/', async (page) => {
      await find(page)
      await page.getByRole('button', { expanded: false }).click()
    }],
  ]

  it.each(screens)('fits the %s on every width', async (_, answers, path, act) => {
    const { page } = await visit(site, 'phone', answers, path)
    await act(page)
    for (const width of [320, 390, 601, 640, 768, 1024]) {
      await page.setViewportSize({ width, height: 800 })
      await expect.poll(() => page.evaluate(sticksOut), { message: `at ${width}` }).toEqual([])
    }
  })
})

/** Runs in the page: the words, fields and buttons that are partly outside the window or their dialog. */
function sticksOut(): string[] {
  const dialog = document.querySelector('dialog[open]')
  const all = [...(dialog ?? document.body).querySelectorAll('button, a, input, label, h1, h2, h3, b, p, span, time')]
  const wide = [document.documentElement, ...dialog ? [dialog] : []].filter(one => one.scrollWidth > one.clientWidth).map(one => one.tagName)
  const out = all.filter((one) => {
    const { left, right, width } = one.getBoundingClientRect()
    // A drawing may run off its edge, and a name that is cut off ends in dots.
    return width > 1 && (left < 0 || right > innerWidth) && !one.closest('[aria-hidden]') && !one.parentElement!.closest('.truncate')
  })
  return [...wide, ...out.map(one => `${one.tagName} ${one.textContent}`)]
}

it.each(Object.keys(SIZES) as (keyof typeof SIZES)[])('shows the legal texts on a %s', async (size) => {
  const shown = await visit(site, size, {}, '/legal/privacy')
  await heading(shown.page, 'Privacy notice').waitFor()
  await isSound(shown)
  await shown.page.getByRole('link', { name: 'Terms', exact: true }).click()
  await heading(shown.page, 'Terms of use').waitFor()
  await isSound(shown)
  await shown.page.context().close()
})
