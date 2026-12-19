// Waits until the game at APP_URL answers its health check (`/health` answers 200 with
// "ok"). The release workflow runs it on the container it builds, and on the public
// address after a deployment (.github/workflows/deploy-release.yml).
//
// Settings, from the environment:
//   APP_URL                 the game's address, such as https://liar.example.com
//   HEALTH_TIMEOUT_SECONDS  how long to wait (300 by default)
//   POLL_INTERVAL_SECONDS   how often to ask (5 by default)

const inActions = process.env.GITHUB_ACTIONS === 'true'

function fail (message) {
  console.error(inActions ? `::error::${message}` : message)
  process.exit(1)
}

function seconds (name, fallback) {
  const value = Number(process.env[name] ?? fallback)
  if (!(value > 0)) fail(`${name} must be a number of seconds above 0.`)
  return value
}

if (!process.env.APP_URL) fail('APP_URL is missing: set it to the address of the game.')
let health
try {
  health = new URL('health', process.env.APP_URL.replace(/\/*$/, '/'))
} catch {
  fail('APP_URL is not a valid address.')
}
const timeout = seconds('HEALTH_TIMEOUT_SECONDS', 300) * 1000
const interval = seconds('POLL_INTERVAL_SECONDS', 5) * 1000

const deadline = Date.now() + timeout
let last
for (;;) {
  try {
    const response = await fetch(health, { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
    const body = (await response.text()).trim()
    if (response.status === 200 && body === 'ok') break
    last = `status ${response.status}`
  } catch (error) {
    last = error.cause?.code ?? error.name
  }
  if (Date.now() >= deadline) fail(`${health} did not answer ok within ${timeout / 1000} seconds (last: ${last}).`)
  await new Promise(resolve => setTimeout(resolve, interval))
}
console.log(`${health} answers ok.`)
