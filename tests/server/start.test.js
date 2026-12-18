import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'
import { connectDevice } from './player-device.js'

const start = fileURLToPath(new URL('../../server/start.mjs', import.meta.url))

// Starts the production command as Coolify would, with `env` added to the environment.
function startCommand (env) {
  const process = spawn(globalThis.process.execPath, [start], {
    env: { ...globalThis.process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  let output = ''
  process.stdout.setEncoding('utf8')
  process.stderr.setEncoding('utf8')
  process.stdout.on('data', data => { output += data })
  process.stderr.on('data', data => { output += data })
  const exited = once(process, 'exit').then(([code]) => ({ code, output }))
  const listening = new Promise((resolve, reject) => {
    process.stdout.on('data', () => {
      const port = output.match(/listening on port (\d+)/i)?.[1]
      if (port) resolve(Number(port))
    })
    exited.then(() => reject(new Error(`The server stopped: ${output}`)))
  })
  // A test that expects the command to fail does not wait for it to listen.
  listening.catch(() => {})
  return { process, listening, exited }
}

test('serves the health check and the game on the port given in PORT, and stops cleanly', async () => {
  const server = startCommand({ PORT: '0', HOST: '127.0.0.1' })
  try {
    const port = await server.listening

    const health = await fetch(`http://127.0.0.1:${port}/health`)
    expect(health.status).toBe(200)

    const anna = await connectDevice(`ws://127.0.0.1:${port}/ws`)
    expect((await anna.create('Anna')).players).toEqual([{ name: 'Anna', host: true, gamesWon: 0 }])

    server.process.kill('SIGTERM')
    const { code } = await server.exited
    expect(code).toBe(0)
    expect(await anna.closed()).toBeTypeOf('number')
  } finally {
    server.process.kill('SIGKILL')
  }
})

test.each(['eighty', '-1', '70000', '8080x'])('refuses PORT=%s', async port => {
  const { code, output } = await startCommand({ PORT: port }).exited

  expect(code).not.toBe(0)
  expect(output).toContain(`PORT must be a whole number from 0 to 65535, not "${port}"`)
})
