import { expect } from '@playwright/test'
import { expectAccessible, expectFitsScreen, openPhone, serveWithDice } from './phones.js'

export const FIVE_ACES = [6, 6, 6, 6, 6]
export const FIVE_NINES = [1, 1, 1, 1, 1]
export const PAIR_OF_TENS = [2, 2, 3, 5, 6]

let server

// To run after each test of a file that starts Games.
export async function stopServer () {
  await server?.stop()
}

export async function join (page, link, name) {
  await page.goto(link)
  await page.getByLabel('Your name').fill(name)
  await button(page, 'Join session').click()
  await expect(page.getByRole('heading', { name: 'Waiting for players' })).toBeVisible()
}

// Phones in the Session that Anna, the Host, created. Each throw after the roll-off of its
// first Game comes from `throws`. Everything each phone receives is kept. `init` runs in
// each page before the game's own scripts.
export async function openSession (browser, baseURL, throws, { names = ['Anna', 'Bo'], init, ...phone } = {}) {
  server = await serveWithDice(baseURL, [...names.map((_, player) => player === 0 ? FIVE_ACES : FIVE_NINES), ...throws])
  const phones = await Promise.all(names.map(() => openPhone(browser, 'about:blank', phone)))
  for (const page of phones) {
    if (init) await page.addInitScript(init)
    page.received = []
    page.on('websocket', socket => socket.on('framereceived', ({ payload }) => page.received.push(JSON.parse(payload))))
  }
  const [anna, ...guests] = phones
  await anna.goto(server.url)
  await anna.getByRole('region', { name: 'Start a new session' }).getByLabel('Your name').fill(names[0])
  await button(anna, 'Create session').click()
  const link = await anna.getByLabel('Link to share').inputValue()
  for (const [index, guest] of guests.entries()) await join(guest, link, names[index + 1])
  return { phones, link }
}

// The same phones once Anna has started the Game. `phones` are in play order.
export async function startGame (browser, baseURL, throws, { counters = 3, ...players } = {}) {
  const { phones, link } = await openSession(browser, baseURL, throws, players)
  const [anna, bo] = phones
  await anna.getByLabel('Starting counters').selectOption(String(counters))
  await button(anna, 'Start game').click()
  for (const page of phones) await expect(page.getByRole('heading', { name: 'Game in progress' })).toBeVisible()
  return { anna, bo, phones, link }
}

export const hiddenDice = page => page.getByRole('group', { name: 'Hidden dice' }).getByRole('img')
export const openDice = page => page.getByRole('group', { name: 'Open dice' }).getByRole('img')
// The dice of a player who can Reroll, as checkboxes.
export const yourDice = page => page.getByRole('group', { name: 'Your dice' }).getByRole('checkbox')
export const revealedDice = page => page.getByRole('group', { name: 'Revealed dice' }).getByRole('img')
export const readOut = page => page.getByRole('main').getByRole('status')
export const button = (page, name) => page.getByRole('button', { name, exact: true })
export const turnHeading = page => page.getByRole('heading', { level: 2 }).first()
export const counters = page => page.getByRole('list', { name: 'Play order' }).getByRole('listitem')

export async function expectDice (dice, faces) {
  await expect(dice).toHaveCount(faces.length)
  for (const [index, face] of faces.entries()) await expect(dice.nth(index)).toHaveAccessibleName(face)
}

export async function expectEveryScreenGood (...pages) {
  for (const page of pages) {
    await expectFitsScreen(page)
    await expectAccessible(page)
  }
}
