/** The words of an event as plain text. A file can hold anything, and some calendars write HTML in a description. */

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

/** One line or more of plain text, or undefined when nothing is left. */
export function plainText(value: string, longest: number): string | undefined {
  const clean = (/<\/?(?:a|b|br|div|html|i|li|ol|p|span|strong|u|ul)\b[^<>]*>/iu.test(value) ? withoutTags(value) : value)
    .replace(/\r\n?/gu, '\n')
    // Control characters, and the marks that make text read in another order than it is written.
    .replace(/[^\P{Cc}\n\t]|[\u202A-\u202E\u2066-\u2069]/gu, '')
    .replace(/\n{3,}/gu, '\n\n')
    .trim()
  const short = clean.length > longest ? `${clean.slice(0, longest - 1)}…` : clean
  return short === '' ? undefined : short.toWellFormed()
}

function withoutTags(html: string): string {
  return html
    .replace(/<(?:br|\/p|\/div|\/li)\b[^<>]*>/giu, '\n')
    .replace(/<[^<>]*>/gu, '')
    .replace(/&(?:#(\d{1,7})|(\w{2,4}));/gu, (whole, code: string | undefined, name: string | undefined) =>
      code === undefined ? ENTITIES[name!.toLowerCase()] ?? whole : character(Number(code)))
}

function character(code: number): string {
  return code > 0 && code <= 0x10FFFF ? String.fromCodePoint(code) : ''
}

/** A web address an app can safely open, or undefined. */
export function webAddress(value: string): string | undefined {
  if (value.length > 2_000 || !URL.canParse(value)) return undefined
  const url = new URL(value)
  return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined
}
