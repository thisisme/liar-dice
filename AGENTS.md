# liar-dice

## Goal

A browser liar's dice game for two to eight players, each on their own device: a Vue 3 and Vuex 4 client built with Vite, and a Node WebSocket server (`ws`) in `server/` that holds the game. So far players can create and join a Session and see its waiting list. Keep the game rules and interface as they are unless the task asks to change them.

## First release

Before planning or building a feature, read `docs/first-release.md` (agreed rules, scope and acceptance checks), `GLOSSARY.md` (game terms) and `docs/adr/`. The Goal, Verification and Known behaviour sections here describe the current code: update them in the change that makes them untrue.

## Setup

Node version: `.nvmrc` (minimum in `package.json` `engines`).

```
npm ci
npx playwright install chromium   # once per machine, for the browser tests
npm run serve                     # client and game server on http://localhost:8080
```

`npm run serve` and `npm run preview` both run the game server inside Vite, at `/ws` on the same port (see `vite.config.mjs`).

## Verification

A change is verified when all of these pass:

1. `npm ci` from a checkout without `node_modules`.
2. `npm run build`.
3. `npx eslint .` (`npm run lint` rewrites files).
4. `npm test`: Vitest server tests, then Playwright browser tests at phone size with the axe-core accessibility check.
5. One Session by hand, on `npm run preview` after the build, with three separate browser profiles or private windows:
   - The first creates a Session with a name and sees "Waiting for players", a five-letter code and a link.
   - The second opens the link, and the third types the code on the front page; each joins with a name.
   - Every window shows the same players in joining order, with the creator marked as host.
   - A name already in the Session, in any case, is refused next to the name field.

Report any step you could not run, in the PR body.

## Known behaviour

Gaps that later first-release issues close. Change them only when the task is about them.

- A player who closes or reloads the page keeps their place in the waiting list, with no way back to it and no sign that they left.
- Sessions stay in memory until the server restarts.
- The waiting list has no start button: nobody can start a Game yet.

## Conventions

- The default branch is `main`.
- Style: `.editorconfig` and `eslint.config.mjs`. Components use the Options API.
- Tests act as a player would and check only what players receive or see. Server tests go through the WebSocket interface with `tests/server/player-device.js`; browser tests use one browser context per player.
- Accessibility: new and changed interface meets WCAG 2.2 AA.

## Shared skills

Installed per machine, not in this repo (`~/.claude/skills/` for Claude, `~/.agents/skills/` for other agents). Skip any that is missing and say so.

- `diagnosing-bugs`: something is broken or slow.
- `tdd`: building or fixing test-first.
- `code-review`: reviewing a branch before a PR.
- `pr`: writing a PR body.
- `writing-for-agents`: editing this file.

`implement` can only be started by a user. An unattended worker reads its `SKILL.md` instead.

Hub-run unattended executions also follow `/opt/ai-workers/software-factory/WORKFLOW.md`.

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues for this repo. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
