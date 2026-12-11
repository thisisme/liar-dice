import { WebSocketServer } from 'ws'
import { createSessions } from './sessions.mjs'

// Adds the game's WebSocket endpoint to an HTTP server. Player devices
// connect to it; this is the only interface they have to the game.
export function attachGameServer (httpServer, { path = '/ws' } = {}) {
  const sessions = createSessions()
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 })

  // Other upgrade requests, such as Vite's hot reload, are left alone.
  const onUpgrade = (request, socket, head) => {
    // Compared as text: parsing a malformed request target would throw.
    if (request.url.split('?')[0] !== path) return
    wss.handleUpgrade(request, socket, head, ws => wss.emit('connection', ws))
  }
  httpServer.on('upgrade', onUpgrade)

  wss.on('connection', ws => {
    const device = {
      send (message) {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message))
      }
    }

    // ws closes the connection after an error, such as an oversized message.
    // Without a listener the error would stop the whole server.
    ws.on('error', () => {})

    ws.on('message', data => {
      let message
      try {
        message = JSON.parse(data)
      } catch {
        message = null
      }
      sessions.receive(device, message)
    })
  })

  return {
    close () {
      httpServer.off('upgrade', onUpgrade)
      wss.clients.forEach(ws => ws.terminate())
      wss.close()
    }
  }
}
