import { expect } from '@playwright/test'
import { test } from './phones.js'
import { button, expectEveryScreenGood, PAIR_OF_TENS, startGame, stopServer, yourDice } from './game-table.js'

test.afterEach(stopServer)

// Counts the sounds a phone plays: each sound starts one or more sources, and a page that
// the player has not touched yet cannot play any.
function countSounds () {
  window.soundsPlayed = 0
  const start = AudioScheduledSourceNode.prototype.start
  AudioScheduledSourceNode.prototype.start = function (...args) {
    if (this.context.state === 'running') window.soundsPlayed++
    return start.apply(this, args)
  }
}

const soundsPlayed = page => page.evaluate(() => window.soundsPlayed)
const moment = (page, name) => page.locator(`[data-moment="${name}"]`)

// How long a moment takes on the screen from its start, in milliseconds.
const momentLength = locator => locator.evaluate(element => Math.max(...element.getAnimations({ subtree: true })
  .map(animation => {
    const { delay, activeDuration } = animation.effect.getComputedTiming()
    return delay + activeDuration
  })))

// Whether anything in a moment moves, rather than only showing and fading.
const moves = locator => locator.evaluate(element => element.getAnimations({ subtree: true })
  .some(animation => animation.effect.getKeyframes().some(({ transform }) => transform && transform !== 'none')))

const mute = page => page.getByRole('checkbox', { name: 'Mute sounds' })

// Does `action` and checks that every phone shows the moments it causes, each shorter than
// its limit, and plays a sound. They are gone afterwards.
async function expectMoments (phones, action, limits, { moving = true } = {}) {
  const before = await Promise.all(phones.map(soundsPlayed))
  await action()
  for (const [name, limit] of Object.entries(limits)) {
    for (const page of phones) {
      await expect(moment(page, name)).toHaveCount(1)
      expect(await momentLength(moment(page, name))).toBeLessThan(limit)
      expect(await moves(moment(page, name))).toBe(moving)
    }
  }
  for (const [index, page] of phones.entries()) {
    await expect.poll(() => soundsPlayed(page)).toBeGreaterThan(before[index])
    for (const name of Object.keys(limits)) await expect(moment(page, name)).toHaveCount(0)
  }
}

test('every phone shows and plays each moment of a Round, and each is short', async ({ browser, baseURL }) => {
  const { anna, bo } = await startGame(browser, baseURL, [PAIR_OF_TENS, [4], [5, 5]], { init: countSounds })
  const phones = [anna, bo]

  await expectMoments(phones, () => button(anna, 'Roll the dice').click(), { 'cup-slam': 1500 })
  await button(anna, 'Announce').click()
  await button(bo, 'Accept').click()

  await yourDice(bo).nth(0).check()
  await expectMoments(phones, () => button(bo, 'Open roll').click(), { 'die-tumble': 1500 })

  await yourDice(bo).nth(1).check()
  await yourDice(bo).nth(2).check()
  await expectMoments(phones, () => button(bo, 'Hidden roll').click(), { 'cup-slam': 1500 })
  await button(bo, 'Announce').click()

  await expectMoments(phones, () => button(anna, 'Challenge').click(), { 'cup-lift': 2500, 'counter-drop': 1500 })
  await expectEveryScreenGood(anna, bo)
})

test('a player can mute the sounds with the keyboard, and they stay muted after a reload', async ({ browser, baseURL }) => {
  const { anna, bo } = await startGame(browser, baseURL, [PAIR_OF_TENS, [4]], { init: countSounds })
  await expect(mute(bo)).not.toBeChecked()
  await mute(bo).focus()
  await bo.keyboard.press('Space')
  await expect(mute(bo)).toBeChecked()
  await expectEveryScreenGood(bo)

  await bo.reload()
  await expect(mute(bo)).toBeChecked()
  await expect(mute(anna)).not.toBeChecked()
  // Bo touches the page, so that it could play sounds again.
  await bo.getByRole('heading', { level: 1 }).click()

  // Bo still sees the moment, without its sound.
  const heard = await soundsPlayed(bo)
  await button(anna, 'Roll the dice').click()
  await expect(moment(bo, 'cup-slam')).toHaveCount(1)
  await expect(moment(bo, 'cup-slam')).toHaveCount(0)
  expect(await soundsPlayed(bo)).toBe(heard)

  await mute(bo).uncheck()
  await button(anna, 'Announce').click()
  await button(bo, 'Accept').click()
  await yourDice(bo).nth(0).check()
  await expectMoments([anna, bo], () => button(bo, 'Open roll').click(), { 'die-tumble': 1500 })
})

test('a device that asks for reduced motion shows each moment without movement', async ({ browser, baseURL }) => {
  const { anna, bo } = await startGame(browser, baseURL, [PAIR_OF_TENS, [4]], { init: countSounds, reducedMotion: 'reduce' })
  const phones = [anna, bo]
  const still = { moving: false }

  await expectMoments(phones, () => button(anna, 'Roll the dice').click(), { 'cup-slam': 1500 }, still)
  await button(anna, 'Announce').click()
  await button(bo, 'Accept').click()
  await yourDice(bo).nth(0).check()
  await expectMoments(phones, () => button(bo, 'Open roll').click(), { 'die-tumble': 1500 }, still)
  await button(bo, 'Announce').click()
  await expectMoments(phones, () => button(anna, 'Challenge').click(), { 'cup-lift': 2500, 'counter-drop': 1500 }, still)
})

test('play goes on while a moment shows', async ({ browser, baseURL }) => {
  const { anna, bo } = await startGame(browser, baseURL, [PAIR_OF_TENS, PAIR_OF_TENS])
  await button(anna, 'Roll the dice').click()
  await button(anna, 'Announce').click()
  // So that the only moments below are those of the Challenge and the next throw.
  for (const page of [anna, bo]) await expect(moment(page, 'cup-slam')).toHaveCount(0)
  await button(bo, 'Challenge').click()

  await expect(moment(bo, 'cup-lift')).toHaveCount(1)
  await button(bo, 'Roll the dice').click({ timeout: 1000 })
  await expect(bo.getByLabel('Hand', { exact: true })).toBeVisible()

  // The next throw does not cut short the Challenge: its Counter still drops.
  for (const page of [anna, bo]) {
    await expect.poll(() => moment(page, 'counter-drop').evaluate(counter => Number(getComputedStyle(counter).opacity)))
      .toBeGreaterThan(0)
  }
})
