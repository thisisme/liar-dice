import { WebSocketServer } from 'ws'
import { createSessions } from './sessions.mjs'

// How often each connection is checked. One that has not answered by the next check,
// such as that of a locked phone, is closed.
const CHECK_INTERVAL = 15 * 1000

// Owns upgrades on the public HTTP server. Vite supplies a separate,
// non-listening HTTP server for hot reload in development.
export function attachGameServer (httpServer, { hotReload, rollDie } = {}) {
  const sessions = createSessions(rollDie)
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 })

  // The connections that answered the last check, or opened since.
  const answered = new WeakSet()
  const checks = setInterval(() => {
    for (const ws of wss.clients) {
      if (answered.delete(ws)) ws.ping()
      else ws.terminate()
    }
  }, CHECK_INTERVAL)
  checks.unref()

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
    // The number of the message being handled, which its answer repeats. What a device
    // is sent because of others has none, so it can tell that its own message got lost.
    let answers
    const device = {
      get connected () {
        return ws.readyState === ws.OPEN
      },
      send (message) {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ ...message, answers }))
      },
      close () {
        ws.close()
      }
    }

    answered.add(ws)
    ws.on('pong', () => answered.add(ws))
    ws.on('close', () => sessions.leave(device))

    // ws closes the connection after an error, such as an oversized message.
    // Without a listener the error would stop the whole server.
    ws.on('error', () => {})

    ws.on('message', data => {
      // A connection that is closing can still bring messages. Another may have its seat.
      if (ws.readyState !== ws.OPEN) return
      let id
      let message
      try {
        ({ id, ...message } = JSON.parse(data))
      } catch {
        message = null
      }
      answers = Number.isSafeInteger(id) ? id : undefined
      sessions.receive(device, message, answers)
      answers = undefined
    })
  })

  return {
    close () {
      httpServer.off('upgrade', onUpgrade)
      clearInterval(checks)
      wss.clients.forEach(ws => ws.terminate())
      wss.close()
    }
  }
}
