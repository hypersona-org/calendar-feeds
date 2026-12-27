# Calendar Feeds

Every calendar you have, in one place you own. Paste a calendar's link once, and its events stay up to date in your [Hypersona](https://hypersona.org), also while you are away. Calendar Feeds is being built and is not online yet.

## How it works

Calendar Feeds is one Cloudflare Worker: a [Hono](https://hono.dev) server and a [Vue](https://vuejs.org) page. The server reads the calendars you follow every hour and writes their events to the persona and folder you chose. The links and your choices are kept in your own Hypersona, not here.

It is also an example for developers: it shows how a service works on a person's data while that person is away, with a permission they gave and can take back.

## Run it

You need Node 24.

```bash
npm ci
npm run dev      # builds the page and runs the Worker on http://localhost:8787
npm test         # typecheck, lint, build, unit tests with coverage and the browser tests
npm run browser  # the browser tests only, on the page that `npm run build` made
```

The browser tests need Chromium once: `npx playwright install chromium`. To use one you already have, set `CHROMIUM_PATH` to it.

| Path | What it holds |
| --- | --- |
| `src/server/` | The server. It knows nothing of Cloudflare. |
| `src/worker/` | The Worker: it gives the server what the platform offers. |
| `src/web/` | The page. |
| `src/shared/api.ts` | What the page and the server say to each other. The server does not answer these requests yet. |
| `test/` | The tests. `test/browser/` opens the built page on a computer and a phone, with a made-up family behind it. |

## Report a security problem

Write to support@hypersona.org, and please do not open a public issue.

## Licence

[Apache-2.0](LICENSE)
