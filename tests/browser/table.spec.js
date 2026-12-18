import { expect } from '@playwright/test'
import { test } from './phones.js'
import {
  button, counters, expectDice, expectEveryScreenGood, openDice, PAIR_OF_TENS, startGame, stopServer, turnHeading, yourDice
} from './game-table.js'

test.afterEach(stopServer)

const NARROW_PHONE = { width: 375, height: 667 }
// Eight players with names of the longest allowed length.
const NAMES = ['Anna', 'Bo', 'Cleo', 'Dag', 'Eli', 'Fia', 'Gus', 'Hedvig'].map(name => name.padEnd(20, 'x'))

// Every element that `locator` finds is within the width of the screen.
async function expectWithinScreen (locator) {
  await expect(locator.first()).toBeVisible()
  for (const element of await locator.all()) {
    const { x, width } = await element.boundingBox()
    expect(x).toBeGreaterThanOrEqual(0)
    expect(x + width).toBeLessThanOrEqual(NARROW_PHONE.width)
  }
}

test('with eight players, a narrow phone shows names, Counters, Turn, Announcement and dice', async ({ browser, baseURL }) => {
  const { phones } = await startGame(browser, baseURL, [PAIR_OF_TENS, [6]], {
    names: NAMES, counters: 10, viewport: NARROW_PHONE
  })
  const [anna, bo, ...onlookers] = phones

  await button(anna, 'Roll the dice').click()
  await button(anna, 'Announce').click()
  await button(bo, 'Accept').click()
  await yourDice(bo).first().check()
  await button(bo, 'Open roll').click()

  for (const page of phones) {
    await expect(counters(page)).toHaveCount(8)
    for (const [place, name] of NAMES.entries()) {
      await expect(counters(page).nth(place)).toContainText(name)
      await expect(counters(page).nth(place)).toContainText('10 counters')
    }
    await expectWithinScreen(counters(page))
    await expectWithinScreen(turnHeading(page))
    await expectWithinScreen(page.getByText(`${NAMES[0]} announced Highest single number, Nine.`, { exact: true }))
  }
  await expect(counters(anna).nth(1)).toContainText('Current turn')
  // Bo threw the first Ten again, as an Open roll, and got an Ace.
  await expectDice(yourDice(bo), ['Die 1: Ace Face up Thrown', 'Die 2: Ten', 'Die 3: Jack', 'Die 4: King', 'Die 5: Ace'])
  for (const page of [anna, ...onlookers]) await expectDice(openDice(page), ['Ace'])
  const rerollTray = bo.getByRole('group', { name: 'Your dice' })
  await expect(rerollTray.locator('img')).toHaveCount(5)
  await expectWithinScreen(rerollTray.locator('img'))
  await expectWithinScreen(yourDice(bo))
  for (const page of [anna, ...onlookers]) await expectWithinScreen(openDice(page))
  await expectEveryScreenGood(...phones)
})
