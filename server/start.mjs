// The production command (`npm start`): serves the built client in `dist` and the game
// on the port in PORT (8080 by default), on every interface unless HOST names one.
// Sessions live only in this process, so stopping it ends them all.
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { startProductionServer } from './production.mjs'

const portText = process.env.PORT ?? '8080'
if (!/^\d+$/.test(portText) || Number(portText) > 65535) {
  console.error(`PORT must be a whole number from 0 to 65535, not "${portText}".`)
  process.exit(1)
}

const root = fileURLToPath(new URL('../dist', import.meta.url))
if (!existsSync(new URL('../dist/index.html', import.meta.url))) {
  console.warn(`There is no build in ${root}, so only the game connection and the health check work. Run "npm run build" first.`)
}

const server = await startProductionServer({
  root,
  port: Number(portText),
  host: process.env.HOST || undefined
})
console.log(`Liar's Dice is listening on port ${server.port}.`)

// Coolify, Docker and Ctrl+C stop the server with one of these.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, async () => {
    await server.close()
    process.exit(0)
  })
}
