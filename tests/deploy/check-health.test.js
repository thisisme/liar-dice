// The release workflow's health check (scripts/check-health.mjs), run as the workflow runs it.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { afterEach, expect, test } from 'vitest'
import { startProductionServer } from '../../server/production.mjs'

const script = fileURLToPath(new URL('../../scripts/check-health.mjs', import.meta.url))

let closers = []
afterEach(async () => {
  await Promise.all(closers.map(close => close()))
  closers = []
})

// A site whose /health answers `answers` in turn, the last one repeated.
async function site (answers) {
  let count = 0
  const server = createServer((request, response) => {
    const [status, body] = answers[Math.min(count++, answers.length - 1)]
    response.writeHead(status, { 'content-type': 'text/plain' })
    response.end(request.url === '/health' ? body : 'not the health check')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  closers.push(() => new Promise(resolve => server.close(resolve)))
  return `http://127.0.0.1:${server.address().port}`
}

async function checkHealth (env) {
  const child = spawn(process.execPath, [script], {
    env: { PATH: process.env.PATH, POLL_INTERVAL_SECONDS: '0.01', ...env },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  let output = ''
  child.stdout.setEncoding('utf8').on('data', data => { output += data })
  child.stderr.setEncoding('utf8').on('data', data => { output += data })
  // After 'close', not 'exit', all the output has arrived.
  const [code] = await once(child, 'close')
  return { code, output }
}

test('passes against the game server once its health check answers ok', async () => {
  const server = await startProductionServer({ root: fileURLToPath(new URL('.', import.meta.url)), port: 0, host: '127.0.0.1' })
  closers.push(() => server.close())

  const { code, output } = await checkHealth({ APP_URL: `http://127.0.0.1:${server.port}/` })

  expect(code, output).toBe(0)
  expect(output).toContain('answers ok')
})

test('waits while the site is not ready yet', async () => {
  const url = await site([[502, 'Bad gateway'], [503, 'starting'], [200, 'ok\n']])

  const { code, output } = await checkHealth({ APP_URL: url })

  expect(code, output).toBe(0)
})

test('fails when the health check does not answer ok in time', async () => {
  const url = await site([[200, 'something else']])

  const { code, output } = await checkHealth({ APP_URL: url, HEALTH_TIMEOUT_SECONDS: '0.2' })

  expect(code).toBe(1)
  expect(output).toContain(`${url}/health did not answer ok within 0.2 seconds`)
  expect(output).toContain('200')
})

test('fails at once without an address', async () => {
  const { code, output } = await checkHealth({})

  expect(code).toBe(1)
  expect(output).toContain('APP_URL')
})
