import { expect } from '@playwright/test'
import { serveWithDice, test } from './phones.js'
import {
  button, expectDice, expectEveryScreenGood, FIVE_ACES, FIVE_NINES, hiddenDice, openDice, openSession, readOut,
  revealedDice, stopServer, turnHeading, yourDice
} from './game-table.js'

let server

test.afterEach(async () => {
  await server?.stop()
  server = undefined
  await stopServer()
})

// Moves focus forward with Tab alone until `target` has it, and checks that each control
// on the way shows where focus is.
async function tabTo (page, target) {
  for (let press = 0; press < 40; press++) {
    await page.keyboard.press('Tab')
    const focus = await page.evaluate(() => {
      const element = document.activeElement
      if (!element || element === document.body) return null
      const { outlineStyle, outlineWidth } = getComputedStyle(element)
      return { visible: element.matches(':focus-visible') && outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2, html: element.outerHTML.slice(0, 80) }
    })
    if (focus) expect(focus.visible, `focus is visible on ${focus.html}`).toBe(true)
    if (await target.evaluate(element => element === document.activeElement)) return
  }
  throw new Error('Tab never reached the control.')
}

test('a whole Game can be played with the keyboard alone, and every screen on the way is accessible', async ({ browser, baseURL }) => {
  server = await serveWithDice(baseURL, [
    FIVE_ACES, FIVE_NINES,
    // Anna's throw: Jack, Jack, Queen, Queen, Ten. Bo's Open roll of the Ten, then a Hidden
    // roll of both Jacks.
    [3, 3, 4, 4, 2], [1], [5, 5]
  ])
  const [anna, bo] = await Promise.all([1, 2].map(() => browser.newContext().then(context => context.newPage())))

  await anna.goto(server.url)
  await expectEveryScreenGood(anna)
  await tabTo(anna, anna.getByRole('region', { name: 'Start a new session' }).getByLabel('Your name'))
  await anna.keyboard.type('Anna')
  await anna.keyboard.press('Enter')
  await expect(anna.getByRole('heading', { name: 'Waiting for players' })).toBeFocused()
  await expectEveryScreenGood(anna)
  const link = await anna.getByLabel('Link to share').inputValue()

  await bo.goto(link)
  await tabTo(bo, bo.getByLabel('Your name'))
  await bo.keyboard.type('Bo')
  await bo.keyboard.press('Enter')
  await expect(bo.getByRole('heading', { name: 'Waiting for players' })).toBeFocused()
  await expectEveryScreenGood(anna, bo)

  await tabTo(anna, anna.getByLabel('Starting counters'))
  await anna.keyboard.press('ArrowUp')
  await anna.keyboard.press('ArrowUp')
  await expect(anna.getByLabel('Starting counters')).toHaveValue('1')
  await tabTo(anna, button(anna, 'Start game'))
  await anna.keyboard.press('Enter')
  for (const page of [anna, bo]) await expect(page.getByRole('heading', { name: 'Game in progress' })).toBeFocused()
  await expectEveryScreenGood(anna, bo)

  await tabTo(anna, button(anna, 'Roll the dice'))
  await anna.keyboard.press('Enter')
  await expectDice(hiddenDice(anna), ['Jack', 'Jack', 'Queen', 'Queen', 'Ten'])
  await expectEveryScreenGood(anna, bo)
  await tabTo(anna, button(anna, 'Announce'))
  await anna.keyboard.press('Enter')
  await expect(readOut(bo)).toHaveText('Anna announced Highest single number, Nine. Your turn. Accept or challenge.')
  await expectEveryScreenGood(anna, bo)

  await tabTo(bo, bo.getByLabel('Mute sounds'))
  await bo.keyboard.press('Space')
  await expect(bo.getByLabel('Mute sounds')).toBeChecked()
  await tabTo(bo, button(bo, 'Accept'))
  await bo.keyboard.press('Enter')
  await expectDice(yourDice(bo), ['Die 1: Ten', 'Die 2: Jack', 'Die 3: Jack', 'Die 4: Queen', 'Die 5: Queen'])
  await expectEveryScreenGood(anna, bo)

  await tabTo(bo, yourDice(bo).nth(0))
  await bo.keyboard.press('Space')
  await tabTo(bo, button(bo, 'Open roll'))
  await bo.keyboard.press('Enter')
  await expectDice(openDice(anna), ['Nine'])
  await expectEveryScreenGood(anna, bo)

  await tabTo(bo, yourDice(bo).nth(1))
  await bo.keyboard.press('Space')
  await tabTo(bo, yourDice(bo).nth(2))
  await bo.keyboard.press('Space')
  await expect(yourDice(bo).nth(2)).toBeChecked()
  await tabTo(bo, button(bo, 'Hidden roll'))
  await bo.keyboard.press('Enter')
  await expect(anna.getByText('Bo made a hidden roll of 2 dice.', { exact: true })).toBeVisible()
  await expectEveryScreenGood(anna, bo)

  await tabTo(bo, bo.getByLabel('Hand', { exact: true }))
  await bo.keyboard.press('ArrowDown')
  await expect(bo.getByLabel('Hand', { exact: true })).toHaveValue('One pair')
  await tabTo(bo, button(bo, 'Announce'))
  await bo.keyboard.press('Enter')
  await expect(readOut(anna)).toHaveText('Bo announced One pair, Nines. Your turn. Accept or challenge.')
  await expectEveryScreenGood(anna, bo)

  await tabTo(anna, button(anna, 'Challenge'))
  await anna.keyboard.press('Enter')
  for (const page of [anna, bo]) {
    await expect(turnHeading(page)).toHaveText('Bo wins the game')
    await expectDice(revealedDice(page), ['Nine', 'Queen', 'Queen', 'King', 'King'])
  }
  await expectEveryScreenGood(anna, bo)

  await tabTo(anna, button(anna, 'Play again'))
  await anna.keyboard.press('Enter')
  for (const page of [anna, bo]) await expect(page.getByRole('heading', { name: 'Waiting for players' })).toBeFocused()
  await expectEveryScreenGood(anna, bo)
})

// Everything each page's live regions said, in order, kept in the page.
function keepWhatIsReadOut () {
  window.readOut = []
  new MutationObserver(() => {
    for (const region of document.querySelectorAll('[role="status"], [role="alert"], [aria-live]')) {
      const text = region.textContent.trim()
      if (text && region.lastText !== text) window.readOut.push(text)
      region.lastText = text
    }
  }).observe(document, { subtree: true, childList: true, characterData: true })
}

// What a screen reader can find on the page now or heard from it so far, without the
// options of the Announcement form: those name every face.
async function readable (page) {
  const tree = (await page.locator('body').ariaSnapshot()).split('\n').filter(line => !/^\s*- option /.test(line))
  return [...tree, ...await page.evaluate(() => window.readOut)].join('\n')
}

async function expectNotReadOut (page, faces) {
  expect(await readable(page)).not.toMatch(new RegExp(`\\b(${faces.join('|')})s?\\b`))
}

test('screen reader text never names hidden dice to a player who may not see them', async ({ browser, baseURL }) => {
  // The roll-off shows only Aces and Nines, so any other face read out comes from hidden dice.
  const { phones: [anna, bo, cleo] } = await openSession(browser, baseURL, [
    // Anna's throw. Bo's Open roll of the Ten, then a Hidden roll of both Jacks.
    [3, 3, 4, 4, 2], [1], [5, 5]
  ], { names: ['Anna', 'Bo', 'Cleo'], init: keepWhatIsReadOut })
  await anna.getByLabel('Starting counters').selectOption('1')
  await button(anna, 'Start game').click()
  await button(anna, 'Roll the dice').click()
  await expect(readOut(anna)).toHaveText('You rolled Jack, Jack, Queen, Queen, Ten. Announce a hand.')
  await button(anna, 'Announce').click()
  await expect(readOut(cleo)).toHaveText("Anna announced Highest single number, Nine. Bo's turn.")
  await expect(readOut(bo)).toHaveText('Anna announced Highest single number, Nine. Your turn. Accept or challenge.')
  for (const page of [bo, cleo]) await expectNotReadOut(page, ['Ten', 'Jack', 'Queen', 'King'])

  await button(bo, 'Accept').click()
  await expect(readOut(bo)).toContainText('The dice show Ten, Jack, Jack, Queen, Queen.')
  await yourDice(bo).nth(0).check()
  await button(bo, 'Open roll').click()
  await expect(readOut(cleo)).toContainText('Bo made an open roll: Nine.')
  await yourDice(bo).nth(1).check()
  await yourDice(bo).nth(2).check()
  await button(bo, 'Hidden roll').click()
  await expect(readOut(bo)).toHaveText('You made a hidden roll of 2 dice: King, King. 3 of 5 dice thrown this turn. ' +
    'Your dice show Nine, King, King, Queen, Queen.')
  await expect(readOut(anna)).toHaveText('Bo made a hidden roll of 2 dice. 3 of 5 dice thrown this turn.')
  await bo.getByLabel('Hand', { exact: true }).selectOption('One pair')
  await button(bo, 'Announce').click()
  await expect(readOut(cleo)).toHaveText('Bo announced One pair, Nines. Your turn. Accept or challenge.')
  await expect(readOut(anna)).toHaveText("Bo announced One pair, Nines. Cleo's turn.")

  await expectNotReadOut(cleo, ['Ten', 'Jack', 'Queen', 'King'])
  // Anna saw her own throw, but not what Bo rolled after accepting it.
  await expectNotReadOut(anna, ['King'])

  // The Challenge shows everyone the dice.
  await button(cleo, 'Challenge').click()
  for (const page of [anna, bo, cleo]) await expectDice(revealedDice(page), ['Nine', 'Queen', 'Queen', 'King', 'King'])
})

test('with text at twice its size, the Announcement and Reroll forms fit without scrolling sideways', async ({ browser, baseURL }) => {
  const doubleText = () => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '200%' })
  const { phones: [anna, bo] } = await openSession(browser, baseURL, [[3, 3, 4, 4, 2]], { init: doubleText })
  await anna.getByLabel('Starting counters').selectOption('1')
  await button(anna, 'Start game').click()
  await button(anna, 'Roll the dice').click()
  await expect(anna.getByLabel('Hand', { exact: true })).toHaveValue('Highest single number')
  await expectEveryScreenGood(anna)
  await button(anna, 'Announce').click()
  await button(bo, 'Accept').click()
  await expect(yourDice(bo)).toHaveCount(5)
  await expectEveryScreenGood(bo)
})
