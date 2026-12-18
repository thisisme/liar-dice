import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { attachGameServer } from './game-server.mjs'

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav'
}

// One process for production: the built client in `root`, the game's WebSocket
// connection at `/ws` and a health check at `/health`, all on one port.
export async function startProductionServer ({ root, port, host, rollDie } = {}) {
  root = resolve(root)

  // The file a request path names inside `root`, or undefined for one that is
  // malformed, hidden (such as `.env`) or would lead outside it.
  function fileOf (path) {
    let decoded
    try {
      decoded = decodeURIComponent(path)
    } catch {
      return undefined
    }
    if (decoded.includes('\0') || decoded.includes('\\')) return undefined
    if (decoded.split('/').some(part => part.startsWith('.'))) return undefined
    const file = resolve(root, '.' + decoded)
    return file.startsWith(root + sep) ? file : undefined
  }

  // The size of `file`, or undefined if it is not a file.
  async function sizeOf (file) {
    try {
      const found = await stat(file)
      return found.isFile() ? found.size : undefined
    } catch {
      return undefined
    }
  }

  async function handle (request, response) {
    // The player's connection can close while a file is looked up.
    let closed = false
    response.once('close', () => { closed = true })
    const path = request.url.split('?')[0]
    const headers = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin' }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { ...headers, allow: 'GET, HEAD', 'content-length': 0 })
      response.end()
      return
    }

    if (path === '/health') {
      response.writeHead(200, { ...headers, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
      response.end(request.method === 'HEAD' ? undefined : 'ok')
      return
    }

    let file = fileOf(path === '/' ? '/index.html' : path)
    let size = file && await sizeOf(file)
    // A path without an extension is a page of the game, which the client shows.
    if (file && size === undefined && !extname(file)) {
      file = resolve(root, 'index.html')
      size = await sizeOf(file)
    }
    if (size === undefined) {
      response.writeHead(404, { ...headers, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-cache' })
      response.end(request.method === 'HEAD' ? undefined : 'Not found')
      return
    }

    response.writeHead(200, {
      ...headers,
      'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'content-length': size,
      // Vite puts a hash of their content in the names of the files in `assets`, so
      // these never change. Everything else, such as `index.html`, may.
      'cache-control': file.startsWith(resolve(root, 'assets') + sep)
        ? 'public, max-age=31536000, immutable'
        : 'no-cache'
    })
    if (request.method === 'HEAD') {
      response.end()
      return
    }
    // A file opened for a connection that is gone would never be closed.
    if (closed) return
    // Closes the file however the response ends, also when the player's connection
    // breaks off halfway; and breaks off the response if the file cannot be read.
    await pipeline(createReadStream(file), response).catch(() => {})
  }

  const httpServer = createServer((request, response) => {
    handle(request, response).catch(() => {
      if (!response.headersSent) response.writeHead(500, { 'content-length': 0 })
      response.end()
    })
  })
  const gameServer = attachGameServer(httpServer, { rollDie })

  await new Promise((resolve, reject) => {
    httpServer.once('error', reject)
    httpServer.listen(port, host, () => {
      httpServer.off('error', reject)
      resolve()
    })
  })

  const address = httpServer.address()
  const urlHost = address.family === 'IPv6' ? `[${address.address}]` : address.address
  return {
    url: `http://${urlHost}:${address.port}/`,
    port: address.port,
    async close () {
      gameServer.close()
      httpServer.closeAllConnections()
      await new Promise(resolve => httpServer.close(resolve))
    }
  }
}
