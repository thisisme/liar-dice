import { expect } from '@playwright/test'
import { openPhone, test } from './phones.js'
import { button, expectEveryScreenGood, readOut, startGame, stopServer, turnHeading } from './game-table.js'

test.afterEach(stopServer)

const WATCHING = 'You are watching this game. You join it, last in play order, when the round in progress is complete.'
const REMOVED_FROM_WATCHING = 'The host removed you from watching this game. You can join it again with a name.'

// Someone opens the link of a Game in progress and joins it, so they watch it.
async function watch (browser, link, name, options) {
  const page = await openPhone(browser, link, options)
  await page.getByLabel('Your name').fill(name)
  await button(page, 'Join session').click()
  await expect(page.getByText(WATCHING, { exact: true })).toBeVisible()
  return page
}

test('the Host removes someone who watches, who is told why and can join again as someone new', async ({ browser, baseURL }) => {
  const { anna, bo, link } = await startGame(browser, baseURL, [])
  const cleo = await watch(browser, link, 'Cleo')
  await expect(anna.getByText('Watching: Cleo', { exact: true })).toBeVisible()

  // Only the Host has the control.
  await expect(button(anna, 'Remove Cleo from watching')).toBeVisible()
  for (const page of [bo, cleo]) await expect(page.getByRole('button', { name: /^Remove/ })).toHaveCount(0)
  await expectEveryScreenGood(anna)

  await button(anna, 'Remove Cleo from watching').focus()
  await anna.keyboard.press('Enter')

  for (const page of [anna, bo]) {
    await expect(page.getByText(/^Watching: /)).toHaveCount(0)
    await expect(readOut(page)).toHaveText('Cleo was removed from watching the game.')
  }
  await expect(anna.getByRole('heading', { name: 'Play order' })).toBeFocused()
  await expect(cleo.getByRole('heading', { name: `Join session ${new URL(link).searchParams.get('code')}` })).toBeVisible()
  await expect(cleo.getByLabel('Your name')).toBeFocused()
  await expect(cleo.getByLabel('Your name')).toHaveAccessibleDescription(REMOVED_FROM_WATCHING)
  await expectEveryScreenGood(anna, cleo)

  // Reopening the link, they are told again, and join as anyone new would.
  await cleo.reload()
  await expect(cleo.getByLabel('Your name')).toHaveAccessibleDescription(REMOVED_FROM_WATCHING)
  await cleo.getByLabel('Your name').fill('Cleo')
  await button(cleo, 'Join session').click()
  await expect(cleo.getByText(WATCHING, { exact: true })).toBeVisible()
  await expect(cleo.getByText('Watching: Cleo (you)', { exact: true })).toBeVisible()
  for (const page of [anna, bo]) {
    await expect(page.getByText('Watching: Cleo', { exact: true })).toBeVisible()
    await expect(readOut(page)).toHaveText('Cleo is watching.')
  }
  // The Host can remove them again.
  await button(anna, 'Remove Cleo from watching').click()
  await expect(cleo.getByLabel('Your name')).toHaveAccessibleDescription(REMOVED_FROM_WATCHING)
})

test('someone removed from watching while away, who joins again by code, watches as someone new and is told why', async ({ browser, baseURL }) => {
  const { anna, bo, link } = await startGame(browser, baseURL, [])
  const cleo = await watch(browser, link, 'Cleo')
  const context = cleo.context()
  await cleo.close()
  await expect(anna.getByText('Watching: Cleo (disconnected)', { exact: true })).toBeVisible()
  await button(anna, 'Remove Cleo from watching').click()
  await expect(anna.getByText(/^Watching: /)).toHaveCount(0)

  // The front page of that browser has not heard of it.
  const front = await context.newPage()
  await front.goto(new URL('/', link).href)
  const form = front.getByRole('region', { name: 'Join a session' })
  await form.getByLabel('Session code').fill(new URL(link).searchParams.get('code'))
  await form.getByLabel('Your name').fill('Cleo')
  await button(form, 'Join session').click()
  const why = 'The host removed you from watching this game while you were away. You are watching it again as someone new.'
  await expect(front.getByText(`${why} You join it, last in play order, when the round in progress is complete.`, { exact: true })).toBeVisible()
  for (const page of [anna, bo]) {
    await expect(page.getByText('Watching: Cleo', { exact: true })).toBeVisible()
    await expect(page.getByText(why)).toHaveCount(0)
  }
  await expectEveryScreenGood(front)
})

test('someone removed from watching while away, who joins again by code under a name in use, is told why', async ({ browser, baseURL }) => {
  const { anna, link } = await startGame(browser, baseURL, [])
  const cleo = await watch(browser, link, 'Cleo')
  await watch(browser, link, 'Dee')
  const context = cleo.context()
  await cleo.close()
  await button(anna, 'Remove Cleo from watching').click()
  await expect(anna.getByText('Watching: Dee', { exact: true })).toBeVisible()

  const front = await context.newPage()
  await front.goto(new URL('/', link).href)
  const form = front.getByRole('region', { name: 'Join a session' })
  await form.getByLabel('Session code').fill(new URL(link).searchParams.get('code'))
  await form.getByLabel('Your name').fill('dee')
  await button(form, 'Join session').click()
  await expect(form.getByLabel('Your name')).toHaveAccessibleDescription(
    'The host removed you from watching this game while you were away. Someone in this session is already called Dee. Choose another name.'
  )
  await expectEveryScreenGood(front)
})

test('someone removed from watching while away, who joins again by code once the winner is named, is told why', async ({ browser, baseURL }) => {
  const { anna, bo, link } = await startGame(browser, baseURL, [])
  const cleo = await watch(browser, link, 'Cleo')
  const context = cleo.context()
  await cleo.close()
  await button(anna, 'Remove Cleo from watching').click()
  await expect(anna.getByText(/^Watching: /)).toHaveCount(0)
  await bo.close()
  await button(anna, 'Remove Bo').click()
  await expect(turnHeading(anna)).toHaveText('Anna wins the game')

  const front = await context.newPage()
  await front.goto(new URL('/', link).href)
  const form = front.getByRole('region', { name: 'Join a session' })
  await form.getByLabel('Session code').fill(new URL(link).searchParams.get('code'))
  await form.getByLabel('Your name').fill('Cleo')
  await button(form, 'Join session').click()
  await expect(front.getByText('The host removed you from watching this game while you were away. You are in the waiting list for the next game.', { exact: true })).toBeVisible()
  await expect(anna.getByText('Next game: Cleo', { exact: true })).toBeVisible()
  await expectEveryScreenGood(front)

  // In the waiting list, that no longer holds.
  await button(anna, 'Play again').click()
  await expect(front.getByRole('heading', { name: 'Waiting for players' })).toBeVisible()
  await expect(front.getByText(/removed you/)).toHaveCount(0)
})

test('someone who watches with a long name, away or not, can be removed on a screen 320 CSS pixels wide', async ({ browser, baseURL }) => {
  const narrow = { viewport: { width: 320, height: 640 } }
  const { anna, bo, link } = await startGame(browser, baseURL, [], { ...narrow })
  const names = ['W'.repeat(20), 'M'.repeat(20)]
  const [first, second] = [await watch(browser, link, names[0], narrow), await watch(browser, link, names[1], narrow)]
  const context = first.context()
  await first.close()
  await expect(anna.getByText(`Watching: ${names[0]} (disconnected), ${names[1]}`, { exact: true })).toBeVisible()
  await expect(button(anna, `Remove ${names[0]} from watching`)).toBeVisible()
  await expect(button(anna, `Remove ${names[1]} from watching`)).toBeVisible()
  await expectEveryScreenGood(anna)

  await button(anna, `Remove ${names[0]} from watching`).click()
  for (const page of [anna, bo, second]) {
    await expect(page.getByText(/^Watching: /)).toHaveText(`Watching: ${names[1]}${page === second ? ' (you)' : ''}`)
    await expect(readOut(page)).toHaveText(`${names[0]} was removed from watching the game.`)
  }
  await expect(button(anna, `Remove ${names[0]} from watching`)).toHaveCount(0)

  // Reopening the link in the same browser, they are told why, and do not watch.
  const again = await context.newPage()
  await again.goto(link)
  await expect(again.getByLabel('Your name')).toHaveAccessibleDescription(REMOVED_FROM_WATCHING)
  await expect(anna.getByText(/^Watching: /)).toHaveText(`Watching: ${names[1]}`)
  await expectEveryScreenGood(again)
})
