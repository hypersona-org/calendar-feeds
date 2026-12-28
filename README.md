# Calendar Feeds

Every calendar you have, in one place you own. Paste a calendar's link once, and its events stay up to date in your [Hypersona](https://hypersona.org), also while you are away. Calendar Feeds is at https://calendars.hypersona.org, and is not open to everyone yet.

## How it works

Calendar Feeds is one Cloudflare Worker: a [Hono](https://hono.dev) server and a [Vue](https://vuejs.org) page. The server reads the calendars you follow every hour and writes their events to the persona and folder you chose. The links and your choices are kept in your own Hypersona, not here.

It is also an example for developers: it shows how a service works on a person's data while that person is away, with a permission they gave and can take back.

### Signing in, and working while you are away

1. **Connect with Hypersona** sends a person to Hypersona, where they choose a persona and approve what the app may do: read and change their events and synced calendars, also while they are away.
2. When they are back, the app knows who they are and which persona they chose. It gives the access of that visit back at once and keeps no token. Who is signed in is in an encrypted cookie that ends after 12 hours.
3. From then on the app signs in for itself, with a key of its own. The public half is in its client document at `/client.json`, where Hypersona reads it. Hypersona gives access only as long as the person allows it.

`src/server/auth/hypersona.ts` has all of this in one small file, on [`@hypersona-org/sdk`](https://github.com/hypersona-org/sdk).

### What is kept here

Each person has a database of their own, a Cloudflare Durable Object in the EU. It holds:

- of each persona they connected: its address and name, when, and whether the app may work while they are away or since when not;
- how the last update of each persona went: when, how often it failed since, and when the next one is;
- when they last signed out, and when they opened a link in the last hour, without which link.

Nothing about a calendar or an event is in it, and no token is kept anywhere. The calendars, with their links, the choices about them and how each of them is going, are in the person's Hypersona, and so are the events. What the page shows is read from there and forgotten again when the app goes to sleep. `DELETE /api/me` ends an update that is under way and removes the whole database. That address needs the person's own session, and the page has no button for it. Whoever asks for removal by mail takes the access of every persona back in Hypersona, and the database is gone after 30 days. What is in Hypersona stays there.

### What is kept in Hypersona

Each calendar is a document of the kind `SyncedCalendar`, which other apps can read and change too. Next to its name, link, folder, colour, time zone and whether it is paused, the app writes three things in it:

| Field | What it holds |
| --- | --- |
| `updates` | The latest ten updates that changed something, began to fail or worked again: how many events were added, changed and removed, how many there are, or what the problem is. |
| `upcoming` | The events that happen in the coming five weeks and the first one after that, a hundred at most. With it the page finds what comes next without reading every event. |
| `syncToken` | What the app noted when it last read the calendar: a hash of the link and of what the calendar said, when that was, and what the website calls that version. It counts only for the same link and for a week. |

`src/server/calendars/going.ts` reads and writes these. Whatever it can't make sense of counts as absent, and so does a moment in the future.

### How a calendar stays up to date

`src/server/calendars/` does this for each person apart, and Cloudflare wakes that person's database when the next persona's time has come.

1. It reads the persona's synced calendars in Hypersona, so a change made there counts: another name, a pause, or that one was deleted.
2. It opens the link of each, and asks only for what is new when the website can tell. When the calendar says the same as the last time, that is all, and nothing is written.
3. Otherwise it reads the events in the calendar's folder, compares and writes what changed. An update that is broken off is simply done again, and no event is added twice. Where several events share a `UID`, each of them is known by its start as well.
4. It writes how it went in the synced calendar.

- Whoever adds, resumes or updates a calendar waits a second and a half for it at most. The update goes on after that, the page asks how it is going, and the app looks after it two minutes later in case Cloudflare ended it.
- Calendars are updated every hour, give or take five minutes. **Update now** works once a minute, and a person opens at most 60 links an hour and follows at most 20 calendars. When other apps added more to a persona, each round updates 20 of them, not always the same.
- What fails is tried again after one hour, two hours, four, up to a day, whether it is one website or Hypersona. The page asks for a new link when the link itself was wrong for a day, or when nothing came for two weeks. After two weeks it is no longer tried.
- Of each calendar the first 2,000 events count, from one year back.
- The website has the last word on its events: a change someone makes to one in Hypersona, or an event they delete, comes back with the calendar's next change. An event that the person or another app took out of its synced calendar is left alone, and so are the people who were added to one.
- Deleting the folder in Hypersona pauses its calendar. Resuming makes a new folder.
- A calendar's name, colour and folder can be changed. Hypersona can't move a document, so for another folder each event is written there and then deleted from the old one, and gets a new address. Until all of them are there `syncToken` holds the folders they come from, so a move that is broken off goes on with the next update.
- Following a calendar again takes over the events that stayed.
- Without the person's permission no website is asked anything, and Hypersona only once a day whether the app may work again. The page can't show that persona's calendars then. After 30 days without it the persona is removed here, and with the last persona the whole database.

### How often someone may try

Hypersona counts what it is asked by the address it comes from, and everyone who uses this app comes from Cloudflare's. So each visitor may open an address under `/auth/` ten times a minute, and is told to try again later after that, before Hypersona is asked anything. When the counting itself fails, everyone is let through. IPv6 addresses of the same /64 count as one visitor.

### Settings

| Setting | What it is |
| --- | --- |
| `APP_URL` | The app's own address, such as `https://calendars.hypersona.org`. |
| `HYPERSONA_URL` | The Hypersona it works with. |
| `HYPERSONA_VERIFICATION` | Shows Hypersona who registered the app, before it is reviewed. Hypersona gives the value, `hsv_...`, to its developer. It is not a secret: it is in `/client.json`. Empty until then. |
| `DATABASES` | Where the databases are: `eu`. Cloudflare's local runtime can't keep one in a region, so there it is `anywhere`. |
| `COOKIE_KEY` | Secret. 32 bytes in base64url that encrypt the cookies. A new one signs everyone out. |
| `SERVICE_KEY` | Secret. The private key the app signs in with, a JSON Web Key with a `kid`. |

The app does not start without them, apart from `HYPERSONA_VERIFICATION`, and says which one is wrong but never what it held. The first four are in `wrangler.jsonc`. `npm run keys` makes the two secrets.

### What it logs

A line is one of these events with the name, the code and the status of an error, never its message.

| Event | When |
| --- | --- |
| `connect.not_started` | Hypersona could not be asked to sign someone in. |
| `connect.not_finished` | Someone came back from Hypersona and could not be signed in. |
| `request.failed` | Anything else went wrong while answering. |
| `link.refused` | Someone gave a link that can't be followed. The code says why, and the status is what the website answered. Which link it was is never written. |
| `update.failed` | An update could not be finished. It is tried again after one hour, two hours, four, up to a day. |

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

The Belgian public holidays, for who has no link at hand, are worked out in `src/server/calendar/holidays.ts` and come from no website.

### What an update changes

`planUpdate` in `src/server/update/plan.ts` compares what a calendar tells now with its events in Hypersona. An event only goes when the calendar shows that it is gone:

- What has begun stays, because many websites list only what comes from today on, or from last week on. So an event that is deleted there after it began stays here.
- A series without an end goes as soon as the calendar leaves it out. One that ends on a day or after a number of times goes when the calendar still tells about something that was over before the series began.
- What the reader could not read, or had no room for, stays. When an event that cannot be read has no name (`UID`), nothing goes that time.
- An empty calendar never takes anything away.
- When more than half of the events are missing, and at least five, nothing is added or taken away. After a week the calendar is believed.
- An event that says the same under another name is the same event.

Known: a website that numbers its events anew at each reading, so that `event-1` is always the next one, overwrites an event that is over with the one that took its number.

## Run it

You need Node 24.

```bash
npm ci
npm run --silent keys > .dev.vars   # once: two secrets of your own, in a file that git ignores
npm run dev      # builds the page and runs the Worker on http://localhost:8787
npm test         # typecheck, lint, build, unit tests with coverage and the browser tests
npm run browser  # the tests of what `npm run build` made: the page in a browser and the Worker in Cloudflare's runtime
```

On your own computer you can open the page, but signing in needs an address that Hypersona can reach, because it reads the client document there. For that, use a tunnel with an HTTPS address, such as `https://feeds.example.org`:

```bash
npm run dev -- --var APP_URL:https://feeds.example.org
```

Let the tunnel send `Host: localhost:8787` to the app. With its own name there, `wrangler dev` rewrites the `Origin` of each request, and the app refuses every change.

The browser tests need Chromium once: `npx playwright install chromium`. To use one you already have, set `CHROMIUM_PATH` to it.

| Path | What it holds |
| --- | --- |
| `src/server/` | The server. It knows nothing of Cloudflare. |
| `src/worker/` | The Worker: it gives the server what the platform offers. |
| `src/web/` | The page. |
| `src/shared/api.ts` | What the page and the server say to each other. |
| `test/` | The tests. `test/browser/` opens the built page on a computer and a phone, with a made-up family behind it. `test/worker/` runs the built Worker, with a made-up Hypersona (`test/hypersona.ts` and `test/storages.ts`) outside it. `test/world.ts` puts the whole app together with a clock of its own. |

## Put it online

Merging the pull request that release-please keeps open makes a release (`.github/workflows/release.yml`). It puts nothing online: for that, the owner starts **Deploy** with the tag, and an older tag goes back to that release (`.github/workflows/deploy.yml`).

Deploy takes its secrets from the GitHub environment `production`. Only the branch `main` may use that environment, and the owner approves each run.

| Secret | What it is |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | A token that may edit Workers of the account and the routes of the one zone. |
| `CLOUDFLARE_ACCOUNT_ID` | The Cloudflare account. |
| `COOKIE_KEY`, `SERVICE_KEY` | The app's own two secrets. |

To run a Calendar Feeds of your own, change the address in `wrangler.jsonc` to yours.

## Report a security problem

Write to support@hypersona.org, and please do not open a public issue.

## Licence

[Apache-2.0](LICENSE)
