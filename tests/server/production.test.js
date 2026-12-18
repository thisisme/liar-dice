import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { get as httpGet, request } from 'node:http'
import { connect as connectTcp } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import WebSocket from 'ws'
import { startProductionServer } from '../../server/production.mjs'
import { connectDevice } from './player-device.js'

// Sends `path` exactly as written, as a misbehaving client could.
function get (path, method = 'GET') {
  return new Promise((resolve, reject) => {
    const { hostname, port } = new URL(server.url)
    const sent = request({ hostname, port, path, method }, response => {
      let body = ''
      response.setEncoding('utf8')
      response.on('data', data => { body += data })
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }))
    })
    sent.on('error', reject)
    sent.end()
  })
}

let folder
let server

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'liar-production-'))
  const root = join(folder, 'dist')
  await mkdir(join(root, 'assets'), { recursive: true })
  await writeFile(join(root, 'index.html'), '<!doctype html><title>Liar</title>')
  await writeFile(join(root, 'assets', 'index-abc123.js'), 'console.log("game")')
  await writeFile(join(root, 'assets', 'large-def456.js'), '//'.padEnd(4 * 1024 * 1024, 'x'))
  await writeFile(join(root, 'favicon.ico'), 'icon')
  await writeFile(join(root, '.env'), 'SECRET=in-root')
  await writeFile(join(folder, 'secret.txt'), 'outside the build')
  server = await startProductionServer({ root, port: 0, host: '127.0.0.1' })
})

afterAll(async () => {
  await server?.close()
  await rm(folder, { recursive: true, force: true })
})

describe('the production server', () => {
  test('answers the health check', async () => {
    const response = await fetch(new URL('/health', server.url))

    expect(response.status).toBe(200)
    expect(await response.text()).toBe('ok')
  })

  test.each(['/', '/?code=ABCDE'])('serves the game at %s, always checking for a newer one', async path => {
    const response = await fetch(new URL(path, server.url))

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(response.headers.get('cache-control')).toBe('no-cache')
    expect(await response.text()).toBe('<!doctype html><title>Liar</title>')
  })

  test('serves built files with their type, and those named by their content for a year', async () => {
    const script = await fetch(new URL('/assets/index-abc123.js', server.url))
    expect(script.status).toBe(200)
    expect(script.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
    expect(script.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(await script.text()).toBe('console.log("game")')

    const icon = await fetch(new URL('/favicon.ico', server.url))
    expect(icon.headers.get('content-type')).toBe('image/x-icon')
    expect(icon.headers.get('cache-control')).toBe('no-cache')
  })

  test('answers HEAD without a body', async () => {
    const { status, headers, body } = await get('/assets/index-abc123.js', 'HEAD')

    expect(status).toBe(200)
    expect(headers['content-length']).toBe('19')
    expect(body).toBe('')
  })

  test('serves the game for other pages, but not for missing files', async () => {
    for (const path of ['/somewhere/else', '/somewhere/else/']) {
      const page = await fetch(new URL(path, server.url))
      expect(page.status).toBe(200)
      expect(await page.text()).toBe('<!doctype html><title>Liar</title>')
    }

    expect((await fetch(new URL('/assets/missing.js', server.url))).status).toBe(404)
  })

  test.each([
    '/../secret.txt',
    '/%2e%2e/secret.txt',
    '/assets/..%2f..%2fsecret.txt',
    '/assets/..%5c..%5csecret.txt',
    '/.env',
    '/%2eenv',
    '/%E0%A4%A',
    '/index.html%00.js'
  ])('serves nothing outside the build or hidden in it, for %s', async path => {
    const { status, body } = await get(path)

    expect(status).toBe(404)
    expect(body).not.toContain('outside the build')
    expect(body).not.toContain('SECRET')
  })

  test('refuses other methods', async () => {
    const { status, headers } = await get('/', 'POST')

    expect(status).toBe(405)
    expect(headers.allow).toBe('GET, HEAD')
  })

  test('holds the game on the same port, at /ws only', async () => {
    const wsUrl = new URL('/ws', server.url)
    wsUrl.protocol = 'ws:'
    const anna = await connectDevice(wsUrl.href)
    try {
      expect((await anna.create('Anna')).players).toEqual([{ name: 'Anna', host: true, gamesWon: 0 }])
    } finally {
      anna.close()
    }

    wsUrl.pathname = '/elsewhere'
    const elsewhere = new WebSocket(wsUrl.href, { handshakeTimeout: 1000 })
    const error = await new Promise(resolve => elsewhere.once('error', resolve))
    expect(error.message).toBe('Unexpected server response: 404')
  })

  // A server of its own, in a process that may hold only a few files open at once.
  // Resolves with its origin and the process. Needs a POSIX shell for `ulimit`.
  async function startWithFewFiles () {
    const production = new URL('../../server/production.mjs', import.meta.url).href
    const script = `const { startProductionServer } = await import(${JSON.stringify(production)});
      const server = await startProductionServer({ root: ${JSON.stringify(join(folder, 'dist'))}, port: 0, host: '127.0.0.1' });
      console.log('port', server.port)`
    const child = spawn('sh', ['-c', 'ulimit -n 64 && exec "$0" --input-type=module -e "$1"', process.execPath, script], {
      stdio: ['ignore', 'pipe', 'inherit']
    })
    const [data] = await once(child.stdout, 'data')
    return { child, origin: `http://127.0.0.1:${String(data).match(/port (\d+)/)[1]}` }
  }

  async function expectStillServing ({ child, origin }) {
    expect(child.exitCode).toBe(null)
    const health = await fetch(`${origin}/health`, { signal: AbortSignal.timeout(2000) })
    expect(health.status).toBe(200)
    const script = await fetch(`${origin}/assets/index-abc123.js`, { signal: AbortSignal.timeout(2000) })
    expect(await script.text()).toBe('console.log("game")')
  }

  test.skipIf(process.platform === 'win32')('keeps serving after many downloads are cut off halfway', async () => {
    const server = await startWithFewFiles()
    try {
      for (let i = 0; i < 100; i++) {
        await new Promise((resolve, reject) => {
          const download = httpGet(`${server.origin}/assets/large-def456.js`, response => {
            response.once('data', () => {
              download.destroy()
              resolve()
            })
          })
          download.on('error', error => { if (!download.destroyed) reject(error) })
        })
      }

      await expectStillServing(server)
    } finally {
      server.child.kill()
    }
  })

  test.skipIf(process.platform === 'win32')('keeps serving after many requests are cut off before an answer', async () => {
    const server = await startWithFewFiles()
    try {
      const { port } = new URL(server.origin)
      for (let i = 0; i < 100; i++) {
        const socket = connectTcp(Number(port), '127.0.0.1', () => {
          // Hangs up as it sends the request, so it is gone while the server looks for the file.
          socket.end('GET /assets/large-def456.js HTTP/1.1\r\nHost: localhost\r\n\r\n')
        })
        socket.on('error', () => {})
        socket.resume()
        await once(socket, 'close')
      }
      // The server has had time to handle every request.
      await new Promise(resolve => setTimeout(resolve, 300))

      await expectStillServing(server)
    } finally {
      server.child.kill()
    }
  })
})
