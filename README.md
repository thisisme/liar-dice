# liar

Liar's dice in the browser, for two to eight players on their own devices. A Vue 3 and Vuex 4 client built with Vite talks to a Node WebSocket server that holds the game.

So far, a player can create a Session and share its link or code, and others can join it and see the waiting list. The rest of the first release, described in [docs/first-release.md](docs/first-release.md), is not built yet.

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

### Runs the tests
Server tests with Vitest, then browser tests with Playwright and axe-core at phone size. The browser tests need Playwright's Chromium, installed once per machine:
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
