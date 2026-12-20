import { expect } from '@playwright/test'
import { controlConnection, openPhone, test } from './phones.js'
import {
  button, counters, expectDice, expectEveryScreenGood, hiddenDice, join, openDice, openSession, PAIR_OF_TENS, readOut, revealedDice,
  startGame, stopServer, turnHeading, yourDice
} from './game-table.js'

test.afterEach(stopServer)

const WATCHING = 'You are watching this game. You join it, last in play order, when the round in progress is complete.'
const WATCHING_REMOVED = 'The host removed you while you were away, so you are watching this game. You join it, last in play order, when the round in progress is complete.'

// A phone that keeps everything it receives, at the front page of the server of `link`.
async function frontPage (browser, link) {
  const page = await openPhone(browser, 'about:blank')
  page.received = []
  page.on('websocket', socket => socket.on('framereceived', ({ payload }) => page.received.push(JSON.parse(payload))))
  await page.goto(new URL('/', link).href)
  return page
}

async function joinByCode (page, link, name) {
  const form = page.getByRole('region', { name: 'Join a session' })
  await form.getByLabel('Session code').fill(new URL(link).searchParams.get('code'))
  await form.getByLabel('Your name').fill(name)
  await button(page, 'Join session').click()
}

test('someone who joins a Game in progress watches it, never seeing hidden dice', async ({ browser, baseURL }) => {
  const { anna, bo, link } = await startGame(browser, baseURL, [PAIR_OF_TENS, [1]])
  const cleo = await frontPage(browser, link)
  await joinByCode(cleo, link, 'Cleo')

  await expect(cleo.getByRole('heading', { name: 'Game in progress', level: 1 })).toBeFocused()
  await expect(cleo.getByText(WATCHING, { exact: true })).toBeVisible()
  await expect(cleo.getByText('Watching: Cleo (you)', { exact: true })).toBeVisible()
  await expect(counters(cleo)).toHaveCount(2)
  await expect(turnHeading(cleo)).toHaveText("Anna's turn")
  for (const page of [anna, bo]) {
    await expect(page.getByText('Watching: Cleo', { exact: true })).toBeVisible()
    await expect(readOut(page)).toHaveText('Cleo is watching.')
    await expect(page.getByText(WATCHING)).toHaveCount(0)
  }
  await expectEveryScreenGood(cleo, anna)

  await button(anna, 'Roll the dice').click()
  await expect(hiddenDice(anna)).toHaveCount(5)
  await expect(readOut(cleo)).toHaveText('Anna rolled the dice and is choosing a hand to announce.')
  await expect(hiddenDice(cleo)).toHaveCount(0)
  await expect(cleo.getByRole('button')).toHaveCount(0)

  await anna.getByLabel('Hand', { exact: true }).selectOption('One pair')
  await button(anna, 'Announce').click()
  await button(bo, 'Accept').click()
  await expect(yourDice(bo)).toHaveCount(5)
  await bo.getByRole('checkbox', { name: 'Die 1: Ten' }).check()
  await button(bo, 'Open roll').click()
  await expectDice(openDice(cleo), ['Nine'])
  await expect(cleo.getByText('Bo made an open roll: Nine.', { exact: true })).toBeVisible()
  await expect(hiddenDice(cleo)).toHaveCount(0)

  // Reloading, they still watch.
  await cleo.reload()
  await expect(cleo.getByText('Watching: Cleo (you)', { exact: true })).toBeVisible()
  await expectDice(openDice(cleo), ['Nine'])
  await expectEveryScreenGood(cleo)

  await bo.getByLabel('Hand', { exact: true }).selectOption('Five of a kind')
  await button(bo, 'Announce').click()
  await button(anna, 'Challenge').click()
  await expect(revealedDice(cleo)).toHaveCount(5)

  // No frame this device received had hidden dice.
  const games = cleo.received.filter(({ type }) => type === 'session').map(({ session }) => session.game)
  expect(games.length).toBeGreaterThan(3)
  for (const game of games) {
    expect(game).not.toHaveProperty('dice')
    expect(game).not.toHaveProperty('faceUp')
    expect(game).not.toHaveProperty('thrown')
  }
})

test('a removed player who joins by code again in the same browser watches, and is told why', async ({ browser, baseURL }) => {
  const { anna, phones: [, bo, cleo], link } = await startGame(browser, baseURL, [], { names: ['Anna', 'Bo', 'Cleo'] })
  const context = bo.context()
  await bo.close()
  await expect(counters(anna).nth(1)).toContainText('Disconnected')
  await button(anna, 'Remove Bo').click()
  await expect(counters(anna).nth(1)).toContainText('Removed')

  const again = await context.newPage()
  await again.goto(new URL('/', link).href)
  await joinByCode(again, link, 'Bo')

  await expect(again.getByText(WATCHING_REMOVED, { exact: true })).toBeVisible()
  await expect(again.getByText('Watching: Bo (you)', { exact: true })).toBeVisible()
  for (const page of [anna, cleo]) await expect(page.getByText('Watching: Bo', { exact: true })).toBeVisible()
  await expect(button(anna, 'Remove Bo')).toHaveCount(0)
  await expectEveryScreenGood(again)

  // While they are away, every phone says so.
  await again.close()
  for (const page of [anna, cleo]) {
    await expect(page.getByText('Watching: Bo (disconnected)', { exact: true })).toBeVisible()
    await expect(readOut(page)).toHaveText('Bo is disconnected.')
  }
})

test('a removed player whose name was taken joins with another, and is told why they watch', async ({ browser, baseURL }) => {
  const { anna, phones: [, bo], link } = await startGame(browser, baseURL, [], { names: ['Anna', 'Bo', 'Cleo'] })
  const context = bo.context()
  await bo.close()
  await expect(counters(anna).nth(1)).toContainText('Disconnected')
  await button(anna, 'Remove Bo').click()
  await expect(counters(anna).nth(1)).toContainText('Removed')
  const newcomer = await frontPage(browser, link)
  await joinByCode(newcomer, link, 'BO')
  await expect(anna.getByText('Watching: BO', { exact: true })).toBeVisible()

  const again = await context.newPage()
  await again.goto(link)
  await expect(again.getByLabel('Your name')).toHaveAccessibleDescription(
    'You no longer have a place in this session. You can join it again as a new player.')
  await again.getByLabel('Your name').fill('Bo')
  await button(again, 'Join session').click()
  await expect(again.getByLabel('Your name')).toHaveAccessibleDescription(/already called BO/)
  await again.getByLabel('Your name').fill('Bob')
  await button(again, 'Join session').click()

  await expect(again.getByText(WATCHING_REMOVED, { exact: true })).toBeVisible()
  await expect(again.getByText('Watching: BO, Bob (you)', { exact: true })).toBeVisible()
  await expectEveryScreenGood(again)
})

test('a removed player whose browser keeps nothing and whose name was taken is told why they watch, while the page stays open', async ({ browser }) => {
  const anna = await openPhone(browser)
  await anna.getByRole('region', { name: 'Start a new session' }).getByLabel('Your name').fill('Anna')
  await button(anna, 'Create session').click()
  const link = await anna.getByLabel('Link to share').inputValue()
  const bo = await openPhone(browser, 'about:blank')
  // As Chrome and Firefox do when a player blocks site data: the key of the seat is only in the page.
  await bo.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get () { throw new DOMException('Blocked', 'SecurityError') } })
  })
  const connection = await controlConnection(bo)
  await join(bo, link, 'Bo')
  await join(await openPhone(browser), link, 'Cleo')
  await button(anna, 'Start game').click()
  await expect(bo.getByRole('heading', { name: 'Game in progress' })).toBeVisible()

  // Bo's phone loses its connection, but the page stays open.
  await connection.cut()
  const boOnAnna = counters(anna).filter({ hasText: 'Bo' })
  await expect(boOnAnna).toContainText('Disconnected')
  await button(anna, 'Remove Bo').click()
  await expect(boOnAnna).toContainText('Removed')
  await joinByCode(await frontPage(browser, link), link, 'BO')
  await expect(anna.getByText('Watching: BO', { exact: true })).toBeVisible()

  connection.restore()
  await expect(bo.getByLabel('Your name')).toHaveAccessibleDescription(
    'You no longer have a place in this session. You can join it again as a new player.')
  await bo.getByLabel('Your name').fill('Bob')
  await button(bo, 'Join session').click()

  await expect(bo.getByText(WATCHING_REMOVED, { exact: true })).toBeVisible()
  await expect(bo.getByText('Watching: BO, Bob (you)', { exact: true })).toBeVisible()
  await expect(anna.getByText('Watching: BO, Bob', { exact: true })).toBeVisible()
})

for (const [how, comeBack] of [
  ['reopening the link', (page, link) => page.goto(link)],
  ['joining by code', async (page, link) => {
    await page.goto(new URL('/', link).href)
    await joinByCode(page, link, 'Cleo')
  }]
]) {
  test(`a player removed from the waiting list watches the Game started since, ${how}, and is told why`, async ({ browser, baseURL }) => {
    const { phones: [anna, bo, cleo], link } = await openSession(browser, baseURL, [], { names: ['Anna', 'Bo', 'Cleo'] })
    const context = cleo.context()
    await cleo.close()
    const cleoOnAnna = anna.getByRole('list', { name: 'Players' }).getByRole('listitem').filter({ hasText: 'Cleo' })
    await expect(cleoOnAnna).toContainText('Disconnected')
    await button(anna, 'Remove Cleo').click()
    await expect(cleoOnAnna).toHaveCount(0)
    await button(anna, 'Start game').click()
    for (const page of [anna, bo]) await expect(page.getByRole('heading', { name: 'Game in progress' })).toBeVisible()

    const again = await context.newPage()
    await comeBack(again, link)

    await expect(again.getByText(WATCHING_REMOVED, { exact: true })).toBeVisible()
    await expect(again.getByText('Watching: Cleo (you)', { exact: true })).toBeVisible()
    for (const page of [anna, bo]) await expect(page.getByText('Watching: Cleo', { exact: true })).toBeVisible()
    await expectEveryScreenGood(again)
  })
}

// Anna's Session with Bo and Cleo in the waiting list. Bo's connection can be cut while his
// page stays open.
async function waitingListWithBoOnALine (browser) {
  const anna = await openPhone(browser)
  await anna.getByRole('region', { name: 'Start a new session' }).getByLabel('Your name').fill('Anna')
  await button(anna, 'Create session').click()
  const link = await anna.getByLabel('Link to share').inputValue()
  const bo = await openPhone(browser, 'about:blank')
  const connection = await controlConnection(bo)
  await join(bo, link, 'Bo')
  const cleo = await openPhone(browser)
  await join(cleo, link, 'Cleo')
  return { anna, bo, cleo, connection, link }
}

// The Host removes Bo, whose page lost its connection, from the waiting list.
async function removeBoFromWaitingList (anna, connection) {
  await connection.cut()
  const boOnAnna = anna.getByRole('list', { name: 'Players' }).getByRole('listitem').filter({ hasText: 'Bo' })
  await expect(boOnAnna).toContainText('Disconnected')
  await button(anna, 'Remove Bo').click()
  await expect(boOnAnna).toHaveCount(0)
}

test('a player removed from the waiting list whose page heard of it there watches the Game started since, and is told why', async ({ browser }) => {
  const { anna, bo, cleo, connection, link } = await waitingListWithBoOnALine(browser)
  await removeBoFromWaitingList(anna, connection)
  connection.restore()
  await expect(bo.getByLabel('Your name')).toHaveAccessibleDescription(
    'You no longer have a place in this session. You can join it again as a new player.')

  await button(anna, 'Start game').click()
  for (const page of [anna, cleo]) await expect(page.getByRole('heading', { name: 'Game in progress' })).toBeVisible()
  await bo.goto(link)

  await expect(bo.getByText(WATCHING_REMOVED, { exact: true })).toBeVisible()
  await expect(bo.getByText('Watching: Bo (you)', { exact: true })).toBeVisible()
  for (const page of [anna, cleo]) await expect(page.getByText('Watching: Bo', { exact: true })).toBeVisible()
})

test('an older tab with the key of a removed seat gets no place once a newer tab of that browser joined again', async ({ browser }) => {
  const { anna, bo, cleo, connection, link } = await waitingListWithBoOnALine(browser)
  await removeBoFromWaitingList(anna, connection)

  // A newer tab of Bo's browser rejoins the waiting list as Bob.
  const newer = await bo.context().newPage()
  await newer.goto(link)
  await expect(newer.getByLabel('Your name')).toHaveAccessibleDescription(
    'You no longer have a place in this session. You can join it again as a new player.')
  await newer.getByLabel('Your name').fill('Bob')
  await button(newer, 'Join session').click()
  await expect(newer.getByRole('heading', { name: 'Waiting for players' })).toBeVisible()
  await button(anna, 'Start game').click()
  for (const page of [anna, cleo, newer]) await expect(page.getByRole('heading', { name: 'Game in progress' })).toBeVisible()

  // The older tab, which still has Bo's removed key, connects again.
  connection.restore()
  await expect(bo.getByLabel('Your name')).toHaveAccessibleDescription(
    'You no longer have a place in this session. You can join it again as a new player.')
  for (const page of [anna, cleo, newer]) {
    await expect(page.getByText(/^Watching:/)).toHaveCount(0)
    await expect(counters(page)).toHaveCount(3)
    await expect(counters(page).filter({ hasText: 'Bob' })).toHaveCount(1)
  }
  await expect(newer.getByRole('heading', { name: 'Game in progress' })).toBeVisible()
})

test('an older tab that watches by the key of a removed seat, put apart by a newer tab, keeps watching after reloading', async ({ browser }) => {
  const { anna, bo, cleo, connection, link } = await waitingListWithBoOnALine(browser)
  await removeBoFromWaitingList(anna, connection)

  // A newer tab of Bo's browser opens the link and is told, which puts Bo's key apart.
  const newer = await bo.context().newPage()
  await newer.goto(link)
  await expect(newer.getByLabel('Your name')).toHaveAccessibleDescription(
    'You no longer have a place in this session. You can join it again as a new player.')
  await button(anna, 'Start game').click()
  for (const page of [anna, cleo]) await expect(page.getByRole('heading', { name: 'Game in progress' })).toBeVisible()

  // The older tab, which still has that key, connects again and watches.
  connection.restore()
  await expect(bo.getByText(WATCHING_REMOVED, { exact: true })).toBeVisible()
  await expect(bo.getByText('Watching: Bo (you)', { exact: true })).toBeVisible()

  await bo.reload()
  await expect(bo.getByText(WATCHING_REMOVED, { exact: true })).toBeVisible()
  await expect(bo.getByText('Watching: Bo (you)', { exact: true })).toBeVisible()
  for (const page of [anna, cleo]) await expect(page.getByText('Watching: Bo', { exact: true })).toBeVisible()
})

test('an older tab whose place by the key of a removed seat comes late leaves the seat a newer tab got since', async ({ browser, baseURL }) => {
  const { phones: [anna, cleo], link } = await openSession(browser, baseURL, [PAIR_OF_TENS], { names: ['Anna', 'Cleo'] })
  const bo = await openPhone(browser, 'about:blank')
  const connection = await controlConnection(bo)
  await join(bo, link, 'Bo')
  await removeBoFromWaitingList(anna, connection)

  // A second tab of Bo's browser opens the link and is told, which puts Bo's key apart.
  const second = await bo.context().newPage()
  await second.goto(link)
  await expect(second.getByLabel('Your name')).toHaveAccessibleDescription(
    'You no longer have a place in this session. You can join it again as a new player.')
  await anna.getByLabel('Starting counters').selectOption('1')
  await button(anna, 'Start game').click()
  for (const page of [anna, cleo]) await expect(page.getByRole('heading', { name: 'Game in progress' })).toBeVisible()

  // The first tab connects again and gets the place of an Observer, but that answer is held up.
  const held = connection.holdNext()
  connection.restore()
  await held
  for (const page of [anna, cleo]) await expect(page.getByText('Watching: Bo', { exact: true })).toBeVisible()

  // The second tab takes that place and closes, and the Host plays again, which ends it.
  await second.goto(link)
  await expect(second.getByText('Watching: Bo (you)', { exact: true })).toBeVisible()
  await second.close()
  for (const page of [anna, cleo]) await expect(page.getByText('Watching: Bo (disconnected)', { exact: true })).toBeVisible()
  await button(anna, 'Roll the dice').click()
  await anna.getByLabel('Hand', { exact: true }).selectOption('Five of a kind')
  await anna.getByLabel('Face').selectOption('Ace')
  await button(anna, 'Announce').click()
  await button(cleo, 'Challenge').click()
  await expect(turnHeading(anna)).toHaveText('Cleo wins the game')
  await button(anna, 'Play again').click()

  // Bo joins the waiting list in a third tab.
  const third = await bo.context().newPage()
  await join(third, link, 'Bo')
  const waitingList = anna.getByRole('list', { name: 'Players' }).getByRole('listitem')
  await expect(waitingList).toHaveText(['Anna (you) Host', 'Cleo', 'Bo'])

  // The held-up answer reaches the first tab, just before it learns that another tab has the place.
  connection.release()
  await expect(bo.getByText('You opened this session in another tab or window.', { exact: false })).toBeVisible()

  await third.reload()
  await expect(third.getByRole('heading', { name: 'Waiting for players' })).toBeVisible()
  await expect(third.getByRole('list', { name: 'Players' }).getByRole('listitem')).toHaveText(['Anna Host', 'Cleo', 'Bo (you)'])
  await expect(waitingList).toHaveText(['Anna (you) Host', 'Cleo', 'Bo'])
})
