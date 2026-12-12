import { WebSocketServer } from 'ws'
import { createSessions } from './sessions.mjs'

// Adds the game's WebSocket endpoint to an HTTP server. Player devices
// connect to it; this is the only interface they have to the game.
export function attachGameServer (httpServer, { path = '/ws' } = {}) {
  const sessions = createSessions()
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 })

  const onUpgrade = (request, socket, head) => {
    // Compared as text: parsing a malformed request target would throw.
    if (request.url.split('?')[0] === path) {
      wss.handleUpgrade(request, socket, head, ws => wss.emit('connection', ws))
    } else if (httpServer.listenerCount('upgrade') === 1) {
      // Nothing else on this server takes upgrades, as under `vite preview`: refuse
      // and close, or the connection would stay open. Under `npm run serve` they
      // are left to the other listeners, such as Vite's hot reload.
      socket.on('error', () => {})
      socket.once('finish', () => socket.destroy())
      socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
    }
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
