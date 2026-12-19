# liar

Liar's dice in the browser, for two to eight players on their own devices. A Vue 3 and Vuex 4 client built with Vite talks to a Node WebSocket server that holds the game.

A player can create a Session and share its link or code so others can join. The Host chooses the starting Counters and starts the Game. Everyone can see the opening roll-off and who takes the first Turn. Players then roll hidden dice, Announce, and Accept (with Rerolls, open or hidden) or Challenge. A player without Counters watches, and the last one with Counters wins. The Host can then play again with the same Session and scoreboard. A player who closes the page or loses the connection keeps their seat: reopening the link in the same browser, or joining by code there again, restores it, and the Game waits. The Host can remove a disconnected player, in the waiting list or during a Game, where the Round is cancelled if it depends on them. "Play again" also leaves out players who are disconnected. Either way they can join as new when no Game is in progress, with no Games won. If the Host disconnects, the next connected player becomes Host. A Session ends after an hour with nobody connected. The screens look like a late-night bar table ([design](docs/design.md)). See [the first-release plan](docs/first-release.md) for what follows.

## Node version

Node 24 (see `.nvmrc`). The minimum is 22.13.

## Project setup
```
npm ci
```

### Compiles and hot-reloads for development
Serves the client and the game server on http://localhost:8080
```
npm run serve
```

### Compiles and minifies for production
```
npm run build
```

### Previews the production build, with the game server
```
npm run preview
```

### Runs the production server
After `npm run build`, serves the built client and the game server on one port: `PORT`, or 8080 by default, with a health check at `/health`. `Dockerfile` builds the same into a container. Publishing a stable GitHub release deploys it to Coolify, as [docs/deployment.md](docs/deployment.md) explains. A deployment or restart ends all Sessions.
```
npm start
```

### Runs the tests
Server and deployment script tests with Vitest, then browser tests with Playwright and axe-core at phone size. The browser tests need Playwright's Chromium, installed once per machine:
```
npx playwright install chromium
npm test
```
`npm run test:server` and `npm run test:browser` run one kind only.

### Lints and fixes files
```
npm run lint
```

## Local smoke test

Follow the Verification section in [AGENTS.md](AGENTS.md#verification).
