import { createServer } from 'node:http'
import { expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { attachGameServer } from '../../server/game-server.mjs'

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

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
