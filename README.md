# Calendar Feeds

Every calendar you have, in one place you own. Paste a calendar's link once, and its events stay up to date in your [Hypersona](https://hypersona.org), also while you are away. Calendar Feeds is being built and is not online yet.

## How it works

Calendar Feeds is one Cloudflare Worker: a [Hono](https://hono.dev) server and a [Vue](https://vuejs.org) page. The server reads the calendars you follow every hour and writes their events to the persona and folder you chose. The links and your choices are kept in your own Hypersona, not here.

It is also an example for developers: it shows how a service works on a person's data while that person is away, with a permission they gave and can take back.

### Signing in, and working while you are away

1. **Connect with Hypersona** sends a person to Hypersona, where they choose a persona and approve what the app may do: read and change their events and synced calendars, also while they are away.
2. When they are back, the app knows who they are and which persona they chose. It gives the access of that visit back at once and keeps no token. Who is signed in is in an encrypted cookie that ends after 12 hours.
3. From then on the app signs in for itself, with a key of its own. The public half is in its client document at `/client.json`, where Hypersona reads it. Hypersona gives access only as long as the person allows it.

`src/server/auth/hypersona.ts` has all of this in one small file, on [`@hypersona-org/sdk`](https://github.com/hypersona-org/sdk).

### What is kept here

Each person has a database of their own, a Cloudflare Durable Object in the EU. It holds the address and the name of each persona they connected, when, whether the app may work while they are away, and when they last signed out. `DELETE /api/me` removes all of it. No calendar link, no event and no token is in it.

### Settings

| Setting | What it is |
| --- | --- |
| `APP_URL` | The app's own address, such as `https://calendars.hypersona.org`. |
| `HYPERSONA_URL` | The Hypersona it works with. |
| `DATABASES` | Where the databases are: `eu`. Cloudflare's local runtime can't keep one in a region, so there it is `anywhere`. |
| `COOKIE_KEY` | Secret. 32 bytes in base64url that encrypt the cookies. A new one signs everyone out. |
| `SERVICE_KEY` | Secret. The private key the app signs in with, a JSON Web Key with a `kid`. |

The app does not start without them, and says which one is wrong but never what it held. The first three are in `wrangler.jsonc`. `npm run keys` makes the two secrets.

### What it logs

A line is one of these events with the name, the code and the status of an error, never its message.

| Event | When |
| --- | --- |
| `connect.not_started` | Hypersona could not be asked to sign someone in. |
| `connect.not_finished` | Someone came back from Hypersona and could not be signed in. |
| `request.failed` | Anything else went wrong while answering. |

## Run it

You need Node 24.

```bash
npm ci
npm run --silent keys > .dev.vars   # once: two secrets of your own, in a file that git ignores
npm run dev      # builds the page and runs the Worker on http://localhost:8787
npm test         # typecheck, lint, build, unit tests with coverage and the browser tests
npm run browser  # the tests of what `npm run build` made: the page in a browser and the Worker in Cloudflare's runtime
```

On your own computer you can open the page, but signing in needs an address that Hypersona can reach, because it reads the client document there. For that, use a tunnel with an HTTPS address and give that address as `APP_URL`.

The browser tests need Chromium once: `npx playwright install chromium`. To use one you already have, set `CHROMIUM_PATH` to it.

| Path | What it holds |
| --- | --- |
| `src/server/` | The server. It knows nothing of Cloudflare. |
| `src/worker/` | The Worker: it gives the server what the platform offers. |
| `src/web/` | The page. |
| `src/shared/api.ts` | What the page and the server say to each other. The server answers the first of these requests; the ones about calendars are still to come. |
| `test/` | The tests. `test/browser/` opens the built page on a computer and a phone, with a made-up family behind it. `test/worker/` runs the built Worker, with a made-up Hypersona (`test/hypersona.ts`) outside it. |

## Report a security problem

Write to support@hypersona.org, and please do not open a public issue.

## Licence

[Apache-2.0](LICENSE)
