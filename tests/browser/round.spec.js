import { test, expect } from '@playwright/test'
import { expectAccessible, expectFitsScreen, openPhone, serveWithDice } from './phones.js'

const ANNA_STARTS = [[6, 6, 6, 6, 6], [1, 1, 1, 1, 1]]
const PAIR_OF_TENS = [2, 2, 3, 5, 6]

let server

test.afterEach(async () => { await server?.stop() })

// Two phones in a Game that Anna starts. Everything each phone receives is kept.
async function startGame (browser, baseURL, throws, { counters = 3, names = ['Anna', 'Bo'], ...phone } = {}) {
  server = await serveWithDice(baseURL, [...ANNA_STARTS, ...throws])
  const anna = await openPhone(browser, 'about:blank', phone)
  const bo = await openPhone(browser, 'about:blank', phone)
  for (const page of [anna, bo]) {
    page.received = []
    page.on('websocket', socket => socket.on('framereceived', ({ payload }) => page.received.push(JSON.parse(payload))))
  }
  await anna.goto(server.url)
  await anna.getByRole('region', { name: 'Start a new session' }).getByLabel('Your name').fill(names[0])
  await anna.getByRole('button', { name: 'Create session' }).click()
  await bo.goto(await anna.getByLabel('Link to share').inputValue())
  await bo.getByLabel('Your name').fill(names[1])
  await bo.getByRole('button', { name: 'Join session' }).click()
  await anna.getByLabel('Starting counters').selectOption(String(counters))
  await anna.getByRole('button', { name: 'Start game' }).click()
  await expect(bo.getByRole('heading', { name: 'Game in progress' })).toBeVisible()
  return { anna, bo }
}

const hiddenDice = page => page.getByRole('group', { name: 'Hidden dice' }).getByRole('img')
const revealedDice = page => page.getByRole('group', { name: 'Revealed dice' }).getByRole('img')
const readOut = page => page.getByRole('status')
const button = (page, name) => page.getByRole('button', { name, exact: true })
const turnHeading = page => page.getByRole('heading', { level: 2 }).first()
const counters = page => page.getByRole('list', { name: 'Play order' }).getByRole('listitem')

async function expectDice (dice, faces) {
  await expect(dice).toHaveCount(faces.length)
  for (const [index, face] of faces.entries()) await expect(dice.nth(index)).toHaveAccessibleName(face)
}

async function expectEveryScreenGood (...pages) {
  for (const page of pages) {
    await expectFitsScreen(page)
    await expectAccessible(page)
  }
}

test('two players play a Round and the challenger starts the next one', async ({ browser, baseURL }) => {
  const { anna, bo } = await startGame(browser, baseURL, [PAIR_OF_TENS, [1, 2, 3, 4, 5]])
  const faces = ['Ten', 'Ten', 'Jack', 'King', 'Ace']

  await expect(turnHeading(anna)).toHaveText('Your turn')
  await expect(turnHeading(bo)).toHaveText("Anna's turn")
  await expect(button(bo, 'Roll the dice')).toHaveCount(0)
  await expectEveryScreenGood(anna, bo)

  await button(anna, 'Roll the dice').click()
  await expectDice(hiddenDice(anna), faces)
  await expect(turnHeading(anna)).toBeFocused()
  await expect(readOut(anna)).toHaveText('You rolled Ten, Ten, Jack, King, Ace. Announce a hand.')
  await expect(readOut(bo)).toHaveText('Anna rolled the dice and is choosing a hand to announce.')
  await expect(hiddenDice(bo)).toHaveCount(0)
  await expectEveryScreenGood(anna, bo)

  await anna.getByLabel('Hand', { exact: true }).selectOption('Two pair')
  await anna.getByLabel('Higher pair').selectOption('King')
  await expect(anna.getByLabel('Lower pair').getByRole('option')).toHaveText(['Nine', 'Ten', 'Jack', 'Queen'])
  await anna.getByLabel('Lower pair').selectOption('Ten')
  await button(anna, 'Announce').click()

  await expect(bo.getByText('Anna announced Two pair, Kings and Tens.', { exact: true })).toBeVisible()
  await expect(readOut(bo)).toHaveText('Anna announced Two pair, Kings and Tens. Your turn. Accept or challenge.')
  await expect(readOut(anna)).toHaveText("You announced Two pair, Kings and Tens. Bo's turn.")
  await expectDice(hiddenDice(anna), faces)
  await expect(hiddenDice(bo)).toHaveCount(0)
  await expectEveryScreenGood(anna, bo)

  await button(bo, 'Accept').click()
  await expectDice(hiddenDice(bo), faces)
  await expect(hiddenDice(anna)).toHaveCount(0)
  await expect(turnHeading(bo)).toBeFocused()
  await expect(readOut(bo)).toHaveText('You accepted. The dice show Ten, Ten, Jack, King, Ace. Announce a higher hand.')
  await expect(readOut(anna)).toHaveText('Bo accepted and is choosing a higher hand to announce.')
  await expectEveryScreenGood(anna, bo)

  // Only what ranks above kings and tens is offered.
  await expect(bo.getByLabel('Hand', { exact: true }).getByRole('option')).toHaveText([
    'Two pair', 'Three of a kind', 'Low straight', 'High straight', 'Full house', 'Four of a kind', 'Five of a kind'
  ])
  await expect(bo.getByLabel('Higher pair').getByRole('option')).toHaveText(['King', 'Ace'])
  await expect(bo.getByLabel('Lower pair').getByRole('option')).toHaveText(['Jack', 'Queen'])
  await bo.getByLabel('Hand', { exact: true }).selectOption('Full house')
  await bo.getByLabel('Three of a kind').selectOption('Jack')
  await bo.getByLabel('Pair', { exact: true }).selectOption('Nine')
  await button(bo, 'Announce').click()
  await expect(anna.getByText('Bo announced Full house, three Jacks and two Nines.', { exact: true })).toBeVisible()

  await button(anna, 'Challenge').click()
  for (const page of [anna, bo]) {
    await expectDice(revealedDice(page), faces)
    await expect(page.getByText('The dice show One pair, Tens, which is lower.', { exact: true })).toBeVisible()
    await expect(page.getByText('Bo puts a counter in the pot.', { exact: true })).toBeVisible()
    await expect(counters(page).nth(0)).toContainText('3 counters')
    await expect(counters(page).nth(1)).toContainText('2 counters')
    await expect(hiddenDice(page)).toHaveCount(0)
    await expect(page.getByText('Anna starts the next round.', { exact: true })).toBeVisible()
  }
  await expect(readOut(bo)).toHaveText('Anna challenged Bo, who announced Full house, three Jacks and two Nines. ' +
    "The dice show One pair, Tens, which is lower. Bo puts a counter in the pot. Anna's turn.")
  await expect(turnHeading(anna)).toBeFocused()
  await expectEveryScreenGood(anna, bo)

  await button(anna, 'Roll the dice').click()
  for (const page of [anna, bo]) await expect(revealedDice(page)).toHaveCount(0)
  await expectDice(hiddenDice(anna), ['Nine', 'Ten', 'Jack', 'Queen', 'King'])

  // The messages themselves, not only the screen: the dice reach only the player who may see them.
  const seen = page => page.received.filter(message => message.session?.game?.dice).map(({ session }) => session.game.phase)
  expect(seen(anna)).toEqual(['announce', 'respond', 'announce'])
  expect(seen(bo)).toEqual(['announce', 'respond'])
})

test('a Round can be played with the keyboard alone', async ({ browser, baseURL }) => {
  const { anna, bo } = await startGame(browser, baseURL, [PAIR_OF_TENS])

  await expect(anna.getByRole('heading', { name: 'Game in progress' })).toBeFocused()
  await anna.keyboard.press('Tab')
  await expect(button(anna, 'Roll the dice')).toBeFocused()
  await anna.keyboard.press('Enter')
  await expect(turnHeading(anna)).toBeFocused()
  await anna.keyboard.press('Tab')
  await expect(anna.getByLabel('Hand', { exact: true })).toBeFocused()
  await anna.keyboard.press('ArrowDown')
  await anna.keyboard.press('Tab')
  await expect(anna.getByLabel('Face')).toBeFocused()
  await anna.keyboard.press('ArrowDown')
  await anna.keyboard.press('Tab')
  await expect(button(anna, 'Announce')).toBeFocused()
  await anna.keyboard.press('Enter')

  await expect(bo.getByText('Anna announced One pair, Tens.', { exact: true })).toBeVisible()
  await bo.keyboard.press('Tab')
  await expect(button(bo, 'Accept')).toBeFocused()
  await bo.keyboard.press('Tab')
  await expect(button(bo, 'Challenge')).toBeFocused()
  await bo.keyboard.press('Enter')

  await expect(bo.getByText('The dice show One pair, Tens, which is not lower.', { exact: true })).toBeVisible()
  await expect(bo.getByText('Bo puts a counter in the pot.', { exact: true })).toBeVisible()
  await expect(turnHeading(bo)).toBeFocused()
  await bo.keyboard.press('Tab')
  await expect(button(bo, 'Roll the dice')).toBeFocused()
})

test('changing one face keeps the other if it is still allowed, and Announces what the screen shows', async ({ browser, baseURL }) => {
  const { anna, bo } = await startGame(browser, baseURL, [PAIR_OF_TENS])
  await button(anna, 'Roll the dice').click()
  await anna.getByLabel('Hand', { exact: true }).selectOption('Two pair')
  const higher = anna.getByLabel('Higher pair').locator('option:checked')
  const lower = anna.getByLabel('Lower pair').locator('option:checked')

  await anna.getByLabel('Higher pair').selectOption('King')
  await anna.getByLabel('Lower pair').selectOption('Queen')
  await anna.getByLabel('Higher pair').selectOption('Ace')
  await expect(higher).toHaveText('Ace')
  await expect(lower).toHaveText('Queen')

  await anna.getByLabel('Higher pair').selectOption('Jack')
  await expect(higher).toHaveText('Jack')
  await expect(lower).toHaveText('Nine')
  await button(anna, 'Announce').click()
  await expect(bo.getByText('Anna announced Two pair, Jacks and Nines.', { exact: true })).toBeVisible()
})

test('after five aces only a Challenge is offered, and play stops at the last Counter', async ({ browser, baseURL }) => {
  const { anna, bo } = await startGame(browser, baseURL, [PAIR_OF_TENS], { counters: 1 })
  await button(anna, 'Roll the dice').click()
  await anna.getByLabel('Hand', { exact: true }).selectOption('Five of a kind')
  await anna.getByLabel('Face').selectOption('Ace')
  await button(anna, 'Announce').click()

  await expect(button(bo, 'Challenge')).toBeVisible()
  await expect(button(bo, 'Accept')).toHaveCount(0)
  await expect(bo.getByText('Nothing ranks higher, so you can only challenge.', { exact: true })).toBeVisible()
  await expect(anna.getByText('Waiting for Bo to challenge.', { exact: true })).toBeVisible()
  await expectEveryScreenGood(bo)
  await button(bo, 'Challenge').click()

  for (const page of [anna, bo]) {
    await expect(turnHeading(page)).toHaveText('Play has stopped')
    await expect(page.getByText('Anna has no counters left, so play stops here.', { exact: true })).toBeVisible()
    await expect(page.getByRole('button')).toHaveCount(0)
    await expect(page.getByText('Current turn')).toHaveCount(0)
  }
  await expectEveryScreenGood(anna, bo)
})

test('a refused action is explained and the player can try again', async ({ browser, baseURL }) => {
  const { anna } = await startGame(browser, baseURL, [PAIR_OF_TENS])
  // The screen never offers a refused action, so send the Round into a later moment first.
  await anna.evaluate(() => { WebSocket.prototype.realSend = WebSocket.prototype.send })
  await anna.evaluate(() => {
    WebSocket.prototype.send = function () {
      WebSocket.prototype.send = WebSocket.prototype.realSend
      this.send(JSON.stringify({ type: 'accept' }))
    }
  })
  await button(anna, 'Roll the dice').click()

  await expect(anna.getByRole('alert')).toHaveText('You cannot do that at this point in the round.')
  await expect(button(anna, 'Roll the dice')).toBeFocused()
  await expectEveryScreenGood(anna)

  await button(anna, 'Roll the dice').click()
  await expect(hiddenDice(anna)).toHaveCount(5)
  await expect(anna.getByRole('alert')).toBeEmpty()
})

test('long names fit a screen 320 CSS pixels wide throughout a Round', async ({ browser, baseURL }) => {
  const names = ['W'.repeat(20), 'M'.repeat(20)]
  const { anna, bo } = await startGame(browser, baseURL, [PAIR_OF_TENS], { names, viewport: { width: 320, height: 640 } })
  await button(anna, 'Roll the dice').click()
  await anna.getByLabel('Hand', { exact: true }).selectOption('Full house')
  await expectFitsScreen(anna)
  await expectFitsScreen(bo)
  await button(anna, 'Announce').click()
  await expect(button(bo, 'Accept')).toBeVisible()
  await expectFitsScreen(anna)
  await expectFitsScreen(bo)
  await button(bo, 'Challenge').click()
  await expect(revealedDice(anna)).toHaveCount(5)
  await expectFitsScreen(anna)
  await expectFitsScreen(bo)
})
