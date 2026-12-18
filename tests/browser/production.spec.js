import { dirname, join } from 'node:path'
import { expect } from '@playwright/test'
import { startProductionServer } from '../../server/production.mjs'
import { expectAccessible, openPhone, test } from './phones.js'

// The production server, serving the build that `vite preview` serves for the other tests.
let server

test.beforeAll(async ({ browser }, testInfo) => {
  server = await startProductionServer({
    root: join(dirname(testInfo.config.configFile), 'dist'),
    port: 0,
    host: 'localhost'
  })
})

test.afterAll(async () => {
  await server?.close()
})

function waitingList (page) {
  return page.getByRole('list', { name: 'Players' }).getByRole('listitem')
}

test('on the production server, a Session link opened directly loads the game', async ({ browser }) => {
  const origin = `http://localhost:${server.port}`
  const anna = await openPhone(browser, `${origin}/`)
  await anna.getByRole('region', { name: 'Start a new session' }).getByLabel('Your name').fill('Anna')
  await anna.getByRole('button', { name: 'Create session' }).click()
  await expect(anna.getByRole('heading', { name: 'Waiting for players' })).toBeVisible()
  const link = await anna.getByLabel('Link to share').inputValue()
  const code = new URL(link).searchParams.get('code')
  expect(link).toBe(`${origin}/?code=${code}`)

  const bo = await openPhone(browser, link)
  await expect(bo.getByRole('heading', { name: `Join session ${code}` })).toBeVisible()
  await expectAccessible(bo)
  await bo.getByLabel('Your name').fill('Bo')
  await bo.getByRole('button', { name: 'Join session' }).click()

  await expect(waitingList(bo)).toHaveText(['Anna Host', 'Bo (you)'])
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo'])

  await bo.reload()
  await expect(waitingList(bo)).toHaveText(['Anna Host', 'Bo (you)'])
})
