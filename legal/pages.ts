import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { marked } from 'marked'
import type { Plugin } from 'vite'

const FACTS = ['title', 'version', 'date', 'status'] as const

/** One of the texts beside this file, as HTML. The build stops when a line at its top is missing or wrong. */
export function readText(source: string): { title: string, html: string } {
  const [, top, text] = /^---\n(.*?)\n---\n(.*)$/su.exec(source) ?? []
  if (top === undefined || text === undefined) throw new Error('A legal text begins with lines between two ---')
  const lines = new Map(top.split('\n').map(line => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim().replaceAll('"', '')]))
  const [title, version, date, status] = FACTS.map((name) => {
    const value = lines.get(name)
    if (!value) throw new Error(`A legal text misses its ${name}`)
    return value
  }) as [string, string, string, string]
  if (status !== 'draft' && status !== 'published') throw new Error('The status of a legal text is draft or published')
  const day = new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { dateStyle: 'long', timeZone: 'UTC' })
  const draft = status === 'draft' ? '<p class="draft">This is a draft. It is not in force yet.</p>' : ''
  return { title, html: `<h1>${title}</h1><p class="version">Version ${version}, ${day}</p>${draft}${marked.parse(text, { async: false })}` }
}

/** Puts each text in its page: legal/privacy.md in src/web/legal/privacy.html. */
export function legalPages(): Plugin {
  return {
    name: 'legal-pages',
    transformIndexHtml: {
      order: 'pre',
      handler(page, { filename }) {
        if (!page.includes('<!--text-->')) return page
        const { title, html } = readText(readFileSync(join(import.meta.dirname, `${basename(filename, '.html')}.md`), 'utf8'))
        return page.replace('<!--title-->', () => title).replace('<!--text-->', () => html)
      },
    },
  }
}
