import { resolve4, resolve6 } from 'node:dns/promises'
import type { Internet } from '../server/link/open.ts'

/** The internet as a Worker reaches it. An answer is never kept in Cloudflare's cache: its address is a secret. */
export const internet: Internet = {
  fetch: (url, options) => fetch(url, { ...options, cache: 'no-store' }),
  resolve: async (host) => {
    const found = await Promise.all([resolve4(host).catch(none), resolve6(host).catch(none)])
    return found.flat()
  },
}

/** A name can have addresses of one kind only. Any other failure is one: half an answer says nothing about the other half. */
function none(error: unknown): string[] {
  if (['ENODATA', 'ENOTFOUND'].includes((error as { code?: string }).code ?? '')) return []
  throw error
}
