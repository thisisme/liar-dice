import { expect } from '@playwright/test'
import { expectFitsScreen, test } from './phones.js'
import {
  button, counters, expectDice, expectEveryScreenGood, FIVE_ACES, FIVE_NINES, hiddenDice, join, PAIR_OF_TENS, readOut,
  revealedDice, startGame, stopServer, turnHeading
} from './game-table.js'

test.afterEach(stopServer)

const waitingList = page => page.getByRole('list', { name: 'Players' }).getByRole('listitem')

async function expectScoreboard (page, rows) {
  const scoreboard = page.getByRole('table', { name: 'Scoreboard' })
  await expect(scoreboard.getByRole('columnheader')).toHaveText(['Player', 'Games won'])
  await expect(scoreboard.getByRole('rowheader')).toHaveText(rows.map(([name]) => name))
  await expect(scoreboard.getByRole('cell')).toHaveText(rows.map(([, gamesWon]) => String(gamesWon)))
}

// `starter` Announces five aces, which `challenger` can only Challenge.
async function playRound (starter, challenger) {
  await button(starter, 'Roll the dice').click()
  await starter.getByLabel('Hand', { exact: true }).selectOption('Five of a kind')
  await starter.getByLabel('Face').selectOption('Ace')
  await button(starter, 'Announce').click()
  await button(challenger, 'Challenge').click()
}

test('a player who is out watches, and every screen names the winner', async ({ browser, baseURL }) => {
  const { phones } = await startGame(browser, baseURL, [FIVE_NINES, FIVE_ACES], { counters: 1, names: ['Anna', 'Bo', 'Cleo'] })
  const [anna, bo, cleo] = phones

  await playRound(anna, bo)
  for (const page of phones) {
    await expect(page.getByText('Anna has no counters left and is out of the game.', { exact: true })).toBeVisible()
    await expect(counters(page).nth(0)).toContainText('0 counters')
    await expect(counters(page).nth(0).getByText('Out', { exact: true })).toBeVisible()
    await expect(counters(page).nth(1).getByText('Out', { exact: true })).toHaveCount(0)
    await expect(page.getByText('Bo starts the next round.', { exact: true })).toBeVisible()
  }
  await expect(readOut(anna)).toHaveText('Bo challenged Anna, who announced Five of a kind, Aces. ' +
    'The dice show Five of a kind, Nines, which is lower. Anna puts a counter in the pot. ' +
    "Anna has no counters left and is out of the game. Bo's turn.")
  const watching = 'You are out of the game, but you can keep watching.'
  await expect(anna.getByText(watching, { exact: true })).toBeVisible()
  await expect(bo.getByText(watching, { exact: true })).toHaveCount(0)
  await expectEveryScreenGood(...phones)

  await button(bo, 'Roll the dice').click()
  await expectDice(hiddenDice(bo), Array(5).fill('Ace'))
  // The same text is also read out.
  const shown = anna.getByText('Bo rolled the dice and is choosing a hand to announce.', { exact: true })
  await expect(shown.and(anna.locator(':not([role="status"])'))).toBeVisible()
  await expect(anna.getByText(watching, { exact: true })).toBeVisible()
  await expect(hiddenDice(anna)).toHaveCount(0)
  await expect(anna.getByRole('button')).toHaveCount(0)
  await expectEveryScreenGood(anna)
  await bo.getByLabel('Hand', { exact: true }).selectOption('Five of a kind')
  await button(bo, 'Announce').click()
  await button(cleo, 'Challenge').click()

  for (const page of phones) {
    await expect(page.getByRole('heading', { level: 1, name: 'Game over' })).toBeVisible()
    await expect(page).toHaveTitle("Game over – Liar's Dice")
    await expect(turnHeading(page)).toHaveText('Bo wins the game')
    await expect(readOut(page)).toContainText('Cleo has no counters left and is out of the game. Bo wins the game.')
    await expectDice(revealedDice(page), Array(5).fill('Ace'))
    await expectScoreboard(page, [['Anna', 0], ['Bo', 1], ['Cleo', 0]])
    await expect(page.getByText('Current turn')).toHaveCount(0)
    await expect(page.getByText(watching, { exact: true })).toHaveCount(0)
  }
  await expect(turnHeading(cleo)).toBeFocused()
  for (const page of [bo, cleo]) {
    await expect(page.getByText('The host can start another game.', { exact: true })).toBeVisible()
    await expect(page.getByRole('button')).toHaveCount(0)
  }
  await expectEveryScreenGood(...phones)
})

test('the Host plays again by keyboard, with the same link, the scoreboard, a newcomer and other Counters', async ({ browser, baseURL }) => {
  const nextRollOff = [FIVE_NINES, FIVE_ACES, FIVE_NINES]
  const { phones, link } = await startGame(browser, baseURL, [PAIR_OF_TENS, ...nextRollOff], { counters: 1 })
  const [anna, bo] = phones
  await playRound(anna, bo)
  await expect(turnHeading(anna)).toHaveText('Bo wins the game')

  // The Host is out, and is still the Host.
  await expect(turnHeading(anna)).toBeFocused()
  await anna.keyboard.press('Tab')
  await expect(button(anna, 'Play again')).toBeFocused()
  await anna.keyboard.press('Enter')

  for (const page of phones) {
    await expect(page.getByRole('heading', { name: 'Waiting for players' })).toBeFocused()
    await expect(page).toHaveTitle("Waiting for players – Liar's Dice")
    await expect(page.getByLabel('Link to share')).toHaveValue(link)
    await expectScoreboard(page, [['Anna', 0], ['Bo', 1]])
  }
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo'])
  await expect(button(bo, 'Start game')).toHaveCount(0)
  await expectEveryScreenGood(...phones)

  const cleo = await browser.newContext().then(context => context.newPage())
  await join(cleo, link, 'Cleo')
  for (const page of [anna, bo, cleo]) await expectScoreboard(page, [['Anna', 0], ['Bo', 1], ['Cleo', 0]])

  await anna.getByLabel('Starting counters').selectOption('2')
  await button(anna, 'Start game').click()
  for (const page of [anna, bo, cleo]) {
    await expect(page.getByRole('heading', { name: 'Game in progress' })).toBeFocused()
    await expect(page.getByText('Bo starts.', { exact: true })).toBeVisible()
    await expect(counters(page)).toHaveCount(3)
    for (const player of await counters(page).all()) await expect(player).toContainText('2 counters')
  }
})

test('a player who left before "Play again" is gone from the waiting list and can join as new', async ({ browser, baseURL }) => {
  const { anna, bo, link } = await startGame(browser, baseURL, [PAIR_OF_TENS], { counters: 1 })
  await playRound(anna, bo)
  await expect(turnHeading(bo)).toHaveText('Bo wins the game')

  await bo.goto('about:blank')
  await expect(counters(anna).nth(1)).toContainText('Disconnected')
  await button(anna, 'Play again').click()
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host'])

  await bo.goto(link)
  const explanation = 'You no longer have a place in this session. You can join as a new player when no game is in progress.'
  await expect(bo.getByLabel('Your name')).toHaveAccessibleDescription(explanation)
  await expect(bo.getByLabel('Your name')).toBeFocused()
  await expect(bo.getByRole('alert')).toHaveText(explanation)
  await expectEveryScreenGood(bo)
  await join(bo, link, 'Bo')
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo'])
  for (const page of [anna, bo]) await expectScoreboard(page, [['Anna', 0], ['Bo', 0]])
})

test('the end of a Game and the next waiting list fit long names on a screen 320 CSS pixels wide', async ({ browser, baseURL }) => {
  const names = ['W'.repeat(20), 'M'.repeat(20), 'm'.repeat(19) + 'w']
  const { phones } = await startGame(browser, baseURL, [FIVE_NINES, FIVE_NINES], {
    counters: 1, names, viewport: { width: 320, height: 640 }
  })
  const [anna, bo, cleo] = phones

  await playRound(anna, bo)
  await expect(button(bo, 'Roll the dice')).toBeVisible()
  for (const page of phones) await expectFitsScreen(page)
  await playRound(bo, cleo)
  for (const page of phones) {
    await expect(turnHeading(page)).toHaveText(`${names[2]} wins the game`)
    await expectFitsScreen(page)
  }
  await button(anna, 'Play again').click()
  for (const page of phones) {
    await expectScoreboard(page, names.map((name, player) => [name, player === 2 ? 1 : 0]))
    await expectFitsScreen(page)
  }
})
