import { createServer } from 'node:http'
import { connect as connectTcp } from 'node:net'
import WebSocket, { WebSocketServer } from 'ws'
import { attachGameServer } from '../../server/game-server.mjs'

// Starts a game server on a free port, the same way the app does. With
// otherWebSocketPath, another WebSocket endpoint shares the HTTP server, as
// Vite's hot reload does under `npm run serve`; like Vite's, it handles only its own path.
export async function startGameServer ({ otherWebSocketPath } = {}) {
  const httpServer = createServer()
  const gameServer = attachGameServer(httpServer)
  const other = new WebSocketServer({ noServer: true })
  if (otherWebSocketPath) {
    httpServer.on('upgrade', (request, socket, head) => {
      if (request.url === otherWebSocketPath) other.handleUpgrade(request, socket, head, ws => ws.on('error', () => {}))
    })
  }
  const sockets = new Set()
  httpServer.on('connection', socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  await new Promise(resolve => httpServer.listen(0, '127.0.0.1', resolve))
  const url = `ws://127.0.0.1:${httpServer.address().port}/ws`
  const devices = []

  return {
    // Sends a raw WebSocket upgrade request for any request target, as a misbehaving
    // client could, and keeps its side open. Resolves with what came back and whether
    // the server closed the connection within half a second.
    sendRawUpgrade (target) {
      return new Promise(resolve => {
        let response = ''
        const socket = connectTcp(httpServer.address().port, '127.0.0.1', () => {
          socket.write(`GET ${target} HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
            'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n')
        })
        const timer = setTimeout(() => { socket.destroy(); resolve({ response, closed: false }) }, 500)
        socket.setEncoding('utf8')
        socket.on('data', data => { response += data })
        socket.on('error', () => {})
        socket.on('end', () => { clearTimeout(timer); socket.destroy(); resolve({ response, closed: true }) })
      })
    },
    // Connects a WebSocket client to another path on the same HTTP server.
    connectTo (path) {
      return new Promise((resolve, reject) => {
        const socket = new WebSocket(`ws://127.0.0.1:${httpServer.address().port}${path}`)
        socket.once('open', () => { socket.close(); resolve() })
        socket.once('error', reject)
      })
    },
    // Connects a player device: it sends and receives the messages a browser does.
    async connect () {
      const device = await connectDevice(url)
      devices.push(device)
      return device
    },
    async stop () {
      devices.forEach(device => device.close())
      gameServer.close()
      other.close()
      sockets.forEach(socket => socket.destroy())
      await new Promise(resolve => httpServer.close(resolve))
    }
  }
}

function connectDevice (url) {
  const socket = new WebSocket(url)
  const received = []
  const waiting = []

  socket.on('message', data => {
    const message = JSON.parse(data)
    const index = waiting.findIndex(w => w.type === message.type)
    if (index > -1) {
      waiting.splice(index, 1)[0].resolve(message)
    } else {
      received.push(message)
    }
  })

  const device = {
    send (message) {
      socket.send(JSON.stringify(message))
    },
    // Resolves with the next message of this type, received or still to come.
    next (type) {
      const index = received.findIndex(m => m.type === type)
      if (index > -1) return Promise.resolve(received.splice(index, 1)[0])
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`No "${type}" message arrived`)), 1000)
        waiting.push({ type, resolve: message => { clearTimeout(timer); resolve(message) } })
      })
    },
    // Resolves with the session this device sees once it has created or joined one.
    async create (name) {
      device.send({ type: 'create', name })
      return (await device.next('session')).session
    },
    async join (code, name) {
      device.send({ type: 'join', code, name })
      return (await device.next('session')).session
    },
    // Resolves with the close code once the connection has closed.
    closed () {
      return Promise.race([
        closedWith,
        new Promise((resolve, reject) => setTimeout(() => reject(new Error('The connection stayed open')), 1000))
      ])
    },
    close () {
      socket.close()
    }
  }
  const closedWith = new Promise(resolve => socket.once('close', code => resolve(code)))

  return new Promise((resolve, reject) => {
    socket.once('open', () => resolve(device))
    socket.once('error', reject)
  })
}
