import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { readText } from '../../legal/pages.ts'

const top = (status: string, date = '2026-12-04') => `---\ntitle: Terms\nversion: "1.0"\ndate: ${date}\nstatus: ${status}\n---\n`

test('a text becomes a page with its version, and a draft says so', () => {
  expect(readText(`${top('draft')}\nHello *there*.`)).toEqual({
    title: 'Terms',
    html: '<h1>Terms</h1><p class="version">Version 1.0, 4 December 2026</p><p class="draft">This is a draft. It is not in force yet.</p><p>Hello <em>there</em>.</p>\n',
  })
  expect(readText(`${top('published')}\nHello.`).html).not.toContain('draft')
})

test('a text that is not complete stops the build', () => {
  expect(() => readText('Hello')).toThrow('---')
  expect(() => readText(`${top('')}\nHello.`)).toThrow('status')
  expect(() => readText(`${top('final')}\nHello.`)).toThrow('draft or published')
})

test.each(['privacy', 'terms'])('%s has nothing left open once it is published', (name) => {
  const source = readFileSync(join(import.meta.dirname, `../../legal/${name}.md`), 'utf8')
  expect(readText(source).title).not.toBe('')
  if (source.includes('\nstatus: published\n')) expect(source).not.toMatch(/\[[^\]]*\](?!\()/u)
})
