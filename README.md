# Calendar Feeds

Every calendar you have, in one place you own. Paste a calendar's link once, and its events stay up to date in your [Hypersona](https://hypersona.org), also while you are away. Calendar Feeds is being built and is not online yet.

## How it works

Calendar Feeds is one Cloudflare Worker: a [Hono](https://hono.dev) server and a [Vue](https://vuejs.org) page. The server reads the calendars you follow every hour and writes their events to the persona and folder you chose. The links and your choices are kept in your own Hypersona, not here.

It is also an example for developers: it shows how a service works on a person's data while that person is away, with a permission they gave and can take back.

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
