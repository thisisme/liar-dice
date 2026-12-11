import { createServer } from 'node:http'
import { connect as connectTcp } from 'node:net'
import WebSocket from 'ws'
import { attachGameServer } from '../../server/game-server.mjs'

// Starts a game server on a free port, the same way the app does.
export async function startGameServer () {
  const httpServer = createServer()
  const gameServer = attachGameServer(httpServer)
  const sockets = new Set()
  httpServer.on('connection', socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  await new Promise(resolve => httpServer.listen(0, '127.0.0.1', resolve))
  const url = `ws://127.0.0.1:${httpServer.address().port}/ws`
  const devices = []

  return {
    // Connects a player device: it sends and receives the messages a browser does.
    // Sends a raw WebSocket upgrade request for any request target, as a misbehaving client could.
    sendRawUpgrade (target) {
      return new Promise(resolve => {
        const socket = connectTcp(httpServer.address().port, '127.0.0.1', () => {
          socket.end(`GET ${target} HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
            'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n')
        })
        socket.on('error', () => {})
        socket.on('close', resolve)
        setTimeout(() => { socket.destroy(); resolve() }, 200)
      })
    },
    async connect () {
      const device = await connectDevice(url)
      devices.push(device)
      return device
    },
    async stop () {
      devices.forEach(device => device.close())
      gameServer.close()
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
    close () {
      socket.close()
    }
  }

  return new Promise((resolve, reject) => {
    socket.once('open', () => resolve(device))
    socket.once('error', reject)
  })
}
