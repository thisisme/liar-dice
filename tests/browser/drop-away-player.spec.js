import { expect } from '@playwright/test'
import { controlConnection, openPhone, test } from './phones.js'
import { button, counters, expectEveryScreenGood, FIVE_ACES, FIVE_NINES, readOut, startGame, stopServer, turnHeading } from './game-table.js'

test.afterEach(stopServer)

const FOUR = ['Anna', 'Bo', 'Cleo', 'Dilan']
const DROPPED = 'Dilan was dropped from the game after being away for a whole round.'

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

// The starter rolls and announces, and the next player Challenges. Without `hand`, the
// lowest Hand is announced.
async function playRound (starter, challenger, hand) {
  await button(starter, 'Roll the dice').click()
  if (hand) {
    await starter.getByLabel('Hand', { exact: true }).selectOption(hand.hand)
    await starter.getByLabel('Face', { exact: true }).selectOption(hand.face)
  }
  await button(starter, 'Announce').click()
  await button(challenger, 'Challenge').click()
}

test('a player away through the Round they left in and the whole Round after it is dropped on every screen, and told why on returning', async ({ browser, baseURL }) => {
  const { phones: [anna, bo, cleo, dilan], link } = await startGame(browser, baseURL, [FIVE_ACES, FIVE_ACES, FIVE_ACES], { names: FOUR })
  const context = await leave(dilan, 'Dilan', anna, bo, cleo)
  await playRound(anna, bo)
  await expect(turnHeading(anna)).toHaveText("Bo's turn")
  await expect(counters(anna).nth(3)).toHaveText(/^Dilan\s*Disconnected\s*3 counters\s*Remove Dilan$/)
  await expect(anna.getByText(DROPPED)).toHaveCount(0)

  await playRound(bo, cleo)

  for (const page of [anna, bo, cleo]) {
    await expect(page.getByText(DROPPED, { exact: true })).toBeVisible()
    await expect(counters(page).nth(3)).toHaveText(/^Dilan\s*Out\s*Dropped\s*0 counters\s*$/)
    await expect(page.getByText('Cleo starts the next round.', { exact: true })).toBeVisible()
    await expect(readOut(page)).toContainText(DROPPED)
  }
  // Said once, with the result of the Round.
  await expect(readOut(anna)).toHaveText(/ Cleo puts a counter in the pot\. Dilan was dropped from the game after being away for a whole round\. Cleo's turn\.$/)
  await expect(readOut(cleo)).toHaveText(/ Dilan was dropped from the game after being away for a whole round\. Your turn\. Roll the dice\.$/)
  await expect(button(anna, 'Remove Dilan')).toHaveCount(0)
  await expectEveryScreenGood(anna, bo, cleo)

  // Dilan comes back to this Game only to watch it, and is told why.
  const again = await context.newPage()
  await again.goto(link)
  await expect(again.getByText(
    'You were dropped from the game after being away for a whole round, so you are watching it. You join it, last in play order, when the round in progress is complete.',
    { exact: true }
  )).toBeVisible()
  await expect(again.getByText('Watching: Dilan (you)', { exact: true })).toBeVisible()
  for (const page of [anna, bo, cleo]) await expect(page.getByText('Watching: Dilan', { exact: true })).toBeVisible()
  await expectEveryScreenGood(again)

  await button(cleo, 'Roll the dice').click()
  await expect(anna.getByText(DROPPED)).toHaveCount(0)
})

test('a drop that leaves one player with Counters makes that player the winner, without a line on the scoreboard for the dropped player', async ({ browser, baseURL }) => {
  const { phones: [anna, bo, cleo, dilan], link } = await startGame(browser, baseURL, [FIVE_NINES, FIVE_NINES], { names: FOUR, counters: 1 })
  const context = await leave(dilan, 'Dilan', anna, bo, cleo)
  const tooHigh = { hand: 'Five of a kind', face: 'Ace' }
  await playRound(anna, bo, tooHigh)

  await playRound(bo, cleo, tooHigh)

  for (const page of [anna, bo, cleo]) {
    await expect(turnHeading(page)).toHaveText('Cleo wins the game')
    await expect(page.getByText(DROPPED, { exact: true })).toBeVisible()
    await expect(readOut(page)).toHaveText(new RegExp(`${DROPPED.replaceAll('.', '\\.')} Cleo wins the game\\.$`))
    await expect(scores(page)).toHaveText([/Player/, /Anna\s*0/, /Bo\s*0/, /Cleo\s*1/])
  }
  await expectEveryScreenGood(anna, cleo)

  const again = await context.newPage()
  await again.goto(link)
  await expect(again.getByText('You were dropped from the game after being away for a whole round. You are in the waiting list for the next game.', { exact: true })).toBeVisible()
  await expect(anna.getByText('Next game: Dilan', { exact: true })).toBeVisible()
  await expectEveryScreenGood(again)
})

// Someone new joins the Game in progress by its link, to watch it.
async function joinToWatch (browser, link, name) {
  const page = await openPhone(browser, link)
  await page.getByLabel('Your name').fill(name)
  await button(page, 'Join session').click()
  await expect(page.getByRole('heading', { name: 'Game in progress' })).toBeVisible()
  return page
}

test('a player whose page stays open while they are dropped, and whose seat someone else takes, hears why they watch when back', async ({ browser, baseURL }) => {
  const { phones: [anna, bo, cleo, dilan], link } = await startGame(browser, baseURL, [FIVE_ACES, FIVE_ACES, FIVE_ACES, FIVE_ACES], { names: FOUR })
  const eli = await joinToWatch(browser, link, 'Eli')
  await playRound(anna, bo)
  await expect(counters(eli).nth(4)).toHaveText(/^Eli \(you\)\s*2 counters$/)
  const connection = await controlConnection(eli)
  await eli.reload()
  await expect(counters(eli).nth(4)).toHaveText(/^Eli \(you\)\s*2 counters$/)
  await connection.cut()
  await expect(counters(anna).nth(4)).toContainText('Disconnected')
  await playRound(bo, cleo)
  await playRound(cleo, dilan)
  await expect(anna.getByText('Eli was dropped from the game after being away for a whole round.', { exact: true })).toBeVisible()
  // Finn takes Eli's seat once the next Round is complete.
  const finn = await joinToWatch(browser, link, 'Finn')
  await playRound(dilan, anna)
  await expect(counters(anna).nth(4)).toHaveText(/^Finn\s*2 counters/)

  connection.restore()

  const why = 'You were dropped from the game after being away for a whole round, so you are watching it. You join it, last in play order, when the round in progress is complete.'
  await expect(eli.getByText(why, { exact: true })).toBeVisible()
  await expect(eli.getByText('Watching: Eli (you)', { exact: true })).toBeVisible()
  await expect(readOut(eli)).toContainText(why)
  await expect(readOut(eli)).not.toContainText('Eli')
  await expect(readOut(eli)).not.toContainText('no longer in the session')
  await expectEveryScreenGood(eli, finn)
})
