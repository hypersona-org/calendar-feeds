import { resolve4, resolve6 } from 'node:dns/promises'
import type { Internet } from '../server/link/open.ts'

/** The internet as a Worker reaches it. An answer is never kept in Cloudflare's cache: its address is a secret. */
export const internet: Internet = {
  fetch: (url, options) => fetch(url, { ...options, cache: 'no-store' }),
  resolve: async (host) => {
    const found = await Promise.allSettled([resolve4(host), resolve6(host)])
    return found.flatMap(answer => answer.status === 'fulfilled' ? answer.value : [])
  },
}
