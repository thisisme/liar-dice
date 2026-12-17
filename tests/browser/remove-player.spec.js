import { expect } from '@playwright/test'
import { controlConnection, test } from './phones.js'
import {
  button, counters, expectDice, expectEveryScreenGood, FIVE_ACES, hiddenDice, openDice, openSession, PAIR_OF_TENS,
  readOut, startGame, stopServer, turnHeading, yourDice
} from './game-table.js'

test.afterEach(stopServer)

const NO_LONGER = 'You no longer have a place in this session. You can join as a new player when no game is in progress.'

const waitingList = page => page.getByRole('list', { name: 'Players' }).getByRole('listitem')
const scores = page => page.getByRole('table', { name: 'Scoreboard' }).getByRole('row')

// Closes the page and keeps the browser, until everyone else sees that the player is away.
async function leave (page, name, ...others) {
  const context = page.context()
  await page.close()
  for (const other of others) {
    await expect(other.getByRole('listitem').filter({ hasText: name }).getByText('Disconnected', { exact: true })).toBeVisible()
  }
  return context
}

async function pressWithKeyboard (page, name) {
  await button(page, name).focus()
  await page.keyboard.press('Enter')
}

test('the Host removes a disconnected player from the waiting list, with the keyboard', async ({ browser, baseURL }) => {
  const { phones: [anna, bo, cleo], link } = await openSession(browser, baseURL, [], { names: ['Anna', 'Bo', 'Cleo'] })
  await expect(anna.getByRole('button', { name: /^Remove/ })).toHaveCount(0)
  const context = await leave(bo, 'Bo', anna, cleo)
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo Disconnected Remove Bo', 'Cleo'])
  await expect(waitingList(cleo)).toHaveText(['Anna Host', 'Bo Disconnected', 'Cleo (you)'])
  await expectEveryScreenGood(anna)

  await pressWithKeyboard(anna, 'Remove Bo')

  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Cleo'])
  await expect(waitingList(cleo)).toHaveText(['Anna Host', 'Cleo (you)'])
  for (const page of [anna, cleo]) await expect(readOut(page)).toHaveText('Bo is no longer in the session.')
  await expect(anna.getByRole('heading', { name: 'Players', exact: true })).toBeFocused()
  await expectEveryScreenGood(anna, cleo)

  const again = await context.newPage()
  await again.goto(link)
  await expect(again.getByLabel('Your name')).toHaveAccessibleDescription(NO_LONGER)
  await again.getByLabel('Your name').fill('Bo')
  await button(again, 'Join session').click()
  await expect(waitingList(again)).toHaveText(['Anna Host', 'Cleo', 'Bo (you)'])
})

test('removing the player whose Turn it is cancels the Round on every screen, and the next player starts', async ({ browser, baseURL }) => {
  const { phones: [anna, bo, cleo], link } = await startGame(browser, baseURL, [PAIR_OF_TENS, [6], FIVE_ACES], { names: ['Anna', 'Bo', 'Cleo'] })
  await button(anna, 'Roll the dice').click()
  await button(anna, 'Announce').click()
  await button(bo, 'Accept').click()
  await yourDice(bo).nth(0).check()
  await button(bo, 'Open roll').click()
  await expectDice(openDice(cleo), ['Ace'])
  const context = await leave(bo, 'Bo', anna, cleo)
  await expect(button(cleo, 'Remove Bo')).toHaveCount(0)
  await expect(counters(cleo).nth(1)).toContainText('Current turn Disconnected')
  await expect(button(anna, 'Remove Cleo')).toHaveCount(0)
  await expectEveryScreenGood(anna)

  await pressWithKeyboard(anna, 'Remove Bo')

  const cancelled = 'Bo was removed from the game. The round is cancelled, and nobody loses a counter.'
  for (const page of [anna, cleo]) {
    await expect(page.getByText(cancelled, { exact: true })).toBeVisible()
    await expect(counters(page).nth(1)).toHaveText(/^Bo\s*0 counters\s*Out Removed\s*$/)
    await expect(openDice(page)).toHaveCount(0)
    await expect(page.getByText(/announced|made an open roll/)).toHaveCount(0)
  }
  await expect(readOut(anna)).toHaveText(`${cancelled} Cleo's turn.`)
  await expect(readOut(cleo)).toHaveText(`${cancelled} Your turn. Roll the dice.`)
  await expect(anna.getByText('Cleo starts the next round.', { exact: true })).toBeVisible()
  await expect(anna.getByRole('heading', { name: 'Play order' })).toBeFocused()
  await expect(counters(anna).nth(0)).toContainText('3 counters')
  await expect(counters(anna).nth(2)).toContainText('3 counters')
  await expectEveryScreenGood(anna, cleo)

  // Bo cannot come back to this Game.
  const again = await context.newPage()
  await again.goto(link)
  await expect(again.getByLabel('Your name')).toHaveAccessibleDescription(NO_LONGER)
  await again.getByLabel('Your name').fill('Bo')
  await button(again, 'Join session').click()
  await expect(again.getByRole('alert')).toHaveText('This game has already started.')
  await expectEveryScreenGood(again)

  await button(cleo, 'Roll the dice').click()
  await expectDice(hiddenDice(cleo), Array(5).fill('Ace'))
  await expect(anna.getByText(cancelled, { exact: true })).toHaveCount(0)
})

test('removing someone the Round does not depend on leaves it running, and says so', async ({ browser, baseURL }) => {
  const { phones: [anna, bo, cleo] } = await startGame(browser, baseURL, [PAIR_OF_TENS], { names: ['Anna', 'Bo', 'Cleo'] })
  await button(anna, 'Roll the dice').click()
  await button(anna, 'Announce').click()
  await leave(cleo, 'Cleo', anna, bo)

  await button(anna, 'Remove Cleo').click()

  for (const page of [anna, bo]) {
    await expect(readOut(page)).toHaveText('Cleo was removed from the game.')
    await expect(counters(page).nth(2)).toContainText('Removed')
    await expect(page.getByText('Anna announced Highest single number, Nine.', { exact: true })).toBeVisible()
  }
  await expect(hiddenDice(anna)).toHaveCount(5)
  await button(bo, 'Accept').click()
  await button(bo, 'Announce').click()
  await expect(turnHeading(anna)).toHaveText('Your turn')

  // The same is read out to a player who was away then.
  await bo.reload()
  await expect(readOut(bo)).toContainText('Cleo was removed from the game.')
  await expect(readOut(bo)).not.toContainText('Cleo has no counters left')
})

test('a removal that leaves one player with Counters makes that player the winner', async ({ browser, baseURL }) => {
  const { anna, bo, phones: [,, cleo] } = await startGame(browser, baseURL, [FIVE_ACES, PAIR_OF_TENS], { names: ['Anna', 'Bo', 'Cleo'], counters: 1 })
  await button(anna, 'Roll the dice').click()
  await anna.getByLabel('Hand', { exact: true }).selectOption('Five of a kind')
  await anna.getByLabel('Face', { exact: true }).selectOption('Ace')
  await button(anna, 'Announce').click()
  await button(bo, 'Challenge').click()
  await button(cleo, 'Roll the dice').click()
  await expect(turnHeading(bo)).toHaveText("Cleo's turn")
  await leave(cleo, 'Cleo', anna, bo)

  await button(anna, 'Remove Cleo').click()

  for (const page of [anna, bo]) {
    await expect(turnHeading(page)).toHaveText('Anna wins the game')
    await expect(readOut(page)).toHaveText('Cleo was removed from the game. The round is cancelled, and nobody loses a counter. Anna wins the game.')
    // Cleo is no longer in the Session.
    await expect(scores(page)).toHaveText([/Player/, /Anna\s*1/, /Bo\s*0/])
    await expectEveryScreenGood(page)
  }
  await button(anna, 'Play again').click()
  await expect(waitingList(bo)).toHaveText(['Anna Host', 'Bo (you)'])
})

test('the result of the last Round stays right when its loser is removed', async ({ browser, baseURL }) => {
  const { anna, bo, phones: [,, cleo] } = await startGame(browser, baseURL, [FIVE_ACES], { names: ['Anna', 'Bo', 'Cleo'] })
  await button(anna, 'Roll the dice').click()
  await anna.getByLabel('Hand', { exact: true }).selectOption('Five of a kind')
  await anna.getByLabel('Face', { exact: true }).selectOption('Ace')
  await button(anna, 'Announce').click()
  await button(bo, 'Challenge').click()
  await leave(bo, 'Bo', anna, cleo)

  await button(anna, 'Remove Bo').click()

  await expect(turnHeading(cleo)).toHaveText('Your turn')
  await expect(cleo.getByText('Bo puts a counter in the pot.', { exact: true })).toBeVisible()
  await expect(readOut(cleo)).toContainText('Your turn. Roll the dice. Bo was removed from the game.')
  // Bo had Counters left.
  await expect(cleo.getByText('no counters left')).toHaveCount(0)
  await expect(cleo.getByText('The round is cancelled')).toHaveCount(0)
})

test('focus stays in the list when the player returns just as the Host is about to remove them', async ({ browser, baseURL }) => {
  const { phones: [anna, bo], link } = await openSession(browser, baseURL, [])
  const context = await leave(bo, 'Bo', anna)
  await button(anna, 'Remove Bo').focus()

  await (await context.newPage()).goto(link)

  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo'])
  await expect(anna.getByRole('heading', { name: 'Players', exact: true })).toBeFocused()
})

test('a tab with focus on the button gives way to another tab like any other', async ({ browser, baseURL }) => {
  const { phones: [anna, bo], link } = await openSession(browser, baseURL, [])
  const problems = []
  anna.on('pageerror', error => problems.push(error.message))
  anna.on('console', message => { if (message.type() === 'error') problems.push(message.text()) })
  await leave(bo, 'Bo', anna)
  await button(anna, 'Remove Bo').focus()

  await (await anna.context().newPage()).goto(link)

  await expect(anna.getByRole('alert')).toContainText('You opened this session in another tab or window.')
  await expect(anna.getByRole('heading', { level: 1 })).toBeFocused()
  expect(problems).toEqual([])
})

for (const [screen, open] of [['waiting list', openSession], ['Game', startGame]]) {
  test(`a Host without a connection is told why nobody was removed: ${screen}`, async ({ browser, baseURL }) => {
    const { phones: [anna, bo] } = await open(browser, baseURL, [])
    const connection = await controlConnection(anna)
    await anna.reload()
    // Bo was the Host since the reload, until now.
    await leave(bo, 'Bo', anna)
    await expect(button(anna, 'Remove Bo')).toBeVisible()
    await connection.cut()

    await button(anna, 'Remove Bo').click()

    await expect(anna.getByRole('alert').filter({ hasText: 'You are not connected to the game. Try again in a moment.' })).toBeVisible()
    await expectEveryScreenGood(anna)
    connection.restore()
    await expect(anna.getByText('You are not connected to the game.')).toHaveCount(0)
    await expect(button(anna, 'Remove Bo')).toBeVisible()
  })
}

test('a player with a long name can be removed on a screen 320 CSS pixels wide', async ({ browser, baseURL }) => {
  const names = ['Anna', 'W'.repeat(20), 'M'.repeat(20)]
  const { phones: [anna, bo, cleo] } = await openSession(browser, baseURL, [], { names, viewport: { width: 320, height: 640 } })
  await leave(bo, names[1], anna, cleo)
  await expect(button(anna, `Remove ${names[1]}`)).toBeVisible()
  await expectEveryScreenGood(anna)

  await button(anna, 'Start game').click()
  await expect(button(anna, `Remove ${names[1]}`)).toBeVisible()
  await expectEveryScreenGood(anna)
  await button(anna, `Remove ${names[1]}`).click()
  await expect(counters(anna).nth(1)).toContainText('Removed')
  await expectEveryScreenGood(anna, cleo)
})

test('a removed player whose page was still open is told, and can join as new after the Game', async ({ browser, baseURL }) => {
  const { anna, bo } = await startGame(browser, baseURL, [PAIR_OF_TENS])
  const connection = await controlConnection(bo)
  await bo.reload()
  await expect(readOut(anna)).toHaveText('Bo is back.')
  await connection.cut()
  await button(anna, 'Remove Bo').click()
  await expect(turnHeading(anna)).toHaveText('Anna wins the game')

  connection.restore()

  await expect(bo.getByLabel('Your name')).toHaveAccessibleDescription(NO_LONGER)
  await expect(bo.getByLabel('Your name')).toBeFocused()
  await bo.getByLabel('Your name').fill('Bo')
  await button(bo, 'Join session').click()
  await expect(bo.getByRole('alert')).toHaveText('This game has already started.')
  await button(anna, 'Play again').click()
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host'])
  await button(bo, 'Join session').click()
  await expect(waitingList(bo)).toHaveText(['Anna Host', 'Bo (you)'])
})
