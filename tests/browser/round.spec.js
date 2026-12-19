import { expect } from '@playwright/test'
import { expectFitsScreen, test } from './phones.js'
import {
  button, counters, expectDice, expectEveryScreenGood, hiddenDice, openDice, PAIR_OF_TENS, readOut, revealedDice,
  startGame, stopServer, turnHeading, yourDice
} from './game-table.js'

test.afterEach(stopServer)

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
  await expectDice(yourDice(bo), ['Die 1: Ten', 'Die 2: Ten', 'Die 3: Jack', 'Die 4: King', 'Die 5: Ace'])
  await expect(hiddenDice(anna)).toHaveCount(0)
  await expect(yourDice(anna)).toHaveCount(0)
  await expect(turnHeading(bo)).toBeFocused()
  await expect(readOut(bo)).toHaveText('You accepted. The dice show Ten, Ten, Jack, King, Ace. ' +
    'Reroll any of them, or announce a higher hand.')
  await expect(readOut(anna)).toHaveText('Bo accepted and is choosing a higher hand to announce.')
  await expectEveryScreenGood(anna, bo)

  // Only what ranks above kings and tens is offered: kings and tens again only with a
  // leftover die named.
  await expect(bo.getByLabel('Hand', { exact: true }).getByRole('option')).toHaveText([
    'Two pair', 'Three of a kind', 'Low straight', 'High straight', 'Full house', 'Four of a kind', 'Five of a kind'
  ])
  await expect(bo.getByLabel('Higher pair').getByRole('option')).toHaveText(['King', 'Ace'])
  await expect(bo.getByLabel('Lower pair').getByRole('option')).toHaveText(['Ten', 'Jack', 'Queen'])
  await expect(bo.getByLabel('Leftover die', { exact: true }).getByRole('option')).toHaveText(['Jack', 'Queen', 'Ace'])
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
  await expect(anna.getByLabel('Leftover die', { exact: true })).toBeFocused()
  await anna.keyboard.press('ArrowDown')
  await anna.keyboard.press('ArrowDown')
  await anna.keyboard.press('Tab')
  await expect(anna.getByLabel('Second leftover die')).toBeFocused()
  await anna.keyboard.press('ArrowDown')
  await anna.keyboard.press('Tab')
  await expect(button(anna, 'Announce')).toBeFocused()
  await anna.keyboard.press('Enter')

  await expect(bo.getByText('Anna announced One pair, Tens, with Queen and Jack.', { exact: true })).toBeVisible()
  await bo.keyboard.press('Tab')
  await expect(button(bo, 'Accept')).toBeFocused()
  await bo.keyboard.press('Tab')
  await expect(button(bo, 'Challenge')).toBeFocused()
  await bo.keyboard.press('Enter')

  await expect(bo.getByText('The dice show One pair, Tens, with Ace, King and Jack, which is not lower.', { exact: true })).toBeVisible()
  await expect(bo.getByText('Bo puts a counter in the pot.', { exact: true })).toBeVisible()
  await expect(turnHeading(bo)).toBeFocused()
  await bo.keyboard.press('Tab')
  await expect(button(bo, 'Roll the dice')).toBeFocused()
})

// Anna rolls PAIR_OF_TENS and Announces the lowest Hand, and Bo Accepts.
async function letBoAccept ({ anna, bo }) {
  await button(anna, 'Roll the dice').click()
  await button(anna, 'Announce').click()
  await button(bo, 'Accept').click()
  await expect(yourDice(bo)).toHaveCount(5)
}

test('a player Rerolls openly and hidden, and an open die stays face up on the next Turn', async ({ browser, baseURL }) => {
  const { anna, bo } = await startGame(browser, baseURL, [PAIR_OF_TENS, [4], [6, 1], [5]])
  await letBoAccept({ anna, bo })

  await yourDice(bo).nth(2).check()
  await expectEveryScreenGood(bo)
  await button(bo, 'Open roll').click()
  await expectDice(openDice(anna), ['Queen'])
  await expect(anna.getByText('Bo made an open roll: Queen.', { exact: true })).toBeVisible()
  await expect(readOut(anna)).toHaveText('Bo made an open roll: Queen. 1 of 5 dice thrown this turn.')
  await expect(readOut(bo)).toHaveText('You made an open roll: Queen. 1 of 5 dice thrown this turn. ' +
    'Your dice show Ten, Ten, Queen, King, Ace.')
  await expectDice(yourDice(bo), ['Die 1: Ten', 'Die 2: Ten', 'Die 3: Queen Face up Thrown', 'Die 4: King', 'Die 5: Ace'])
  await expect(yourDice(bo).nth(2)).toBeDisabled()
  await expect(button(bo, 'Open roll')).toBeFocused()
  await expectEveryScreenGood(anna, bo)

  await yourDice(bo).nth(0).check()
  await yourDice(bo).nth(1).check()
  await button(bo, 'Hidden roll').click()
  await expect(readOut(anna)).toHaveText('Bo made a hidden roll of 2 dice. 3 of 5 dice thrown this turn.')
  await expect(anna.getByText('Bo made a hidden roll of 2 dice.', { exact: true })).toBeVisible()
  await expect(anna.getByText('Bo made an open roll: Queen.', { exact: true })).toBeVisible()
  await expectDice(openDice(anna), ['Queen'])
  await expect(readOut(bo)).toHaveText('You made a hidden roll of 2 dice: Ace, Nine. 3 of 5 dice thrown this turn. ' +
    'Your dice show Ace, Nine, Queen, King, Ace.')
  await expect(bo.getByText('You made a hidden roll of 2 dice: Ace, Nine.', { exact: true })).toBeVisible()
  await expectEveryScreenGood(anna, bo)

  await bo.getByLabel('Hand', { exact: true }).selectOption('One pair')
  await bo.getByLabel('Face', { exact: true }).selectOption('Ace')
  await button(bo, 'Announce').click()
  await expect(button(anna, 'Accept')).toBeVisible()
  await expect(anna.getByText('Bo made a hidden roll of 2 dice.', { exact: true })).toBeVisible()
  for (const page of [anna, bo]) await expectDice(openDice(page), ['Queen'])
  await expectDice(hiddenDice(bo), ['Ace', 'Nine', 'King', 'Ace'])
  await expectEveryScreenGood(anna, bo)

  // Everything so far that could tell Anna about the Hidden roll.
  const told = anna.received.flatMap(({ session }) => session?.game?.rerolls ?? []).filter(({ type }) => type === 'hidden')
  expect(told).not.toHaveLength(0)
  for (const reroll of told) expect(reroll).toEqual({ type: 'hidden', count: 2, number: 2 })

  await button(anna, 'Accept').click()
  await expectDice(yourDice(anna), ['Die 1: Nine', 'Die 2: Queen Face up', 'Die 3: King', 'Die 4: Ace', 'Die 5: Ace'])
  await expectDice(openDice(bo), ['Queen'])
  await expect(bo.getByText(/made an? (open|hidden) roll/)).toHaveCount(0)

  await yourDice(anna).nth(1).check()
  await button(anna, 'Hidden roll').click()
  await expect(openDice(bo)).toHaveCount(0)
  await expect(readOut(bo)).toHaveText('Anna made a hidden roll of 1 die. 1 of 5 dice thrown this turn.')
})

test('dice can be Rerolled with the keyboard alone, until all are thrown', async ({ browser, baseURL }) => {
  const { anna, bo } = await startGame(browser, baseURL, [PAIR_OF_TENS, [4], [1, 1, 1, 1]])
  await letBoAccept({ anna, bo })

  await expect(turnHeading(bo)).toBeFocused()
  await bo.keyboard.press('Tab')
  await expect(yourDice(bo).nth(0)).toBeFocused()
  await bo.keyboard.press('Space')
  for (let press = 0; press < 5; press++) await bo.keyboard.press('Tab')
  await expect(button(bo, 'Open roll')).toBeFocused()
  await bo.keyboard.press('Enter')
  await expect(yourDice(bo).nth(0)).toBeDisabled()
  await expect(button(bo, 'Open roll')).toBeFocused()

  for (let press = 0; press < 4; press++) {
    await bo.keyboard.press('Shift+Tab')
    await bo.keyboard.press('Space')
  }
  for (let press = 0; press < 5; press++) await bo.keyboard.press('Tab')
  await expect(button(bo, 'Hidden roll')).toBeFocused()
  await bo.keyboard.press('Enter')

  await expect(yourDice(bo)).toHaveCount(0)
  await expect(turnHeading(bo)).toBeFocused()
  await expectDice(hiddenDice(bo), ['Nine', 'Nine', 'Nine', 'Nine'])
  await expectDice(openDice(bo), ['Queen'])
  await expect(button(bo, 'Hidden roll')).toHaveCount(0)
  await bo.keyboard.press('Tab')
  await expect(bo.getByLabel('Hand', { exact: true })).toBeFocused()
  await expectEveryScreenGood(anna, bo)
})

test('a throw of the wrong number of dice is explained, and nothing is thrown', async ({ browser, baseURL }) => {
  const { anna, bo } = await startGame(browser, baseURL, [PAIR_OF_TENS])
  await letBoAccept({ anna, bo })
  const problem = bo.getByRole('group', { name: 'Your dice' }).getByRole('alert')

  await button(bo, 'Hidden roll').click()
  await expect(problem).toHaveText('Choose at least one die for a hidden roll.')
  await button(bo, 'Open roll').click()
  await expect(problem).toHaveText('Choose one die for an open roll.')
  await expectEveryScreenGood(bo)

  await yourDice(bo).nth(0).check()
  await expect(problem).toBeEmpty()
  await yourDice(bo).nth(1).check()
  await button(bo, 'Open roll').click()
  await expect(problem).toHaveText('Choose one die for an open roll.')
  await expect(yourDice(bo).nth(0)).toBeChecked()
  await expect(yourDice(bo).nth(1)).toBeChecked()
  await expect(readOut(anna)).toHaveText('Bo accepted and is choosing a higher hand to announce.')
})

test('a Reroll that repeats the last result is read out again', async ({ browser, baseURL }) => {
  const { anna, bo } = await startGame(browser, baseURL, [PAIR_OF_TENS, [5], [5]])
  await letBoAccept({ anna, bo })

  for (const [die, thrown] of [[0, 1], [1, 2]]) {
    await yourDice(bo).nth(die).check()
    await button(bo, 'Open roll').click()
    await expect(readOut(anna)).toHaveText(`Bo made an open roll: King. ${thrown} of 5 dice thrown this turn.`)
  }
  await expectDice(openDice(anna), ['King', 'King'])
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

test('a player can name the leftover dice of an Announcement one by one, and only higher ones are offered', async ({ browser, baseURL }) => {
  const { anna, bo } = await startGame(browser, baseURL, [[2, 5, 2, 1, 2]])
  await button(anna, 'Roll the dice').click()
  await anna.getByLabel('Hand', { exact: true }).selectOption('Three of a kind')
  await anna.getByLabel('Face').selectOption('Ten')
  await expect(anna.getByLabel('Second leftover die')).toHaveCount(0)
  await expect(anna.getByLabel('Leftover die', { exact: true }).getByRole('option'))
    .toHaveText(['None', 'Jack', 'Queen', 'King', 'Ace'])
  await anna.getByLabel('Leftover die', { exact: true }).selectOption('Queen')
  await expect(anna.getByLabel('Second leftover die').getByRole('option')).toHaveText(['None', 'Jack'])
  await anna.getByLabel('Second leftover die').selectOption('Jack')
  await expectEveryScreenGood(anna)
  await button(anna, 'Announce').click()

  await expect(bo.getByText('Anna announced Three of a kind, Tens, with Queen and Jack.', { exact: true })).toBeVisible()
  await expect(readOut(bo)).toHaveText('Anna announced Three of a kind, Tens, with Queen and Jack. Your turn. Accept or challenge.')
  await button(bo, 'Accept').click()
  await expect(bo.getByLabel('Hand', { exact: true }).locator('option:checked')).toHaveText('Three of a kind')
  await expect(bo.getByLabel('Face').getByRole('option')).toHaveText(['Ten', 'Jack', 'Queen', 'King', 'Ace'])
  await expect(bo.getByLabel('Leftover die', { exact: true }).getByRole('option')).toHaveText(['King', 'Ace'])
  await expect(bo.getByLabel('Second leftover die').getByRole('option')).toHaveText(['None', 'Jack', 'Queen'])
  await button(bo, 'Announce').click()

  await expect(anna.getByText('Bo announced Three of a kind, Tens, with King.', { exact: true })).toBeVisible()
  await button(anna, 'Challenge').click()
  for (const page of [anna, bo]) {
    await expect(page.getByText('The dice show Three of a kind, Tens, with King and Nine, which is not lower.', { exact: true })).toBeVisible()
  }
  await expect(readOut(bo)).toHaveText('Anna challenged Bo, who announced Three of a kind, Tens, with King. ' +
    "The dice show Three of a kind, Tens, with King and Nine, which is not lower. Anna puts a counter in the pot. Anna's turn.")
})

test('after five aces only a Challenge is offered', async ({ browser, baseURL }) => {
  const { anna, bo } = await startGame(browser, baseURL, [PAIR_OF_TENS])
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
  await expect(anna.getByText('Anna puts a counter in the pot.', { exact: true })).toBeVisible()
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

  const problem = anna.getByRole('region', { name: 'Your turn' }).getByRole('alert')
  await expect(problem).toHaveText('You cannot do that at this point in the round.')
  await expect(button(anna, 'Roll the dice')).toBeFocused()
  await expectEveryScreenGood(anna)

  await button(anna, 'Roll the dice').click()
  await expect(hiddenDice(anna)).toHaveCount(5)
  await expect(problem).toBeEmpty()
})

test('long names fit a screen 320 CSS pixels wide throughout a Round', async ({ browser, baseURL }) => {
  const names = ['W'.repeat(20), 'M'.repeat(20)]
  const { anna, bo } = await startGame(browser, baseURL, [PAIR_OF_TENS, [3], [4]], { names, viewport: { width: 320, height: 640 } })
  await button(anna, 'Roll the dice').click()
  await anna.getByLabel('Hand', { exact: true }).selectOption('Full house')
  await expectFitsScreen(anna)
  await expectFitsScreen(bo)
  await button(anna, 'Announce').click()
  await expect(button(bo, 'Accept')).toBeVisible()
  await expectFitsScreen(anna)
  await expectFitsScreen(bo)
  await button(bo, 'Accept').click()
  for (const die of [0, 1]) {
    await yourDice(bo).nth(die).check()
    await button(bo, die === 0 ? 'Open roll' : 'Hidden roll').click()
    await expect(yourDice(bo).nth(die)).toBeDisabled()
    await expectFitsScreen(anna)
    await expectFitsScreen(bo)
  }
  await button(bo, 'Announce').click()
  await button(anna, 'Challenge').click()
  await expect(revealedDice(anna)).toHaveCount(5)
  await expectFitsScreen(anna)
  await expectFitsScreen(bo)
})
