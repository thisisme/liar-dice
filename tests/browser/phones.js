import { createServer } from 'node:http'
import { test as base, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { attachGameServer } from '../../server/game-server.mjs'

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

// Closes every phone after its test: one left open would go on looking for its server.
export const test = base.extend({
  closePhones: [async ({ browser }, use) => {
    await use()
    await Promise.all(browser.contexts().map(context => context.close()))
  }, { auto: true }]
})

export async function expectAccessible (page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze()
  expect(violations).toEqual([])
}

export async function expectFitsScreen (page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
}

// Each player is a separate phone, with its own browser context.
export async function openPhone (browser, url = '/', options) {
  const context = await browser.newContext(options)
  const page = await context.newPage()
  await page.goto(url)
  return page
}

// Puts the connection of a page in the hands of the test: `cut` loses it as a network
// does, `silence` leaves it open with nothing coming through, `restore` lets new ones work.
// `hold` keeps what the server sends, and resolves once there is something, until `release`.
// `holdNext` does so for the next connection the page makes, and if the server closes it
// meanwhile, the page finds out only after what was held.
export async function controlConnection (page) {
  let blocked = false
  let routes = []
  let holdingNext = null
  await page.routeWebSocket('**/ws', route => {
    if (blocked) return route.close()
    const connection = { route, server: route.connectToServer(), silent: false, held: null }
    if (holdingNext) {
      Object.assign(connection, { held: [], onHeld: holdingNext, closedHeld: false })
      connection.server.onClose(() => {
        if (connection.held) connection.closedHeld = true
        else route.close()
      })
      holdingNext = null
    }
    routes.push(connection)
    route.onMessage(message => { if (!connection.silent) connection.server.send(message) })
    connection.server.onMessage(message => {
      if (connection.silent) return
      if (!connection.held || JSON.parse(message).type === 'pong') return route.send(message)
      connection.held.push(message)
      connection.onHeld()
    })
  })
  return {
    async cut () {
      blocked = true
      for (const { route, server } of routes) await Promise.all([route.close(), server.close()])
      routes = []
    },
    silence () {
      routes.forEach(connection => { connection.silent = true })
    },
    hold () {
      return new Promise(resolve => {
        routes.forEach(connection => Object.assign(connection, { held: [], onHeld: resolve }))
      })
    },
    holdNext () {
      return new Promise(resolve => { holdingNext = resolve })
    },
    release () {
      for (const connection of routes) {
        connection.held?.forEach(message => connection.route.send(message))
        connection.held = null
        if (connection.closedHeld) connection.route.close()
      }
    },
    restore () {
      blocked = false
    }
  }
}

// Serves the same production build as `baseURL`, with a game server whose dice come
// from `throws` (five at a time, the roll-off first).
export async function serveWithDice (baseURL, throws) {
  const dice = throws.flat()
  const httpServer = createServer(async (request, response) => {
    const page = await fetch(new URL(request.url, baseURL))
    response.writeHead(page.status, { 'content-type': page.headers.get('content-type') })
    response.end(Buffer.from(await page.arrayBuffer()))
  })
  const gameServer = attachGameServer(httpServer, {
    rollDie () {
      if (!dice.length) throw new Error('The Game used more dice than expected.')
      return dice.shift()
    }
  })
  await new Promise(resolve => httpServer.listen(0, 'localhost', resolve))
  return {
    url: `http://localhost:${httpServer.address().port}/`,
    async stop () {
      gameServer.close()
      httpServer.closeAllConnections()
      await new Promise(resolve => httpServer.close(resolve))
    }
  }
}
