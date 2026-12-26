# liar-dice

## Goal

A browser liar's dice game for two to eight players, each on their own device: a Vue 3 and Vuex 4 client built with Vite, and a Node WebSocket server (`ws`) in `server/` that holds the game. Players can create and join a Session. The Host can choose starting Counters and start a Game. Every device shows the opening roll-off, play order, Counters and first Turn. Players then play Rounds: roll hidden dice, Announce, Accept (and Reroll, open or hidden) or Challenge. Each throw and Challenge shows a short moment with sound on every device, which each player can mute. Players without Counters watch, the last one with Counters wins, and the Host can play again with the same Session and scoreboard. A player who disconnects keeps their seat, and gets it back by reopening the link or joining by code again in the same browser, unless the Host has removed them or played again in the meantime. The Host can remove a disconnected player, in the waiting list or during a Game: they are then out, and the Round is cancelled if it was their Turn or their Announcement awaits an answer. A player who stays disconnected through the Round they left in and the whole Round after it is dropped when that Round is complete, as if the Host had removed them, before the next starter is chosen, and every device says so. Players dropped at once go in play order, but the last one with Counters stays. There is no timer: while the Game waits for a player (their Turn, or their Announcement awaiting an answer), only the Host can remove them, also when the Host's removal of another player cancels that Round. Removing or dropping a player clears their Counters and Games won, and their scoreboard line. Anyone who joins a Game in progress watches it as an Observer, seeing what every player sees and never hidden dice, and every device names them in a "Watching" line. The Host can remove an Observer from that line, connected or not: they no longer watch, their device is told why, also when they reopen the link, and they can join again only with a name, as anyone new. One who was away and joins again by code in the same browser watches as someone new, or is in the next Game once the winner is named, and is told why until "Play again". A player the Host removed, from that Game or from the waiting list before it, or whom that Game dropped, watches the Game when they reopen the link (under their old name) or join by code again in the same browser, and is told why. When a Round is complete, by a Challenge or a cancellation, and the Game goes on, every Observer is seated last in play order, in the order they came, with as many Counters as the lowest count among players who still have Counters (disconnected ones included) and no Games won; every device says so. Players, including those out but not those removed, and Observers together are never more than eight. An Observer seated during a Game can take the place of a player removed after being seated in that Game, so a Game never has more than eleven seats beyond those it started with. The Host role passes, and "Play again" keeps the players, in play order. Once the winner is named, the Observers, and anyone who joins until "Play again", are players of the next Game at once, shown in a "Next game" line, and one of them can become Host, marked there as Host. "Play again" keeps those who are connected, last in the waiting list. A Session ends after an hour with nobody connected, or when the server restarts. `shared/hands.mjs` ranks Hands for both the server and the client. The screens are a late-night bar table: before changing how anything looks, read `docs/design.md`. Keep the game rules and interface as they are unless the task asks to change them.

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

`npm start` is the production server (`server/start.mjs`): after `npm run build` it serves `dist`, `/ws` and a `/health` check on `PORT` (8080 by default), without Vite. `Dockerfile` builds it into a container. Publishing a stable GitHub release deploys it to Coolify (`.github/workflows/deploy-release.yml`, with `scripts/`); `docs/deployment.md` has the owner's steps. Merges to `main` deploy nothing. Keep the runtime image to `server/`, `shared/`, `dist/` and the production dependencies: the server must not import anything else.

## Verification

A change is verified when all of these pass:

1. `npm ci` from a checkout without `node_modules`.
2. `npm run build`.
3. `npx eslint .` (`npm run lint` rewrites files).
4. `npm test`: Vitest server and deployment script tests, then Playwright browser tests at phone size with the axe-core accessibility check.
5. One Session by hand, on `npm run preview` after the build, with four separate browser profiles or private windows:
   - The first creates a Session with a name and sees "Waiting for players", a five-letter code, a link and why they need another player before they can start.
   - The second opens the link, and the third types the code on the front page; each joins with a name.
   - Every window shows the same players in joining order, with the creator marked as Host.
   - A name already in the Session, in any case, is refused next to the name field, and so is "You".
   - The other players see that the Host starts the Game.
   - The Host sees 3 as the default, picks 1 starting Counter using the keyboard and starts the Game.
   - Every window moves focus to the Game heading and shows the same roll-off, play order, Counters and first Turn.
   - A fourth window opens the link and joins with a new name. It moves focus to the Game heading, says that it is watching this Game, and shows the same roll-off, play order, Counters and Turn, with no buttons to play. Every window shows it in the "Watching" line.
   - The starter rolls and Announces. Only the starter's window shows the dice, until the next player Accepts; then only that player's window does. The fourth window never shows hidden dice.
   - The player who Accepted makes an Open roll of one die: every window shows the result. Then a Hidden roll of two others: the other windows show only how many. The thrown dice cannot be chosen again.
   - Each throw so far showed its moment in every window, and played its sound in each window that was clicked since it was opened: the cup slams on the starter's throw and the Hidden roll, and a die tumbles on the Open roll. With the system setting for reduced motion on, a window shows them without movement. Ticking "Mute sounds" silences only that window, also after reloading it.
   - That player reloads the page: the same dice, Counters and Turn are back. While the page is closed, the other windows show them as disconnected and that the game waits. Reloading the Host's page passes the role to the next connected player, who keeps it.
   - That player is offered only higher Announcements and makes one. The open die stays face up in every window. The next player Challenges.
   - Every window shows the revealed dice, the same result, one Counter fewer for the loser and that the loser is out, until the next starter rolls: the challenger, or the next player with a Counter. Every window also says that the fourth window joins the game last in play order with 1 counter, and shows it there instead of in the "Watching" line.
   - On the Challenge, every window shows the cup lift and a Counter drop into the Pot, with their sounds.
   - The players with Counters, the fourth window among them, play Rounds until one is left. The player who is out watches without seeing hidden dice. After the last Challenge every window names the winner and shows one Game won on the scoreboard, which lists the fourth window too.
   - Only the Host can play again. Every window returns to the waiting list with the same link and the scoreboard, the fourth window is in it last, and the Host starts with another number of Counters.
   - A player other than the Host closes the page on their Turn. Only the Host can remove them. Every window then says that the Round is cancelled, shows that player as out and removed with everyone else's Counters as they were, and gives the next player the Turn. Reopening the link, the removed player watches the Game under their name, is told that the Host removed them, and every window shows them in the "Watching" line.
   - Only the Host's window has a button to remove them from the "Watching" line. The Host removes them with it: their window says that the Host removed them from watching and asks for a name, and no window shows them in the "Watching" line. Reopening the link says so again. They join with a name, watch the Game as someone new, and every window shows them in the "Watching" line again.
   - The next Round is played to a Challenge. Every window then says that the removed player joins the game last in play order with 1 counter, and shows them there under their name, after the line of their removed seat.
   - The other players close their pages too. The Host removes them one by one, and wins once nobody else has Counters.
   - The last player removed reopens the link before the Host plays again: they are told that the Host removed them and that they are in the waiting list for the next game, and the Host's window shows them in a "Next game" line. After "Play again" they are in the waiting list.
   - In another Session of four windows, the Host starts with 2 Counters. The player just before the starter in play order closes the page, and the others play two Rounds, each to a Challenge. After the first, that player is still in, shown as disconnected. After the second, every window says that they were dropped from the game after being away for a whole round, and shows them as out and dropped. Reopening the link, they watch the Game and are told why, and are seated last when the next Round is complete.

Report any step you could not run, in the PR body.

## Known behaviour

Accepted limitations. Change them only when the task is about them.

- Two tabs of one browser that open the same Session, or join it in one of them, within the same millisecond can get equal or reversed numbers (`nextOpening` in `src/seats.js`). The older tab can then take or keep the seat. Reloading the other tab moves the seat there.
- A page whose connection died without the browser noticing can show old hidden dice until it finds out: within about 25 seconds while it is open, as it checks the connection every 15 seconds, or within about 8 seconds of the player returning to it. The player has seen those dice before, but the next player may have Accepted them since.
- Two tabs of one browser that join the same Session under different names at the same time can get a seat each, if neither knows of the other's Join yet. The browser then keeps only one of them. Otherwise a browser has one seat in a Session: joining again gives that seat back, with the name it was first joined with.
- A page plays no sound until the player has touched it or pressed a key on it since it was opened or reloaded, as browsers allow sound only then. The moments still show.
- A browser that blocks site storage, or cannot save to it, cannot keep the key of a seat. Its player is told so before joining, with what to do about it, and on the waiting list, and can still join and play. Closing or reloading the page then loses the seat, and a Game waits for them on their Turn until the Host removes them.
- A player removed from the waiting list, or from a Game before "Play again", whose browser has not yet heard of the removal can join again by code. If that Join is lost on the way to the server, the page cannot tell it from a Join sent before the removal, so it does not send it again: it says that they no longer have a place, and they choose Join again (`invite` in `server/sessions.mjs`). During the Game they were removed from, or the next one if they were removed from the waiting list, such a lost Join instead makes them an Observer under the name they had, not the one they typed.
- A player the Host removed reopens the link while someone else has taken their name, or while eight people are in the Session. They are then not made an Observer yet: they are told that they no longer have a place. Joining again in that browser with a free name, once there is a place, makes them an Observer who is told why.
- A Join that was lost or held up can give a removed player a new seat in the waiting list that they did not ask for again, in two ways:
  - Three tabs of one browser: tab A's Join is lost. Tab B joins with the same name, gets a new seat and closes, and the Host removes it. Tab C then opens the link, is told of the removal and puts tab B's key apart from the keys of seats. When tab A connects again, it no longer has a key that was taken away, so it sends its Join again and gets a seat.
  - A Join by code that has the key of the player's seat is held up on a connection the browser has given up, while the browser gets the seat back on a new connection. The player leaves and the Host removes them. The held-up Join then arrives and gets a new seat, which the server shows as connected until it closes that connection, within about 30 seconds.

  The Host recovers by removing the extra seat once it shows as disconnected. The player can then join again with that name. A tab that has the seat and stays open keeps it, as for any player who joined. If it arrives during the Game they were removed from, or the next one if they were removed from the waiting list, the held-up Join of the second way makes them an Observer instead, with the key of the seat they had, so reopening the link gets them that place, also once a page of theirs has heard of the removal. During any other Game it gives them no place.
- A removed player joins again on purpose and that Join is held up on a connection the browser has given up. Their page connects again, is told of the removal and does not send the Join again, so it says that they no longer have a place. When the held-up Join arrives, it gives them a seat after all, which the others see in the waiting list, shown as connected until the server closes that connection, within about 30 seconds. Reloading the page, or joining again in that browser, gets them that seat, with the name of that Join. But if they have joined again under another name before it arrives, the browser keeps only that newer seat, and the held-up Join makes a second seat that no page has. The Host can remove it once it shows as disconnected.
- A player removed from the waiting list joins again by code before their page hears of the removal, and that Join is held up on a connection the browser has given up. Their page is told of the removal, they join again under another name, and the Host starts the Game. When the held-up Join arrives, it makes an Observer under the name it carried, with a key that browser no longer has, so no page has that place. Every device lists it as watching, and the server shows it as connected until it closes that connection, within about 30 seconds. The Host can remove it from the "Watching" line. Otherwise it is seated as any Observer when the Round is complete, and the Host can then remove it once it shows as disconnected, or "Play again" drops it if the Game ended first.
- A player removed from a Game joins again by code in a tab whose browser has not yet heard of the removal, so its Join carries the key of the removed seat among the keys of seats. The server makes them an Observer with that key, but the answer to that tab is held up on the way. Meanwhile another tab of that browser takes that Observer place and closes, the Host plays again, and the player joins the waiting list in a newer tab, which saves the key of its new seat. When the held-up answer arrives, the older tab saves the key of the removed seat in place of the saved keys (the `session` answer in `src/store/session.js`), so the newer seat's key is lost. A tab that has that seat and stays open keeps it, but reloading it loses it: they are told that they no longer have a place, and the seat stays in the waiting list, shown as disconnected. The Host can remove it, and the player can then join again with that name.
- A player removed from the waiting list opens the link during the Game and becomes an Observer, but closes the page before hearing so, and the Host removes that Observer. Joining again by code in that browser, they watch as someone new and are not told that the Host removed them from watching.
- An Observer the Host removed while they were away joins again by code with a name the game refuses (empty, too long or "You"). They are told only why the name is refused. Joining again with a valid name tells them that the Host removed them from watching.
- An Observer the Host removed while they were away joins again by code, but the answer to that Join is lost, and the Round is complete before their page connects again. They get their place back, seated or in the next game, without being told that the Host removed them from watching.
- A Join from one tab of a browser is held up on the way while another tab of that browser has its seat taken away by the Host, for example as an Observer removed from watching, and joins again with a new name. When the held-up Join arrives, it can give that browser a second seat in two ways. It carries only a key that the server has not recorded as taken away, such as its own proposed key, which the tab that joined again knew of or had lost. Or the Game ended and the Host chose "Play again" in between: the waiting list then takes it whatever keys it carries. Both tabs then have a seat, and are seated when the Round is complete or the next Game starts. The Host can remove the extra seat, as an Observer from the "Watching" line, or as a player once it shows as disconnected, and the player can then join again with that name. While the Game goes on, a held-up Join that carries a key of the removed seat gets no seat once the other tab's Join has been accepted (`outdateKeys` in `server/sessions.mjs`).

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
