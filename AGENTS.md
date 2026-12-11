# liar-dice

## Goal

A browser liar's dice game for three players sharing one screen (Vue 3, Vuex 4, Vite). Keep the game rules and interface as they are unless the task asks to change them.

## Setup

Node version: `.nvmrc` (minimum in `package.json` `engines`).

```
npm ci
npm run serve    # http://localhost:8080
```

## Verification

There is no test suite. A change is verified when all of these pass:

1. `npm ci` from a checkout without `node_modules`.
2. `npm run build`.
3. `npx eslint .` (`npm run lint` rewrites files).
4. One complete round in a browser, on `npm run preview` after the build:
   - The page shows "Turn 0", "Mats is playing" and five dice with images.
   - Clicking a die re-throws it and logs the hand name in the console. A second click on the same die logs "Already tossed".
   - "Next person" passes the same dice to Janne, then Martin, and each can throw every die once again.
   - After Martin, the page shows "Turn 1" and "Mats is playing".

Report any step you could not run, in the PR body.

## Known behaviour

These predate the Vue 3 migration. Change them only when the task is about them.

- "New round" calls a `newRound` method that does not exist: it logs a TypeError and changes nothing.
- Every player's `hand` in the store is the same array as the dice on screen, so earlier hands are not kept.
- Hand names are only logged to the console.

## Conventions

- The default branch is `main`.
- Style: `.editorconfig` and `eslint.config.mjs`. Components use the Options API.

## Shared skills

Installed per machine, not in this repo (`~/.claude/skills/` for Claude, `~/.agents/skills/` for other agents). Skip any that is missing and say so.

- `diagnosing-bugs`: something is broken or slow.
- `tdd`: building or fixing test-first. Add a test runner first, as the repo has none.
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
