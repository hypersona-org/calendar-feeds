/** What the made-up Hypersona keeps: the part of Linked Web Storage that this app uses, with documents in JSON-LD. */
import { EVENT, SYNCED_CALENDAR, type EventData, type SyncedCalendarData } from '../src/server/calendars/kinds.ts'

const KINDS = [EVENT, SYNCED_CALENDAR]
const CONFORMS_TO = 'http://purl.org/dc/terms/conformsTo'
const JSON_LD = { 'Content-Type': 'application/ld+json' }

interface Item { container: string, kind?: string, text: string, title?: string, version: number }

const json = (body: unknown, status = 200, headers: Record<string, string> = JSON_LD) => new Response(JSON.stringify(body), { status, headers })
const gone = () => json({ title: 'Not Found' }, 404)

export class FakeStorages {
  readonly items = new Map<string, Item>()
  /** The writes that were done, as method and address. */
  readonly writes: string[] = []
  /** Asked before each request to a storage: an answer it gives comes in place of the real one. */
  before: ((request: Request) => Response | undefined) | undefined
  /** The answers to writes that carry a key, so that the same write is done once. */
  readonly #once = new Map<string, { id: string, text: string }>()
  readonly #base: string

  constructor(base: string) {
    this.#base = base
  }

  /** The data of every document of a kind in a storage. */
  all<T = EventData>(storage: string, kind: { iri: string } = EVENT): (T & { '@id': string })[] {
    return [...this.items].filter(([id, item]) => item.kind === kind.iri && id.startsWith(within(storage)))
      .map(([id, item]) => ({ ...JSON.parse(item.text) as T, '@id': id }))
  }

  calendars(storage: string): (SyncedCalendarData & { '@id': string })[] {
    return this.all<SyncedCalendarData>(storage, SYNCED_CALENDAR)
  }

  /** The folders for events. */
  folders(storage: string): { id: string, title: string | undefined }[] {
    return [...this.items].filter(([id, item]) => item.kind === undefined && item.title !== 'Synced calendars' && id.startsWith(within(storage))).map(([id, { title }]) => ({ id, title }))
  }

  folder(storage: string, title: string): string {
    const id = `${within(storage)}${crypto.randomUUID()}`
    this.items.set(id, { container: rootOf(storage), text: '', title, version: 1 })
    return id
  }

  /** What a person or another app does in Hypersona. */
  change(id: string, change: object): void {
    const item = this.items.get(id)!
    item.text = JSON.stringify({ ...JSON.parse(item.text) as object, ...change })
    item.version++
  }

  /** Deletes a document, or a folder with everything in it. */
  delete(id: string): void {
    this.items.delete(id)
    for (const [inside, { container }] of this.items) if (container === id) this.delete(inside)
  }

  async answer(request: Request, storage: string): Promise<Response> {
    const { pathname, origin } = new URL(request.url)
    const id = `${origin}${pathname}`
    if (pathname === '/shapes') return json({ packages: [{ ...EVENT.package, shapes: KINDS.map(({ name, iri }) => ({ name, iri, context: `${this.#base}/shapes/calendar/1.2.0/${name}.context.jsonld` })) }] })
    const kind = KINDS.find(({ name }) => pathname.endsWith(`/${name}.context.jsonld`))
    if (kind) return json({ '@context': contextOf(kind) })
    const instead = this.before?.(request)
    if (instead) return instead
    // A persona that is not the token's own is not there.
    if (id !== storage && !id.startsWith(storage.replace(/storage$/u, ''))) return gone()
    const root = rootOf(storage)
    if (id === storage) return json({ service: [{ type: 'StorageRoot', serviceEndpoint: root }, { type: 'TypeSearchService', serviceEndpoint: `${storage}/search` }] })
    if (id === `${storage}/search`) {
      const wanted = (await request.json<Record<string, string[]>>())[CONFORMS_TO]![0]!
      return this.#list(([found, item]) => found.startsWith(within(storage)) && item.kind === wanted.replace(/@1#/u, '@1.2.0#'))
    }
    if (id.endsWith('.meta')) return this.#meta(id, request)
    if (request.method === 'POST') return this.#post(id, storage, request)
    if (id === root && request.method === 'HEAD') return new Response(null, { headers: { ...JSON_LD, Link: `<${id}.meta>; rel="describedby"` } })
    if (id === root) return this.#list(([, { container }]) => container === root)
    const item = this.items.get(id)
    if (!item) return gone()
    const headers = { ...JSON_LD, ETag: `"${item.version}"`, Link: `<${id}.meta>; rel="describedby"` }
    if (request.method === 'HEAD') return new Response(null, { headers })
    if (request.method === 'GET') return item.kind === undefined ? this.#list(([, { container }]) => container === id) : new Response(item.text, { headers })
    if (request.headers.get('If-Match') !== headers.ETag) return json({ title: 'Precondition Failed' }, 412)
    this.writes.push(`${request.method} ${id}`)
    if (request.method === 'DELETE') this.items.delete(id)
    else {
      item.text = await request.text()
      item.version++
    }
    return new Response(null, { status: 204, headers: { ETag: `"${item.version}"` } })
  }

  #list(wanted: (item: [string, Item]) => boolean): Response {
    return json({ items: [...this.items].filter(wanted).map(([id, { kind }]) => ({ id, type: [kind === undefined ? 'Container' : 'DataResource'] })) })
  }

  async #meta(id: string, request: Request): Promise<Response> {
    const folder = id.slice(0, -'.meta'.length)
    const item = this.items.get(folder)
    if (!item) return gone()
    if (request.method === 'PUT') item.title = JSON.parse(/"(?:[^"\\]|\\.)*"/u.exec(await request.text())![0]) as string
    const text = item.title === undefined ? '' : `<${folder}> <http://purl.org/dc/terms/title> ${JSON.stringify(item.title)} .`
    return new Response(text, { headers: { 'Content-Type': 'text/turtle', 'ETag': '"m"' } })
  }

  async #post(container: string, storage: string, request: Request): Promise<Response> {
    if (container !== rootOf(storage) && !this.items.has(container)) return gone()
    const key = request.headers.get('Idempotency-Key')
    const known = key === null ? undefined : this.#once.get(key)
    const kind = KINDS.find(({ iri }) => request.headers.get('Link')?.includes(`<${iri}>`))
    const text = await request.text()
    if (known && known.text !== text) return json({ title: 'Another request had this key' }, 422)
    const id = known?.id ?? `${within(storage)}${crypto.randomUUID()}`
    if (known === undefined) {
      this.items.set(id, { container, ...(kind ? { kind: kind.iri } : {}), text, version: 1 })
      this.writes.push(`POST ${id}`)
      if (key !== null) this.#once.set(key, { id, text })
    }
    return new Response(null, { status: 201, headers: { Location: id, ETag: '"1"' } })
  }
}

/** As in Hypersona, every document and folder is right under this address. Which folder one is in doesn't show in it. */
function within(storage: string): string {
  return storage.replace(/storage$/u, 'r/')
}

/** The folder that holds all others. */
function rootOf(storage: string): string {
  return `${within(storage)}top`
}

function contextOf({ name, targetClass, properties }: typeof KINDS[number]) {
  return { [name]: targetClass, ...termsOf(properties) }
}

function termsOf(properties: typeof KINDS[number]['properties']): Record<string, unknown> {
  const TYPES: Record<string, string> = { iri: '@id', dateTime: 'http://www.w3.org/2001/XMLSchema#dateTime' }
  return Object.fromEntries(Object.entries(properties).map(([field, property]) => {
    const inside = property.kind === 'node' ? { '@context': { [property.node!.name]: property.node!.targetClass, ...termsOf(property.properties!) } } : {}
    const choices = property.kind === 'enum' ? { '@type': '@vocab', '@context': { ...property.values } } : {}
    return [field, { '@id': property.iri, ...(TYPES[property.kind] ? { '@type': TYPES[property.kind] } : {}), ...inside, ...choices }]
  }))
}
