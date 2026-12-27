# AGENTS.md

Guidance for coding agents (Claude Code reads it through `CLAUDE.md`) and for people new to this repository. Start with [README.md](README.md).

## Commands

```bash
npm ci
npm test         # typecheck, lint, build, unit tests with coverage and the browser tests
npm run unit     # the unit tests only
npm run browser  # the browser and Worker tests only, after npm run build; CHROMIUM_PATH points at a Chromium you already have
npm run dev      # the Worker on http://localhost:8787
```

## Design rules

- **One Worker.** TypeScript, a Hono server and a Vue page. `src/server/` imports nothing of Cloudflare; `src/worker/` hands it what it needs.
- **The person's data stays with the person.** A followed calendar's link, its choices and its events are kept in the person's Hypersona. Here only what the hourly update needs: which personas are connected, what they are called and how the last update went.
- **No token is kept.** The access of a person's visit is given back as soon as the app knows who they are. The app works with its own key, only as long as the person allows it.
- **One person's data never meets another's.** Each person has a database of their own, found by the identifier Hypersona names and nothing that a browser sends.
- **Every log line goes through `src/server/log.ts`.** A fixed event with an error's name, code and status, never its message. A new event goes in the README's table.
- **A calendar's link is a secret.** Whoever has it can read the calendar. It is never logged, never in an error and never sent to the page again after it was added.
- **A calendar file is never trusted.** It is read as text with fixed limits, and nothing in it is run or shown as HTML.
- **A calendar may one day be written to as well.** No name and no stored field may say that events only come in.
- **Do not weaken the page's protections to make something work.** The Content-Security-Policy in `src/server/app.ts` grows by the one source a feature needs, with a test.
- **The screens follow drawings that the owner approved.** A change to what a person sees starts with a new drawing.

## Rules

- One pull request per slice, branched from current `main`, with acceptance criteria and what ran in the body. Conventional Commits. Do not push to `main` and do not merge your own pull request.
- Docs are part of the change.
- Never weaken, skip or delete a test to get green. Say what ran and what did not.
- Synthetic data only, and example addresses under `example`. Never read or print secrets.
- This repository is public: no private repository, internal address or ticket number in code, docs or commits.
