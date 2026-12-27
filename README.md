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

### How a calendar file is read

`readCalendar` in `src/server/calendar/read.ts` turns an iCalendar file (RFC 5545) into events.

- A repeating event stays one event with its rule. A cancelled or moved time is in its `exceptions`, by the start it had. A moved or added time is an event of its own, and names that start in `occurrence`.
- A rule that repeats by the hour or faster is not followed: the event is shown once.
- Time zones get their IANA name, also from Outlook's names and from rules a file wrote out itself. When nothing says which zone it is, the calendar's own zone is taken, else the person's.
- Descriptions become plain text. Attendees and organizers are not read: they are other people's addresses.
- A file that stops halfway is refused, because its missing events would look deleted. So is one with more than 20,000 events or 50,000 repeated times. An event that cannot be read, or that never ends in the file, is counted and skipped.
- When a file holds an event twice, the one with the highest `SEQUENCE` counts, wherever it is in the file.
- Zone rules a file wrote out count from 1972 on, and a zone with more than 20 of them is not followed.
- "This and all later times" (`RANGE=THISANDFUTURE`) is read as that one time. `EXRULE`, which RFC 5545 dropped, is not read.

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
