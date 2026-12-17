import { createServer } from 'node:http'
import { connect as connectTcp } from 'node:net'
import WebSocket from 'ws'
import { attachGameServer } from '../../server/game-server.mjs'

// Later pages of a browser have higher numbers.
let openings = 0

// Starts the game's WebSocket endpoint on a free port.
export async function startGameServer (options) {
  const httpServer = createServer()
  const gameServer = attachGameServer(httpServer, options)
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
    // Connects a player device: it sends and receives the messages a browser does.
    async connect (options) {
      const device = await connectDevice(url, options)
      devices.push(device)
      return device
    },
    // Resolves once the server has read everything this device sent.
    async hasRead (device) {
      const { localPort, bytesWritten } = device.transport()
      const end = [...sockets].find(socket => socket.remotePort === localPort)
      while (end.bytesRead < bytesWritten) await new Promise(resolve => setImmediate(resolve))
    },
    async stop () {
      devices.forEach(device => device.close())
      gameServer.close()
      sockets.forEach(socket => socket.destroy())
      await new Promise(resolve => httpServer.close(resolve))
    }
  }
}

// `autoPong: false` is a device that went silent without closing its connection.
export function connectDevice (url, options) {
  const socket = new WebSocket(url, { handshakeTimeout: 1000, ...options })
  let transport
  socket.once('upgrade', response => { transport = response.socket })
  const received = []
  const waiting = []

  socket.on('message', data => {
    const message = JSON.parse(data)
    if (message.type === 'session') device.key = message.key
    const index = waiting.findIndex(w => !w.type || w.type === message.type)
    if (index > -1) {
      waiting.splice(index, 1)[0].resolve(message)
    } else {
      received.push(message)
    }
  })

  const device = {
    // What this device needs to get its seat back, as a browser would keep it.
    key: null,
    send (message) {
      socket.send(JSON.stringify(message))
    },
    // Resolves with the next message, optionally of a particular type.
    next (type) {
      const index = received.findIndex(m => !type || m.type === type)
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
    // Opens the link of a Session, with the key of a seat if this browser has one.
    // Resolves with the answer. `opening` is the number of the page, a new one by default.
    open (code, key, opening = ++openings) {
      device.send({ type: 'open', code, keys: key === undefined ? [] : [key], opening })
      return device.next()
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
    },
    // Stops taking notice of the server, which so cannot finish closing the connection.
    freeze () {
      socket.pause()
    },
    transport: () => transport
  }
  const closedWith = new Promise(resolve => socket.once('close', code => resolve(code)))

  return new Promise((resolve, reject) => {
    socket.once('open', () => resolve(device))
    socket.once('error', reject)
  })
}
