import { once } from 'node:events'
import { createServer, preview } from 'vite'
import { expect, test } from 'vitest'
import WebSocket from 'ws'
import { connectDevice } from './player-device.js'

async function expectRefused (url, protocol) {
  const socket = new WebSocket(url, protocol, { handshakeTimeout: 1000 })
  const [error] = await once(socket, 'error')
  expect(error.message).toBe('Unexpected server response: 404')
}

test.each(['development', 'preview'])('%s routes WebSocket upgrades on the same port', async mode => {
  const options = { host: '127.0.0.1', port: 0 }
  const server = mode === 'development'
    ? await createServer({ server: options })
    : await preview({ preview: options, build: { outDir: 'public' } })
  try {
    if (mode === 'development') await server.listen()
    const { port } = server.httpServer.address()
    const origin = `http://127.0.0.1:${port}`
    const wsOrigin = `ws://127.0.0.1:${port}`
    await expectRefused(`${wsOrigin}/elsewhere`)
    await expectRefused(`${wsOrigin}/elsewhere`, 'vite-hmr')
    await expectRefused(`${wsOrigin}/vite-hmr`)

    const device = await connectDevice(`${wsOrigin}/ws`)
    try {
      expect((await device.create('Bo')).players).toEqual([{ name: 'Bo', host: true, gamesWon: 0 }])
    } finally {
      device.close()
    }

    if (mode === 'development') {
      const client = await (await fetch(`${origin}/@vite/client`)).text()
      const token = client.match(/const wsToken = "([^"]+)"/)?.[1]
      expect(token).toBeTruthy()
      const hmr = new WebSocket(`${wsOrigin}/vite-hmr?token=${token}`, 'vite-hmr', { origin, handshakeTimeout: 1000 })
      try {
        const [message] = await once(hmr, 'message')
        expect(JSON.parse(message)).toEqual({ type: 'connected' })
      } finally {
        hmr.close()
      }

      const ping = new WebSocket(`${wsOrigin}/vite-hmr`, 'vite-ping', { origin, handshakeTimeout: 1000 })
      const [code] = await once(ping, 'close')
      expect(code).toBe(1000)
    } else {
      await expectRefused(`${wsOrigin}/vite-hmr`, 'vite-hmr')
    }
  } finally {
    await server.close()
  }
})
