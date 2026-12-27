# Calendar Feeds

Every calendar you have, in one place you own. Paste a calendar's link once, and its events stay up to date in your [Hypersona](https://hypersona.org), also while you are away. Calendar Feeds is being built and is not online yet.

## How it works

Calendar Feeds is one Cloudflare Worker: a [Hono](https://hono.dev) server and a [Vue](https://vuejs.org) page. The server reads the calendars you follow every hour and writes their events to the persona and folder you chose. The links and your choices are kept in your own Hypersona, not here.

It is also an example for developers: it shows how a service works on a person's data while that person is away, with a permission they gave and can take back.

### How a link is opened

A person pastes any address, and this service opens it. `openLink` in `src/server/link/open.ts` keeps that safe.

- Only a public website is opened: https on its standard port, by name. IP addresses, names of private networks, addresses with a password in them and Hypersona's own domains are refused. `webcal://` and `http://` are opened as https.
- The name is looked up first, and every IP address it has must be public. The request looks the name up again, so a name can change in between. A Worker has no private network that such a change could reach.
- Each address a website sends us on to is checked the same way, five at most.
- It stops at 5 MB or after 10 seconds, counted while the answer comes in.
- The request holds no cookie and nothing about the person. What goes wrong is one of a few fixed words, never the address or what the server said.

## Run it

You need Node 24.

```bash
npm ci
npm run dev      # builds the page and runs the Worker on http://localhost:8787
npm test         # typecheck, lint, build and unit tests with coverage
```

| Path | What it holds |
| --- | --- |
| `src/server/` | The server. It knows nothing of Cloudflare. |
| `src/worker/` | The Worker: it gives the server what the platform offers. |
| `src/web/` | The page. |
| `test/` | The tests. |

## Report a security problem

Write to support@hypersona.org, and please do not open a public issue.

## Licence

[Apache-2.0](LICENSE)
