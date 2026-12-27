import { createApp } from '../server/app.ts'
import { log } from '../server/log.ts'
import { readSettings } from '../server/settings.ts'
import { reach } from './hypersona.ts'
import { people, type PersonObject } from './person.ts'

export { PersonObject } from './person.ts'

export interface Env {
  /** The built page (`dist/web`). */
  ASSETS: Fetcher
  PEOPLE: DurableObjectNamespace<PersonObject>
  /** Where the databases are: `eu`. */
  DATABASES: string
  APP_URL: string
  HYPERSONA_URL: string
  COOKIE_KEY: string
  SERVICE_KEY: string
}

let app: ReturnType<typeof createApp> | undefined

export default {
  fetch(request, env, context) {
    app ??= createApp({
      settings: readSettings(env),
      page: asked => env.ASSETS.fetch(asked),
      person: people(env.PEOPLE, env.DATABASES),
      fetch: reach,
      log,
      now: () => new Date(),
    })
    return app.fetch(request, env, context)
  },
} satisfies ExportedHandler<Env>
