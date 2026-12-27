import { createApp } from '../server/app.ts'

export interface Env {
  /** The built page (`dist/web`). */
  ASSETS: Fetcher
}

export default {
  fetch(request, env, context) {
    return createApp({ fetch: page => env.ASSETS.fetch(page) }).fetch(request, env, context)
  },
} satisfies ExportedHandler<Env>
