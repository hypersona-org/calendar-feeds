/** What a browser does with the app's cookies and redirects. */
export class Browser {
  readonly cookies = new Map<string, string>()
  readonly #address: string
  readonly #ask: (request: Request) => Response | Promise<Response>

  constructor(address: string, ask: (request: Request) => Response | Promise<Response>) {
    this.#address = address
    this.#ask = ask
  }

  async go(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers)
    if (this.cookies.size > 0) headers.set('Cookie', [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '))
    if (init.method !== undefined && !headers.has('Origin')) headers.set('Origin', this.#address)
    const answer = await this.#ask(new Request(new URL(path, this.#address), { ...init, headers, redirect: 'manual' }))
    for (const cookie of answer.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/u.exec(cookie)!
      if (/Max-Age=0/iu.test(cookie)) this.cookies.delete(name!)
      else this.cookies.set(name!, value!)
    }
    return answer
  }

  /** Goes to Hypersona by one of the app's addresses, does there what the person does, and comes back. */
  async connect(hypersona: { approve(to: string): string }, path = '/auth/sign-in'): Promise<Response> {
    const away = await this.go(path)
    return this.go(hypersona.approve(away.headers.get('Location')!))
  }
}
