import { WebSocketServer } from 'ws'
import { createSessions } from './sessions.mjs'

// Owns upgrades on the public HTTP server. Vite supplies a separate,
// non-listening HTTP server for hot reload in development.
export function attachGameServer (httpServer, { hotReload, rollDie } = {}) {
  const sessions = createSessions(rollDie)
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 })

  const onUpgrade = (request, socket, head) => {
    // Compared as text: parsing a malformed request target would throw.
    const path = request.url.split('?')[0]
    const protocol = request.headers['sec-websocket-protocol']
    if (path === '/ws') {
      wss.handleUpgrade(request, socket, head, ws => wss.emit('connection', ws))
      return
    }
    if (hotReload && path === hotReload.path && (protocol === 'vite-hmr' || protocol === 'vite-ping')) {
      if (hotReload.server.emit('upgrade', request, socket, head)) return
    }

    socket.on('error', () => {})
    socket.once('finish', () => socket.destroy())
    socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
  }
  httpServer.on('upgrade', onUpgrade)

  wss.on('connection', ws => {
    const device = {
      get connected () {
        return ws.readyState === ws.OPEN
      },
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
