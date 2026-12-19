import { expect } from '@playwright/test'
import { controlConnection, openPhone, test } from './phones.js'
import {
  button, counters, expectDice, expectEveryScreenGood, FIVE_ACES, hiddenDice, join, openDice, openSession, PAIR_OF_TENS,
  readOut, startGame, stopServer, turnHeading, yourDice
} from './game-table.js'

test.afterEach(stopServer)

const LOST = 'The connection to the game was lost. Connecting again…'
const WAITS_FOR_BO = 'Bo is disconnected. The game waits until they are back or the host removes them.'
const MOVED = 'You opened this session in another tab or window. Reload this page to play here instead.'

const waitingList = page => page.getByRole('list', { name: 'Players' }).getByRole('listitem')

// Closes the page and keeps the browser, as a player who leaves. Resolves with a new page.
async function closeAndOpen (page, link) {
  const context = page.context()
  await page.close()
  return {
    open: async () => {
      const again = await context.newPage()
      await again.goto(link)
      return again
    }
  }
}

async function createSession (page, name) {
  await page.goto('/')
  await page.getByRole('region', { name: 'Start a new session' }).getByLabel('Your name').fill(name)
  await button(page, 'Create session').click()
  return page.getByLabel('Link to share').inputValue()
}

test('a player closes the page on their Turn and reopens the link: same Counters and dice, while the others wait', async ({ browser, baseURL }) => {
  const { anna, bo, link } = await startGame(browser, baseURL, [PAIR_OF_TENS, [6]], { counters: 4 })
  await button(anna, 'Roll the dice').click()
  await button(anna, 'Announce').click()
  await button(bo, 'Accept').click()
  await yourDice(bo).nth(0).check()
  await button(bo, 'Open roll').click()
  await expectDice(openDice(anna), ['Ace'])

  const { open } = await closeAndOpen(bo, link)

  await expect(counters(anna).nth(1).getByText('Disconnected', { exact: true })).toBeVisible()
  await expect(counters(anna).nth(0).getByText('Disconnected', { exact: true })).toHaveCount(0)
  await expect(anna.getByRole('strong').filter({ hasText: WAITS_FOR_BO })).toBeVisible()
  await expect(readOut(anna)).toHaveText(WAITS_FOR_BO)
  await expect(hiddenDice(anna)).toHaveCount(0)
  await expectEveryScreenGood(anna)

  const again = await open()

  await expect(again.getByRole('heading', { name: 'Game in progress' })).toBeFocused()
  await expect(turnHeading(again)).toHaveText('Your turn')
  await expect(counters(again).nth(1)).toContainText('Bo (you)')
  await expect(counters(again).nth(1)).toContainText('4 counters')
  await expect(yourDice(again)).toHaveCount(5)
  await expect(yourDice(again).nth(0)).toBeDisabled()
  await expect(again.getByRole('checkbox', { name: 'Die 1: Ace Face up Thrown' })).toBeVisible()
  await expect(again.getByRole('checkbox', { name: 'Die 5: Ace' })).toBeEnabled()
  await expectEveryScreenGood(again)
  await expect(anna.getByText('Disconnected', { exact: true })).toHaveCount(0)
  await expect(readOut(anna)).toHaveText('Bo is back.')

  await button(again, 'Announce').click()
  await expect(turnHeading(anna)).toHaveText('Your turn')
})

test('in the waiting list, the Host role moves to the next connected player, who starts the Game', async ({ browser }) => {
  const anna = await openPhone(browser)
  const link = await createSession(anna, 'Anna')
  const [bo, cleo] = [await openPhone(browser), await openPhone(browser)]
  await join(bo, link, 'Bo')
  await join(cleo, link, 'Cleo')

  await anna.reload()

  await expect(waitingList(anna)).toHaveText(['Anna (you)', 'Bo Host', 'Cleo'])
  await expect(anna.getByRole('heading', { name: 'Waiting for players' })).toBeFocused()
  await expect(button(anna, 'Start game')).toHaveCount(0)
  await expect(readOut(cleo)).toHaveText('Anna is back.')

  const { open } = await closeAndOpen(anna, link)
  for (const page of [bo, cleo]) {
    await expect(waitingList(page).nth(0)).toHaveText(page === bo ? 'Anna Disconnected Remove Anna' : 'Anna Disconnected')
    await expect(readOut(page)).toHaveText('Anna is disconnected.')
    await expectEveryScreenGood(page)
  }
  // The next Host after Bo is Cleo, as Anna is away.
  await bo.close()
  await expect(waitingList(cleo)).toHaveText(['Anna Disconnected Remove Anna', 'Bo Disconnected Remove Bo', 'Cleo (you) Host'])
  await expect(readOut(cleo)).toHaveText('Bo is disconnected. You are now the host.')
  await expectEveryScreenGood(cleo)

  const annaAgain = await open()
  await expect(waitingList(annaAgain)).toHaveText(['Anna (you)', 'Bo Disconnected', 'Cleo Host'])
  await button(cleo, 'Start game').focus()
  await cleo.keyboard.press('Enter')
  await expect(annaAgain.getByRole('heading', { name: 'Game in progress' })).toBeVisible()
})

test('a player who loses the connection gets back by themselves, and no action is lost unseen', async ({ browser, baseURL }) => {
  const { anna, bo, link } = await startGame(browser, baseURL, [FIVE_ACES], { counters: 2 })
  const annaAgain = await (await closeAndOpen(anna, link)).open()
  await expect(readOut(bo)).toHaveText('Anna is back.')
  const connection = await controlConnection(annaAgain)
  await annaAgain.reload()
  await expect(turnHeading(annaAgain)).toHaveText('Your turn')

  await connection.cut()

  await expect(annaAgain.getByRole('alert').first()).toHaveText(LOST)
  await expect(counters(bo).nth(0)).toContainText('Disconnected')
  await button(annaAgain, 'Roll the dice').click()
  await expect(annaAgain.getByText('You are not connected to the game. Try again in a moment.', { exact: true })).toBeVisible()
  await expectEveryScreenGood(annaAgain)

  connection.restore()

  await expect(annaAgain.getByText(LOST)).toHaveCount(0)
  await expect(counters(bo).nth(0)).not.toContainText('Disconnected')
  await expect(annaAgain.getByText('You are not connected to the game. Try again in a moment.')).toHaveCount(0)
  await button(annaAgain, 'Roll the dice').click()
  await expectDice(hiddenDice(annaAgain), Array(5).fill('Ace'))
})

test('a phone that wakes up with a dead connection connects again', async ({ browser }) => {
  const anna = await openPhone(browser)
  await anna.clock.install()
  const connection = await controlConnection(anna)
  const link = await createSession(anna, 'Anna')
  connection.silence()
  const bo = await openPhone(browser)
  await join(bo, link, 'Bo')
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host'])

  await anna.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await anna.clock.runFor(10000)

  await expect(waitingList(anna)).toContainText(['Anna (you)', 'Bo'])
  await expect(anna.getByText(LOST)).toHaveCount(0)
})

test('an open page notices by itself that its connection died, and the announcer\'s old dice go', async ({ browser, baseURL }) => {
  const { anna, bo, link } = await startGame(browser, baseURL, [PAIR_OF_TENS])
  const again = await (await closeAndOpen(anna, 'about:blank')).open()
  await again.clock.install()
  const connection = await controlConnection(again)
  await again.goto(link)
  await button(again, 'Roll the dice').click()
  await button(again, 'Announce').click()
  await expect(hiddenDice(again)).toHaveCount(5)
  // A working connection passes every check.
  for (let check = 0; check < 3; check++) {
    await again.clock.runFor(15000)
    await again.waitForTimeout(100)
  }
  await expect(hiddenDice(again)).toHaveCount(5)
  await expect(again.getByText(LOST)).toHaveCount(0)

  connection.silence()
  await button(bo, 'Accept').click()
  await expect(yourDice(bo)).toHaveCount(5)
  await expect(hiddenDice(again)).toHaveCount(5)
  await again.clock.runFor(25000)

  await expect(hiddenDice(again)).toHaveCount(0)
  await expect(turnHeading(again)).toHaveText("Bo's turn")
})

test('a Host who is away in the page returns as a player, with focus on the screen', async ({ browser }) => {
  const anna = await openPhone(browser)
  const connection = await controlConnection(anna)
  const link = await createSession(anna, 'Anna')
  const bo = await openPhone(browser)
  await join(bo, link, 'Bo')
  await button(anna, 'Start game').focus()

  await connection.cut()
  await expect(waitingList(bo)).toHaveText(['Anna Disconnected Remove Anna', 'Bo (you) Host'])
  connection.restore()

  await expect(waitingList(anna)).toHaveText(['Anna (you)', 'Bo Host'])
  await expect(anna.getByRole('heading', { name: 'Waiting for players' })).toBeFocused()
  await expect(readOut(anna)).toHaveText('Bo is now the host.')
})

test('a Host who is away after the Game cannot play again, and focus goes to the result', async ({ browser, baseURL }) => {
  const { anna, bo, link } = await startGame(browser, baseURL, [FIVE_ACES], { counters: 1 })
  const annaAgain = await (await closeAndOpen(anna, link)).open()
  // Bo became the Host. These reloads pass the role to Anna and back to Bo.
  await expect(readOut(bo)).toHaveText('Anna is back.')
  const connection = await controlConnection(bo)
  await bo.reload()
  await expect(readOut(annaAgain)).toHaveText('Bo is back.')
  await button(annaAgain, 'Roll the dice').click()
  await annaAgain.getByLabel('Hand', { exact: true }).selectOption('Five of a kind')
  await button(annaAgain, 'Announce').click()
  await annaAgain.reload()
  await button(bo, 'Challenge').click()
  await expect(turnHeading(bo)).toHaveText('Anna wins the game')
  await button(bo, 'Play again').focus()

  await connection.cut()
  await expect(button(annaAgain, 'Play again')).toBeVisible()
  await expect(readOut(annaAgain)).toHaveText('Bo is disconnected. You are now the host.')
  connection.restore()

  await expect(button(bo, 'Play again')).toHaveCount(0)
  await expect(turnHeading(bo)).toBeFocused()
  await expect(bo.getByText('The host can start another game.', { exact: true })).toBeVisible()
})

test('a second tab takes the seat over, and the first one says so and stays out of the way', async ({ browser }) => {
  const first = await openPhone(browser)
  const link = await createSession(first, 'Anna')
  const bo = await openPhone(browser)
  await join(bo, link, 'Bo')

  const second = await first.context().newPage()
  await second.goto(link)

  await expect(waitingList(second)).toHaveText(['Anna (you)', 'Bo Host'])
  await expect(first.getByRole('alert').first()).toHaveText(MOVED)
  await expect(first.getByRole('heading', { level: 1 })).toBeFocused()
  await expect(first.getByRole('button')).toHaveCount(0)
  await expectEveryScreenGood(first)

  await first.reload()
  await expect(waitingList(first)).toHaveText(['Anna (you)', 'Bo Host'])
  await expect(second.getByRole('alert').first()).toHaveText(MOVED)
})

test('hidden dice leave the screen of a tab that no longer has the seat', async ({ browser, baseURL }) => {
  const { anna, bo, link } = await startGame(browser, baseURL, [FIVE_ACES])
  await button(anna, 'Roll the dice').click()
  await button(anna, 'Announce').click()
  await expect(turnHeading(anna)).toHaveText("Bo's turn")
  await expectDice(hiddenDice(anna), Array(5).fill('Ace'))

  const second = await anna.context().newPage()
  await second.goto(link)
  await expectDice(hiddenDice(second), Array(5).fill('Ace'))
  await button(bo, 'Accept').click()

  await expect(hiddenDice(second)).toHaveCount(0)
  await expect(anna.getByRole('alert')).toHaveText(MOVED)
  await expect(anna.getByRole('img')).toHaveCount(0)
})

test('an announcer without a connection does not go on seeing dice that the next player may have taken', async ({ browser, baseURL }) => {
  const { anna, bo, link } = await startGame(browser, baseURL, [PAIR_OF_TENS, [1]])
  await button(anna, 'Roll the dice').click()
  await button(anna, 'Announce').click()
  await button(bo, 'Accept').click()
  await yourDice(bo).nth(0).check()
  await button(bo, 'Hidden roll').click()
  const boAgain = await (await closeAndOpen(bo, link)).open()
  const connection = await controlConnection(boAgain)
  await boAgain.reload()
  const roll = boAgain.getByText('You made a hidden roll of 1 die: Nine.', { exact: true })
  await expect(roll).toBeVisible()
  await expect(boAgain.getByText(LOST)).toHaveCount(0)
  await button(boAgain, 'Announce').click()
  await expect(hiddenDice(boAgain)).toHaveCount(5)

  await connection.cut()

  await expect(boAgain.getByText(LOST)).toBeVisible()
  await expect(hiddenDice(boAgain)).toHaveCount(0)
  await expect(boAgain.getByText('You made a hidden roll of 1 die.', { exact: true })).toBeVisible()
  await expectEveryScreenGood(boAgain)
  connection.restore()
  // Anna has not answered yet, so Bo may see them again.
  await expect(hiddenDice(boAgain)).toHaveCount(5)
  await expect(roll).toBeVisible()
})

test('a tab without a connection does not go on showing dice once the player has gone on in another', async ({ browser, baseURL }) => {
  const { anna, bo, link } = await startGame(browser, baseURL, [PAIR_OF_TENS, [1]])
  await button(anna, 'Roll the dice').click()
  await button(anna, 'Announce').click()
  await button(bo, 'Accept').click()
  await yourDice(bo).nth(0).check()
  await button(bo, 'Hidden roll').click()
  const first = await (await closeAndOpen(bo, link)).open()
  const connection = await controlConnection(first)
  await first.reload()
  await expect(yourDice(first)).toHaveCount(5)
  await yourDice(first).nth(1).focus()

  await connection.cut()

  await expect(first.getByText(LOST)).toBeVisible()
  await expect(yourDice(first)).toHaveCount(0)
  await expect(hiddenDice(first)).toHaveCount(0)
  await expect(first.getByText('You made a hidden roll of 1 die.', { exact: true })).toBeVisible()
  await expect(turnHeading(first)).toBeFocused()
  await expect(readOut(first)).toBeEmpty()
  await expectEveryScreenGood(first)
  const second = await first.context().newPage()
  await second.goto(link)
  await expect(yourDice(second)).toHaveCount(5)
  await button(second, 'Announce').click()
  await button(anna, 'Accept').click()
  await expect(yourDice(anna)).toHaveCount(5)
  await expect(yourDice(first)).toHaveCount(0)
  await expect(hiddenDice(first)).toHaveCount(0)
})

test('a starter who loses the connection before announcing gets the dice back with it', async ({ browser, baseURL }) => {
  const { anna, link } = await startGame(browser, baseURL, [PAIR_OF_TENS])
  const again = await (await closeAndOpen(anna, link)).open()
  const connection = await controlConnection(again)
  await again.reload()
  await button(again, 'Roll the dice').click()
  await expect(hiddenDice(again)).toHaveCount(5)

  await connection.cut()
  await expect(again.getByText(LOST)).toBeVisible()
  await expect(hiddenDice(again)).toHaveCount(0)
  await expectEveryScreenGood(again)
  connection.restore()

  await expect(hiddenDice(again)).toHaveCount(5)
  await expect(readOut(again)).toHaveText(/^You rolled .*Announce a hand\.$/)
})

test('a player whose Announcement got no answer does not go on seeing the dice', async ({ browser, baseURL }) => {
  const { anna, bo, link } = await startGame(browser, baseURL, [PAIR_OF_TENS])
  await button(anna, 'Roll the dice').click()
  await button(anna, 'Announce').click()
  await button(bo, 'Accept').click()
  const again = await (await closeAndOpen(bo, link)).open()
  const connection = await controlConnection(again)
  await again.reload()
  await expect(yourDice(again)).toHaveCount(5)

  connection.silence()
  await button(again, 'Announce').click()
  await connection.cut()

  await expect(again.getByText(LOST)).toBeVisible()
  await expect(yourDice(again)).toHaveCount(0)
  await expect(hiddenDice(again)).toHaveCount(0)
  await expect(readOut(again)).toBeEmpty()
  await expectEveryScreenGood(again)
  connection.restore()
  // It never arrived, so it is still their Turn.
  await expect(yourDice(again)).toHaveCount(5)
  await expect(turnHeading(again)).toHaveText('Your turn')
})

test('the front page says when the player can try again', async ({ browser }) => {
  const anna = await openPhone(browser, 'about:blank')
  const connection = await controlConnection(anna)
  await anna.goto('/')
  const form = anna.getByRole('region', { name: 'Start a new session' })
  await form.getByLabel('Your name').fill('Anna')
  await connection.cut()
  await expect(anna.getByText(LOST)).toBeVisible()
  await button(anna, 'Create session').click()
  const problem = form.getByText('You are not connected to the game. Try again in a moment.', { exact: true })
  await expect(problem).toBeVisible()

  connection.restore()

  await expect(anna.getByRole('status').first()).toHaveText('You are connected again.')
  await expect(anna.getByText(LOST)).toHaveCount(0)
  await expect(problem).toHaveCount(0)
  await expectEveryScreenGood(anna)
  await button(anna, 'Create session').click()
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host'])
})

// Loses the connection of a page when it joins: before the server gets that, or before
// the page gets the answer.
async function loseJoin (page, { arrives }) {
  let lose = true
  await page.routeWebSocket('**/ws', route => {
    const server = route.connectToServer()
    let lost = false
    const cut = () => Promise.all([route.close(), server.close()])
    route.onMessage(message => {
      if (!lose || JSON.parse(message).type !== 'join') return server.send(message)
      lose = false
      lost = true
      if (arrives) server.send(message)
      else cut()
    })
    server.onMessage(message => lost ? cut() : route.send(message))
  })
}

for (const way of ['link', 'code']) {
  for (const arrives of [true, false]) {
    test(`a Join by ${way} that gets no answer ${arrives ? 'still gives the player their seat' : 'and never arrived is sent again'}`, async ({ browser }) => {
      const anna = await openPhone(browser)
      const link = await createSession(anna, 'Anna')
      const bo = await openPhone(browser, 'about:blank')
      await loseJoin(bo, { arrives })
      await bo.goto(way === 'link' ? link : '/')
      const form = way === 'link' ? bo.getByRole('main') : bo.getByRole('region', { name: 'Join a session' })
      if (way === 'code') await form.getByLabel('Session code').fill(new URL(link).searchParams.get('code').toLowerCase())
      await form.getByLabel('Your name').fill('Bo')
      await button(form, 'Join session').click()
      await expect(bo.getByText(LOST)).toBeVisible()

      await expect(waitingList(bo)).toHaveText(['Anna Host', 'Bo (you)'])
      await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo'])
    })
  }
}

// Joins on a page whose Join is held up. The page gives that connection up and connects
// again, while the Join can still reach the server on it: `deliver` lets it. Until then, the
// page stays without a connection for as long as the test wants: `restore` ends that.
async function delayJoin (page, link, name) {
  let deliver
  let down = false
  await page.clock.install()
  await page.routeWebSocket('**/ws', route => {
    if (down) return route.close()
    const server = route.connectToServer()
    let held = false
    route.onMessage(message => {
      if (deliver || JSON.parse(message).type !== 'join') return server.send(message)
      held = true
      down = true
      deliver = () => server.send(message)
    })
    server.onMessage(message => { if (!held) route.send(message) })
    // The server does not hear that the page gave the connection up.
    route.onClose(() => { if (!held) server.close() })
  })
  await page.goto(link)
  await page.getByLabel('Your name').fill(name)
  await button(page, 'Join session').click()
  await expect.poll(() => typeof deliver).toBe('function')
  await page.clock.runFor(8000)
  await expect(page.getByText(LOST)).toBeVisible()
  return {
    deliver,
    async restore () {
      down = false
      await page.clock.runFor(16000)
      await expect(page.getByText(LOST)).toHaveCount(0)
    }
  }
}

test('a Join that arrives after the page connected again does not leave a seat the player does not know about', async ({ browser }) => {
  const anna = await openPhone(browser)
  const link = await createSession(anna, 'Anna')
  const bo = await openPhone(browser, 'about:blank')
  const { deliver, restore } = await delayJoin(bo, link, 'Bo')
  await restore()

  deliver()

  await expect(waitingList(anna)).toContainText(['Anna (you)', 'Bo'])
  await expect(waitingList(bo)).toHaveText(['Anna Host', 'Bo (you)'])
  await button(anna, 'Start game').click()
  await expect(bo.getByRole('heading', { name: 'Game in progress' })).toBeVisible()
  await expect(counters(anna).getByText('Disconnected', { exact: true })).toHaveCount(0)
})

test('a Join that is sent again and refused says why next to the form', async ({ browser }) => {
  const anna = await openPhone(browser)
  const link = await createSession(anna, 'Anna')
  const bo = await openPhone(browser, 'about:blank')
  const { restore } = await delayJoin(bo, link, 'Bo')
  await join(await openPhone(browser), link, 'bo')

  await restore()

  const name = bo.getByLabel('Your name')
  await expect(name).toHaveAccessibleDescription('Someone in this session is already called bo. Choose another name.')
  await expect(name).toBeFocused()
  await name.fill('Cleo')
  await button(bo, 'Join session').click()
  await expect(waitingList(bo)).toHaveText(['Anna Host', 'bo', 'Cleo (you)'])
})

test('a Join that is sent again leaves the seat to the tab that the player joined in since', async ({ browser }) => {
  const anna = await openPhone(browser)
  const link = await createSession(anna, 'Anna')
  const bo = await openPhone(browser, 'about:blank')
  const { restore } = await delayJoin(bo, link, 'Bo')
  const second = await bo.context().newPage()
  await join(second, link, 'Cleo')

  await restore()

  await expect(bo.getByRole('alert').first()).toHaveText(MOVED)
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Cleo'])
  await second.reload()
  await expect(waitingList(second)).toHaveText(['Anna Host', 'Cleo (you)'])
})

// Joins by code on the front page, which is open already.
async function joinByCode (page, link, name) {
  const form = page.getByRole('region', { name: 'Join a session' })
  await form.getByLabel('Session code').fill(new URL(link).searchParams.get('code').toLowerCase())
  await form.getByLabel('Your name').fill(name)
  await button(form, 'Join session').click()
}

// Joins by code on a page that loses the answer, and whose connection stays lost until
// the test restores it.
async function joinByCodeAndLoseAnswer (page, link, name) {
  let answered = false
  let down = false
  await page.routeWebSocket('**/ws', route => {
    if (down) return route.close()
    const server = route.connectToServer()
    server.onMessage(message => {
      if (answered || JSON.parse(message).type !== 'session') return route.send(message)
      answered = true
      down = true
      return Promise.all([route.close(), server.close()])
    })
  })
  await page.goto('/')
  await joinByCode(page, link, name)
  await expect(page.getByText(LOST)).toBeVisible()
  return { restore () { down = false } }
}

test('a Join by code that got no answer still leads to the Game after a reload, if the Host has started', async ({ browser }) => {
  const anna = await openPhone(browser)
  const link = await createSession(anna, 'Anna')
  const bo = await openPhone(browser, 'about:blank')
  const connection = await joinByCodeAndLoseAnswer(bo, link, 'Bo')
  await button(anna, 'Start game').click()
  await expect(anna.getByRole('heading', { name: 'Game in progress' })).toBeVisible()

  connection.restore()
  await expect(bo.getByRole('heading', { name: 'Game in progress' })).toBeFocused({ timeout: 20000 })
  await expect(bo).toHaveURL(link)
  await bo.reload()

  await expect(bo.getByRole('heading', { name: 'Game in progress' })).toBeFocused()
  await expect(counters(bo).nth(1)).toContainText('Bo (you)')
})

test('a player who joins again by code and gets no answer has their seat once the page has connected again', async ({ browser }) => {
  const anna = await openPhone(browser)
  const link = await createSession(anna, 'Anna')
  const bo = await openPhone(browser)
  await joinByCode(bo, link, 'Bo')
  await expect(waitingList(bo)).toHaveText(['Anna Host', 'Bo (you)'])
  const again = await (await closeAndOpen(bo, 'about:blank')).open()

  const connection = await joinByCodeAndLoseAnswer(again, link, 'Bo')
  connection.restore()

  await expect(waitingList(again)).toHaveText(['Anna Host', 'Bo (you)'], { timeout: 20000 })
})

test('reloading gets the seat after a Join by code that got no answer, also before the page has connected again', async ({ browser }) => {
  const anna = await openPhone(browser)
  const link = await createSession(anna, 'Anna')
  const bo = await openPhone(browser, 'about:blank')
  const connection = await joinByCodeAndLoseAnswer(bo, link, 'Bo')

  connection.restore()
  await bo.reload()

  await expect(waitingList(bo)).toHaveText(['Anna Host', 'Bo (you)'])
})

test('reloading while a Join by code waits for its answer gets the seat', async ({ browser }) => {
  const anna = await openPhone(browser)
  const link = await createSession(anna, 'Anna')
  const bo = await openPhone(browser, 'about:blank')
  let slow = false
  await bo.routeWebSocket('**/ws', route => {
    const server = route.connectToServer()
    server.onMessage(message => { if (!slow) route.send(message) })
  })
  await bo.goto('/')
  const form = bo.getByRole('region', { name: 'Join a session' })
  await form.getByLabel('Session code').fill(new URL(link).searchParams.get('code').toLowerCase())
  await form.getByLabel('Your name').fill('Bo')
  slow = true
  await button(form, 'Join session').click()
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo'])
  await expect(form).toBeVisible()
  await expect(bo.getByText(LOST)).toHaveCount(0)

  slow = false
  await bo.reload()

  await expect(waitingList(bo)).toHaveText(['Anna Host', 'Bo (you)'])
})

test('a second tab that joins the same code under another name gets the seat the browser has', async ({ browser }) => {
  const anna = await openPhone(browser)
  const link = await createSession(anna, 'Anna')
  const bo = await openPhone(browser)
  await joinByCode(bo, link, 'Bo')
  await expect(waitingList(bo)).toHaveText(['Anna Host', 'Bo (you)'])
  const second = await bo.context().newPage()
  await second.goto('/')

  await joinByCode(second, link, 'Cleo')

  await expect(waitingList(second)).toHaveText(['Anna Host', 'Bo (you)'])
  await expect(second).toHaveURL(link)
  await expect(bo.getByRole('alert').first()).toHaveText(MOVED)
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo'])

  await bo.reload()
  await expect(waitingList(bo)).toHaveText(['Anna Host', 'Bo (you)'])
  await expect(second.getByRole('alert').first()).toHaveText(MOVED)
})

test('a player who closes the page and joins again by code with their own name has their seat, also in the Game', async ({ browser }) => {
  const anna = await openPhone(browser)
  const link = await createSession(anna, 'Anna')
  const bo = await openPhone(browser)
  await joinByCode(bo, link, 'Bo')
  await expect(waitingList(bo)).toHaveText(['Anna Host', 'Bo (you)'])

  const again = await (await closeAndOpen(bo, '/')).open()
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo Disconnected Remove Bo'])
  await joinByCode(again, link, 'Bo')

  await expect(waitingList(again)).toHaveText(['Anna Host', 'Bo (you)'])
  await button(anna, 'Start game').click()
  await expect(again.getByRole('heading', { name: 'Game in progress' })).toBeVisible()

  const third = await (await closeAndOpen(again, '/')).open()
  await joinByCode(third, link, 'Bo')

  await expect(third.getByRole('heading', { name: 'Game in progress' })).toBeFocused()
  await expect(counters(third).nth(1)).toContainText('Bo (you)')
  await third.reload()
  await expect(counters(third).nth(1)).toContainText('Bo (you)')
})

test('a refused Join by code leaves the front page as it is after a reload', async ({ browser }) => {
  const anna = await openPhone(browser)
  const link = await createSession(anna, 'Anna')
  const bo = await openPhone(browser)
  const front = bo.url()
  const form = bo.getByRole('region', { name: 'Join a session' })
  const attempts = [
    { code: 'IIIII', problem: 'There is no session with the code IIIII.' },
    { code: new URL(link).searchParams.get('code'), problem: 'already called Anna' }
  ]
  for (const { code, problem } of attempts) {
    await form.getByLabel('Session code').fill(code)
    await form.getByLabel('Your name').fill('Anna')
    await button(form, 'Join session').click()
    await expect(bo.getByRole('alert')).toContainText(problem)
    await expect(bo).toHaveURL(front)
  }

  await bo.reload()

  await expect(form.getByLabel('Session code')).toHaveValue('')
  await expect(bo.getByRole('alert')).toBeEmpty()
})

test('a player who reopens the link after a Join that got no answer has their seat', async ({ browser }) => {
  const anna = await openPhone(browser)
  const link = await createSession(anna, 'Anna')
  const bo = await openPhone(browser, 'about:blank')
  await loseJoin(bo, { arrives: true })
  await bo.goto(link)
  await bo.getByLabel('Your name').fill('Bo')
  await button(bo, 'Join session').click()
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', /^Bo/])

  const again = await (await closeAndOpen(bo, link)).open()

  await expect(waitingList(again)).toHaveText(['Anna Host', 'Bo (you)'])
})

// Joins on a page whose Join reaches the server only when the test calls the function that
// this resolves with. Its answer never comes.
async function holdJoin (page, link, name) {
  let deliver
  await page.routeWebSocket('**/ws', route => {
    const server = route.connectToServer()
    route.onMessage(message => {
      if (JSON.parse(message).type === 'join') deliver = () => server.send(message)
      else server.send(message)
    })
    server.onMessage(message => { if (!deliver) route.send(message) })
  })
  await page.goto(link)
  await page.getByLabel('Your name').fill(name)
  await button(page, 'Join session').click()
  await expect.poll(() => typeof deliver).toBe('function')
  return deliver
}

test('a tab opened while a Join is on its way does not cost the player that seat', async ({ browser }) => {
  const anna = await openPhone(browser)
  const link = await createSession(anna, 'Anna')
  const bo = await openPhone(browser, 'about:blank')
  const deliver = await holdJoin(bo, link, 'Bo')

  const second = await bo.context().newPage()
  await second.goto(link)
  await expect(button(second, 'Join session')).toBeVisible()
  deliver()
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo'])
  await bo.close()
  await second.reload()

  await expect(waitingList(second)).toHaveText(['Anna Host', 'Bo (you)'])
})

test('a Join that got no answer leaves the seat to the tab that the player opened since', async ({ browser }) => {
  const anna = await openPhone(browser)
  const link = await createSession(anna, 'Anna')
  const bo = await openPhone(browser, 'about:blank')
  let down = false
  await bo.routeWebSocket('**/ws', route => {
    if (down) return route.close()
    const server = route.connectToServer()
    server.onMessage(message => {
      if (JSON.parse(message).type !== 'session') return route.send(message)
      down = true
      return Promise.all([route.close(), server.close()])
    })
  })
  await bo.goto(link)
  await bo.getByLabel('Your name').fill('Bo')
  await button(bo, 'Join session').click()
  await expect(bo.getByText(LOST)).toBeVisible()
  const second = await bo.context().newPage()
  await second.goto(link)
  await expect(waitingList(second)).toHaveText(['Anna Host', 'Bo (you)'])

  down = false

  await expect(bo.getByRole('alert').first()).toHaveText(MOVED, { timeout: 20000 })
  await expect(second.locator('.banner')).toHaveCount(0)
})

test('a refused Join does not cost the player the seat of a Join that is on its way', async ({ browser }) => {
  const anna = await openPhone(browser)
  const link = await createSession(anna, 'Anna')
  const bo = await openPhone(browser, 'about:blank')
  const deliver = await holdJoin(bo, link, 'Bo')
  const second = await bo.context().newPage()
  await second.goto(link)
  await second.getByLabel('Your name').fill('Anna')
  await button(second, 'Join session').click()
  await expect(second.getByRole('alert')).toContainText('already called Anna')

  deliver()
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo'])
  await bo.close()
  await second.reload()

  await expect(waitingList(second)).toHaveText(['Anna Host', 'Bo (you)'])
})

test('joining in a tab that was open before moves the seat there', async ({ browser }) => {
  const anna = await openPhone(browser)
  const link = await createSession(anna, 'Anna')
  const invite = await openPhone(browser, link)
  const front = await invite.context().newPage()
  await front.goto('/')
  const joined = await invite.context().newPage()
  await join(joined, link, 'Bo')

  await joinByCode(front, link, 'Cleo')
  await expect(waitingList(front)).toHaveText(['Anna Host', 'Bo (you)'])
  await expect(joined.getByRole('alert').first()).toHaveText(MOVED)

  await invite.getByLabel('Your name').fill('Dilan')
  await button(invite, 'Join session').click()
  await expect(waitingList(invite)).toHaveText(['Anna Host', 'Bo (you)'])
  await expect(front.getByRole('alert').first()).toHaveText(MOVED)
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo'])
})

test('a player whose Session ends while they are away is told, and can start another', async ({ browser, baseURL }) => {
  const { bo, link } = await startGame(browser, baseURL, [])
  const code = new URL(link).searchParams.get('code')
  // The server answers for this Session as it does once it has ended.
  await bo.routeWebSocket('**/ws', route => {
    const server = route.connectToServer()
    route.onMessage(message => server.send(message.replaceAll(code, 'IIIII')))
    server.onMessage(message => route.send(message.replaceAll('IIIII', code)))
  })

  await bo.reload()

  const codeField = bo.getByRole('region', { name: 'Join a session' }).getByLabel('Session code')
  const message = `Session ${code} has ended or does not exist. Start a new session, or check the code.`
  await expect(codeField).toHaveAccessibleDescription(message)
  await expect(bo.getByText(message, { exact: true }).last()).toBeVisible()
  await expect(bo.getByRole('alert')).toHaveText(message)
  await expectEveryScreenGood(bo)

  await bo.getByRole('region', { name: 'Start a new session' }).getByLabel('Your name').fill('Bo')
  await bo.keyboard.press('Enter')
  await expect(waitingList(bo)).toHaveText(['Bo (you) Host'])
})

const KEEPS_NOTHING = [
  // As Chrome and Firefox do when a player blocks site data.
  ['refuses all site storage', () => {
    Object.defineProperty(window, 'localStorage', { get () { throw new DOMException('Blocked', 'SecurityError') } })
  }],
  // As a browser does whose storage is full, or a private window that keeps nothing.
  ['refuses to save anything', () => {
    Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError') }
  }]
]
const CANNOT_KEEP_PLACE = 'This browser does not let the game keep your place.'
const BEFORE_JOINING = `${CANNOT_KEEP_PLACE} If you join here and the page is closed or reloaded, as a phone can do ` +
  'when it is locked, you cannot get back into the game. To keep your place, allow this site to store data in the ' +
  'browser settings and reload this page, or use another browser.'
const ON_THE_WAITING_LIST = `${CANNOT_KEEP_PLACE} Keep this page open until the game ends: if it is closed or ` +
  'reloaded, as a phone can do when it is locked, you cannot get back in.'

for (const [browserDoes, keepNothing] of KEEPS_NOTHING) {
  test(`a player whose browser ${browserDoes} is told before joining and on the waiting list, and can still join`, async ({ browser }) => {
    const anna = await openPhone(browser)
    const link = await createSession(anna, 'Anna')
    await expect(anna.getByText(CANNOT_KEEP_PLACE)).toHaveCount(0)
    const bo = await openPhone(browser, 'about:blank')
    await bo.addInitScript(keepNothing)

    await bo.goto('/')
    await expect(bo.getByText(BEFORE_JOINING, { exact: true })).toBeVisible()
    await expect(button(bo, 'Create session')).toHaveAccessibleDescription(BEFORE_JOINING)
    await expect(button(bo, 'Join session')).toHaveAccessibleDescription(BEFORE_JOINING)
    await expectEveryScreenGood(bo)

    await bo.goto(link)
    await expect(bo.getByText(BEFORE_JOINING, { exact: true })).toBeVisible()
    await expect(button(bo, 'Join session')).toHaveAccessibleDescription(BEFORE_JOINING)
    await expectEveryScreenGood(bo)
    await bo.getByLabel('Your name').fill('Bo')
    await button(bo, 'Join session').click()

    await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo'])
    await expect(waitingList(bo)).toHaveText(['Anna Host', 'Bo (you)'])
    await expect(bo.getByText(ON_THE_WAITING_LIST, { exact: true })).toBeVisible()
    await expectEveryScreenGood(bo)
    await expect(anna.getByText(CANNOT_KEEP_PLACE)).toHaveCount(0)
  })
}

test('a player whose browser saves a little but not the key of their seat is told on the waiting list', async ({ browser }) => {
  // As a browser whose storage is almost full.
  const keepNoSeat = () => {
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (name, value) {
      if (name.startsWith('liars-dice-seat-')) throw new DOMException('Full', 'QuotaExceededError')
      return setItem.call(this, name, value)
    }
  }
  const anna = await openPhone(browser, 'about:blank')
  await anna.addInitScript(keepNoSeat)
  await anna.goto('/')
  await expect(anna.getByText(CANNOT_KEEP_PLACE)).toHaveCount(0)

  const link = await createSession(anna, 'Anna')

  await expect(anna.getByText(ON_THE_WAITING_LIST, { exact: true })).toBeVisible()
  const bo = await openPhone(browser, 'about:blank')
  await bo.addInitScript(keepNoSeat)
  await bo.goto(link)
  await expect(bo.getByRole('heading', { name: /^Join session/ })).toBeVisible()
  await expect(bo.getByText(CANNOT_KEEP_PLACE)).toHaveCount(0)
  await bo.getByLabel('Your name').fill('Bo')
  await button(bo, 'Join session').click()
  await expect(waitingList(bo)).toHaveText(['Anna Host', 'Bo (you)'])
  await expect(bo.getByText(ON_THE_WAITING_LIST, { exact: true })).toBeVisible()
  await expectEveryScreenGood(bo)
})

test('a Host whose browser keeps nothing is told on the waiting list too, on a screen 320 CSS pixels wide', async ({ browser }) => {
  const anna = await openPhone(browser, 'about:blank', { viewport: { width: 320, height: 640 } })
  await anna.addInitScript(KEEPS_NOTHING[0][1])

  await createSession(anna, 'W'.repeat(20))

  await expect(anna.getByText(ON_THE_WAITING_LIST, { exact: true })).toBeVisible()
  await expectEveryScreenGood(anna)
})

test('the marks for disconnected players fit long names on a screen 320 CSS pixels wide', async ({ browser, baseURL }) => {
  const names = ['W'.repeat(20), 'M'.repeat(20), 'm'.repeat(19) + 'w']
  const { phones } = await startGame(browser, baseURL, [], { names, viewport: { width: 320, height: 640 } })
  const [anna, bo, cleo] = phones

  await anna.close()
  await cleo.close()

  await expect(counters(bo).getByText('Disconnected', { exact: true })).toHaveCount(2)
  await expect(bo.getByText(`${names[0]} is disconnected. The game waits until they are back or the host removes them.`, { exact: true })).toBeVisible()
  await expectEveryScreenGood(bo)
})

test('opening a link and the Join form that follows are read out', async ({ browser }) => {
  const anna = await openPhone(browser)
  const link = await createSession(anna, 'Anna')
  const code = new URL(link).searchParams.get('code')
  const bo = await openPhone(browser, 'about:blank')
  const held = []
  let holding = true
  await bo.routeWebSocket('**/ws', route => {
    const server = route.connectToServer()
    route.onMessage(message => holding ? held.push(() => server.send(message)) : server.send(message))
  })

  await bo.goto(link)
  await expect(readOut(bo)).toHaveText(`Opening session ${code}…`)
  await expect(bo.getByText(`Opening session ${code}…`, { exact: true })).toBeVisible()
  await expectEveryScreenGood(bo)
  // A screen reader follows the region that was there, so the same one has to change.
  const region = await readOut(bo).elementHandle()
  holding = false
  held.forEach(send => send())

  await expect(bo.getByRole('heading', { name: `Join session ${code}` })).toBeVisible()
  await expect(readOut(bo)).toHaveText(`Join session ${code}. Type your name.`)
  expect(await region.evaluate(element => element.isConnected)).toBe(true)
  await expectEveryScreenGood(bo)
})

test('the region that reads out the opening of a link is on the screen before its text', async ({ browser }) => {
  const anna = await openPhone(browser)
  const link = await createSession(anna, 'Anna')
  const code = new URL(link).searchParams.get('code')
  // On this phone time stands still, except when the test lets it pass.
  const openAt = async answered => {
    const phone = await openPhone(browser, 'about:blank')
    await phone.clock.install({ time: 0 })
    await phone.clock.pauseAt(1000)
    if (!answered) await phone.routeWebSocket('**/ws', () => {})
    await phone.goto(link)
    return phone
  }

  const waiting = await openAt(false)
  await expect(readOut(waiting)).toBeAttached()
  await expect(readOut(waiting)).toBeEmpty()
  // A screen reader follows the region that was there, so the same one has to change.
  const region = await readOut(waiting).elementHandle()
  await waiting.clock.runFor(500)
  await expect(readOut(waiting)).toHaveText(`Opening session ${code}…`)
  expect(await region.evaluate(element => element.isConnected)).toBe(true)

  // The answer comes before the text, so only the form is read out.
  const answered = await openAt(true)
  await expect(answered.getByRole('heading', { name: `Join session ${code}` })).toBeVisible()
  await expect(readOut(answered)).toBeEmpty()
  await answered.clock.runFor(500)
  await expect(readOut(answered)).toHaveText(`Join session ${code}. Type your name.`)
})

test('a link opened in a background tab reads out its opening only after the player switches to the tab', async ({ browser }) => {
  const anna = await openPhone(browser)
  const link = await createSession(anna, 'Anna')
  const code = new URL(link).searchParams.get('code')
  // The tab is opened in the background, and the player switches to it when the test says so.
  const openInBackground = async answered => {
    const phone = await openPhone(browser, 'about:blank')
    await phone.addInitScript(() => {
      let hidden = true
      Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => hidden })
      Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => hidden ? 'hidden' : 'visible' })
      window.switchToTab = () => {
        hidden = false
        document.dispatchEvent(new Event('visibilitychange'))
      }
    })
    await phone.clock.install({ time: 0 })
    await phone.clock.pauseAt(1000)
    if (!answered) await phone.routeWebSocket('**/ws', () => {})
    await phone.goto(link)
    return phone
  }

  // The server is slow, and the page waits in the background for longer than it would show.
  const waiting = await openInBackground(false)
  await expect(readOut(waiting)).toBeAttached()
  const region = await readOut(waiting).elementHandle()
  await waiting.clock.runFor(5000)
  await expect(readOut(waiting)).toBeEmpty()
  await waiting.evaluate(() => window.switchToTab())
  await expect(readOut(waiting)).toBeEmpty()
  await waiting.clock.runFor(500)
  await expect(readOut(waiting)).toHaveText(`Opening session ${code}…`)
  expect(await region.evaluate(element => element.isConnected)).toBe(true)

  // The answer comes while the tab is in the background, so only the form is read out.
  const answered = await openInBackground(true)
  await expect(answered.getByRole('heading', { name: `Join session ${code}` })).toBeAttached()
  await answered.clock.runFor(5000)
  await expect(readOut(answered)).toBeEmpty()
  await answered.evaluate(() => window.switchToTab())
  await expect(readOut(answered)).toBeEmpty()
  await answered.clock.runFor(500)
  await expect(readOut(answered)).toHaveText(`Join session ${code}. Type your name.`)
})

test('a page waits longer each time the server does not answer, and at once when the player returns to it', async ({ browser }) => {
  const anna = await openPhone(browser, 'about:blank')
  await anna.clock.install()
  let attempts = 0
  let down = false
  await anna.routeWebSocket('**/ws', route => {
    attempts++
    if (down) return route.close()
    const server = route.connectToServer()
    anna.cut = () => Promise.all([route.close(), server.close()])
  })
  await createSession(anna, 'Anna')
  // From here time passes only when the test says so.
  await anna.clock.pauseAt(new Date(Date.now() + 60000))
  down = true
  await anna.cut()
  await expect(anna.getByRole('alert').first()).toHaveText(LOST)

  for (const [seconds, expected] of [[1, 2], [2, 3], [4, 4], [8, 5], [16, 6], [16, 7]]) {
    await anna.clock.runFor(seconds * 1000 - 100)
    expect(attempts).toBe(expected - 1)
    await anna.clock.runFor(100)
    await expect.poll(() => attempts).toBe(expected)
    // The page has heard that this attempt failed too.
    await anna.waitForTimeout(100)
  }

  down = false
  await anna.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(anna.getByText(LOST)).toHaveCount(0)
  expect(attempts).toBe(8)
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host'])
})

test('a page that gets no answer while opening its link, or coming back, connects again', async ({ browser }) => {
  const anna = await openPhone(browser)
  const link = await createSession(anna, 'Anna')
  const bo = await openPhone(browser, 'about:blank')
  await bo.clock.install()
  let silent = true
  let open = []
  await bo.routeWebSocket('**/ws', route => {
    open.push(route)
    if (silent) return route.onMessage(() => {})
    const server = route.connectToServer()
    open.push(server)
  })

  await bo.goto(link)
  await expect(bo.getByText(/^Opening session [A-Z]{5}…$/)).toBeVisible()
  await expectEveryScreenGood(bo)
  await bo.clock.runFor(8000)
  await expect(bo.getByRole('alert').first()).toHaveText(LOST)
  silent = false
  await bo.clock.runFor(1000)
  await bo.getByLabel('Your name').fill('Bo')
  await button(bo, 'Join session').click()
  await expect(waitingList(bo)).toHaveText(['Anna Host', 'Bo (you)'])

  // Until the server has answered, the screen may be out of date: it still counts as lost.
  silent = true
  await Promise.all(open.map(end => end.close()))
  open = []
  await expect(bo.getByText(LOST)).toBeVisible()
  await bo.clock.runFor(1000)
  await expect.poll(() => open.length).toBe(1)
  await expect(bo.getByText(LOST)).toBeVisible()
  silent = false
  await bo.clock.runFor(8000 + 2000)
  await expect(bo.getByText(LOST)).toHaveCount(0)
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo'])
})

test('a tab that was offline leaves the seat to the tab the player opened since', async ({ browser }) => {
  const first = await openPhone(browser)
  const connection = await controlConnection(first)
  const link = await createSession(first, 'Anna')
  await connection.cut()
  await expect(first.getByText(LOST)).toBeVisible()
  const second = await first.context().newPage()
  await second.goto(link)
  await expect(waitingList(second)).toHaveText(['Anna (you) Host'])

  connection.restore()

  await expect(first.getByRole('alert').first())
    .toHaveText(MOVED)
  await expect(second.locator('.banner')).toHaveCount(0)
})

test('two tabs that open at the same time are still told apart', async ({ browser }) => {
  const first = await openPhone(browser)
  const link = await createSession(first, 'Anna')
  // Each tab reads what is kept before the other has changed it.
  await first.context().addInitScript(() => {
    const { setItem } = Storage.prototype
    Storage.prototype.setItem = function (item, value) {
      if (item !== 'liars-dice-openings') setItem.call(this, item, value)
    }
  })
  const connection = await controlConnection(first)
  await first.reload()
  await expect(waitingList(first)).toHaveText(['Anna (you) Host'])
  const second = await first.context().newPage()
  await second.goto(link)
  await expect(waitingList(second)).toHaveText(['Anna (you) Host'])
  await expect(first.getByRole('alert').first()).toHaveText(MOVED)

  // The same again, with the older tab away while the newer one takes the seat.
  await first.reload()
  await expect(waitingList(first)).toHaveText(['Anna (you) Host'])
  await connection.cut()
  await expect(first.getByText(LOST)).toBeVisible()
  await second.reload()
  await expect(waitingList(second)).toHaveText(['Anna (you) Host'])
  connection.restore()

  await expect(first.getByRole('alert').first()).toHaveText(MOVED)
  await expect(second.locator('.banner')).toHaveCount(0)
})

test('a tab whose seat is gone does not cost a newer tab its own', async ({ browser, baseURL }) => {
  const { anna, bo, link } = await startGame(browser, baseURL, [PAIR_OF_TENS], { counters: 1 })
  await button(anna, 'Roll the dice').click()
  await anna.getByLabel('Hand', { exact: true }).selectOption('Five of a kind')
  await button(anna, 'Announce').click()
  const old = await (await closeAndOpen(bo, link)).open()
  const connection = await controlConnection(old)
  await old.reload()
  await button(old, 'Challenge').click()
  await expect(turnHeading(anna)).toHaveText('Bo wins the game')
  await connection.cut()
  await expect(counters(anna).nth(1)).toContainText('Disconnected')
  await button(anna, 'Play again').click()
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host'])
  const newer = await old.context().newPage()
  await join(newer, link, 'Bo')

  connection.restore()
  await expect(old.getByLabel('Your name'))
    .toHaveAccessibleDescription('You no longer have a place in this session. You can join as a new player when no game is in progress.')

  await newer.reload()
  await expect(waitingList(newer)).toHaveText(['Anna Host', 'Bo (you)'])
})

test('when the answer to an action is lost, focus goes on from the Round once the player is back', async ({ browser, baseURL }) => {
  const { anna, link } = await startGame(browser, baseURL, [PAIR_OF_TENS])
  const again = await (await closeAndOpen(anna, link)).open()
  let lose = true
  await again.routeWebSocket('**/ws', route => {
    const server = route.connectToServer()
    let lost = false
    route.onMessage(message => {
      server.send(message)
      if (lose && JSON.parse(message).type === 'announce') {
        lose = false
        lost = true
      }
    })
    server.onMessage(async message => {
      if (!lost) return route.send(message)
      await Promise.all([route.close(), server.close()])
    })
  })
  await again.reload()
  await button(again, 'Roll the dice').click()
  await button(again, 'Announce').focus()
  await again.keyboard.press('Enter')

  await expect(turnHeading(again)).toHaveText("Bo's turn")
  await expect(turnHeading(again)).toBeFocused()
})

test('an invite left open does not take the seat of a tab that joined since', async ({ browser }) => {
  const anna = await openPhone(browser)
  const link = await createSession(anna, 'Anna')
  const invite = await openPhone(browser, 'about:blank')
  const connection = await controlConnection(invite)
  await invite.goto(link)
  await expect(button(invite, 'Join session')).toBeVisible()
  const joined = await invite.context().newPage()
  await join(joined, link, 'Bo')

  await connection.cut()
  await expect(invite.getByText(LOST)).toBeVisible()
  connection.restore()

  await expect(invite.getByText(LOST)).toHaveCount(0)
  await expect(button(invite, 'Join session')).toBeVisible()
  for (const page of [invite, joined]) await expect(page.locator('.banner')).toHaveCount(0)
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo'])
})

for (const [action, type] of [['Create session', 'create'], ['Start game', 'start']]) {
  test(`"${action}" that never arrives is noticed, whatever else the server sends`, async ({ browser }) => {
    const anna = await openPhone(browser, 'about:blank')
    await anna.clock.install()
    let losing = true
    let lost = 0
    await anna.routeWebSocket('**/ws', route => {
      const server = route.connectToServer()
      route.onMessage(message => {
        if (!losing || JSON.parse(message).type !== type) return server.send(message)
        lost++
        held.splice(0).forEach(answer => route.send(answer))
      })
      // The answer to the page's first message comes only after the player has pressed
      // "Create session", so it must not pass for the answer to that.
      const held = []
      if (type === 'create' && losing) server.onMessage(message => lost ? route.send(message) : held.push(message))
    })
    await anna.goto('/')
    await anna.getByRole('region', { name: 'Start a new session' }).getByLabel('Your name').fill('Anna')
    await button(anna, 'Create session').click()
    if (type === 'start') {
      const link = await anna.getByLabel('Link to share').inputValue()
      await join(await openPhone(browser), link, 'Bo')
      await button(anna, 'Start game').click()
      // Another player's news arrives while the Host waits for the Game.
      await join(await openPhone(browser), link, 'Cleo')
      await expect(waitingList(anna)).toHaveCount(3)
      // The first press still counts, so this one sends nothing.
      await button(anna, 'Start game').click()
    }
    await expect.poll(() => lost).toBe(1)

    await anna.clock.runFor(8000)
    await expect(anna.getByText(LOST)).toBeVisible()
    expect(lost).toBe(1)
    losing = false
    await anna.clock.runFor(1000)
    await expect(anna.getByText(LOST)).toHaveCount(0)

    if (type === 'create') {
      await button(anna, 'Create session').click()
      await expect(waitingList(anna)).toHaveText(['Anna (you) Host'])
    } else {
      await expect(waitingList(anna)).toHaveText(['Anna (you)', 'Bo Host', 'Cleo'])
    }
  })
}

test('what a player missed is read out together when they are back, also that the Game waits', async ({ browser, baseURL }) => {
  const { phones: [anna, bo, cleo] } = await startGame(browser, baseURL, [FIVE_ACES], { names: ['Anna', 'Bo', 'Cleo'] })
  const connection = await controlConnection(cleo)
  await cleo.reload()
  await expect(readOut(cleo)).toHaveText("Anna's turn.")
  await connection.cut()
  await expect(cleo.getByRole('alert').filter({ hasText: LOST })).toBeVisible()

  await button(anna, 'Roll the dice').click()
  await button(anna, 'Announce').click()
  await expect(turnHeading(bo)).toHaveText('Your turn')
  await bo.close()
  await expect(readOut(anna)).toHaveText(WAITS_FOR_BO)
  connection.restore()

  await expect(readOut(cleo)).toHaveText(`Anna announced Highest single number, Nine. Bo's turn. ${WAITS_FOR_BO}`)
})

test('a player who missed an Announcement and Rerolls hears of each, and what comes after only once', async ({ browser, baseURL }) => {
  const { phones: [anna, bo, cleo] } = await startGame(browser, baseURL, [FIVE_ACES, [5], [1, 1]], { names: ['Anna', 'Bo', 'Cleo'] })
  const connection = await controlConnection(cleo)
  await cleo.reload()
  await expect(readOut(cleo)).toHaveText("Anna's turn.")
  await connection.cut()

  await button(anna, 'Roll the dice').click()
  await button(anna, 'Announce').click()
  await button(bo, 'Accept').click()
  await yourDice(bo).nth(0).check()
  await button(bo, 'Open roll').click()
  await expect(yourDice(bo).nth(0)).toBeDisabled()
  await yourDice(bo).nth(1).check()
  await yourDice(bo).nth(2).check()
  await button(bo, 'Hidden roll').click()
  await expect(readOut(bo)).toContainText('3 of 5 dice thrown this turn.')
  connection.restore()

  await expect(readOut(cleo)).toHaveText('Anna announced Highest single number, Nine. Bo made an open roll: King. ' +
    'Bo made a hidden roll of 2 dice. 3 of 5 dice thrown this turn.')

  await button(bo, 'Announce').click()
  await expect(readOut(cleo)).toHaveText(/^Bo announced [^.]*\. Your turn\. Accept or challenge\.$/)
})

// A Game that starts while Cleo has no connection, so that its screen opens only once they are back.
async function startWithoutCleo (browser, baseURL, throws, startingCounters) {
  const { phones: [anna, bo, cleo] } = await openSession(browser, baseURL, throws, { names: ['Anna', 'Bo', 'Cleo'] })
  const connection = await controlConnection(cleo)
  await cleo.reload()
  await expect(waitingList(cleo)).toHaveText(['Anna Host', 'Bo', 'Cleo (you)'])
  await connection.cut()
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo', 'Cleo Disconnected Remove Cleo'])
  await anna.getByLabel('Starting counters').selectOption(String(startingCounters))
  await button(anna, 'Start game').click()
  return { anna, bo, cleo, connection }
}

test('a player who was away when the Game started hears of the Announcement and each Reroll', async ({ browser, baseURL }) => {
  const { anna, bo, cleo, connection } = await startWithoutCleo(browser, baseURL, [FIVE_ACES, [5], [1, 1], [1, 1]], 3)
  await button(anna, 'Roll the dice').click()
  await button(anna, 'Announce').click()
  await button(bo, 'Accept').click()
  await yourDice(bo).nth(0).check()
  await button(bo, 'Open roll').click()
  for (const [first, second] of [[1, 2], [3, 4]]) {
    await expect(yourDice(bo).nth(first - 1)).toBeDisabled()
    await yourDice(bo).nth(first).check()
    await yourDice(bo).nth(second).check()
    await button(bo, 'Hidden roll').click()
  }
  await expect(readOut(bo)).toContainText('5 of 5 dice thrown this turn.')

  connection.restore()

  const everything = 'Anna announced Highest single number, Nine. Bo made an open roll: King. ' +
    'Bo made a hidden roll of 2 dice. Bo made a hidden roll of 2 dice. 5 of 5 dice thrown this turn.'
  await expect(cleo.getByRole('heading', { name: 'Game in progress' })).toBeFocused({ timeout: 20000 })
  await expect(readOut(cleo)).toHaveText(everything)
  await expectEveryScreenGood(cleo)
  await cleo.reload()
  await expect(readOut(cleo)).toHaveText(everything)
})

test('a player who reloads after Rerolls hears all of them, and only they hear the hidden dice', async ({ browser, baseURL }) => {
  const { anna, bo } = await startGame(browser, baseURL, [FIVE_ACES, [1, 1], [5]])
  await button(anna, 'Roll the dice').click()
  await button(anna, 'Announce').click()
  await button(bo, 'Accept').click()
  await yourDice(bo).nth(0).check()
  await yourDice(bo).nth(1).check()
  await button(bo, 'Hidden roll').click()
  await expect(yourDice(bo).nth(0)).toBeDisabled()
  await yourDice(bo).nth(2).check()
  await button(bo, 'Open roll').click()
  // While playing, only the new Reroll is read out.
  const last = 'You made an open roll: King. 3 of 5 dice thrown this turn. Your dice show Nine, Nine, King, Ace, Ace.'
  await expect(readOut(bo)).toHaveText(last)

  const connection = await controlConnection(bo)
  await bo.reload()

  await expect(readOut(bo)).toHaveText(`Anna announced Highest single number, Nine. You made a hidden roll of 2 dice: Nine, Nine. ${last}`)
  await expectEveryScreenGood(bo)

  // Nothing new happened while the connection was lost, so earlier Rerolls are not repeated.
  await connection.cut()
  await expect(readOut(bo)).toBeEmpty()
  connection.restore()
  await expect(readOut(bo)).toHaveText(last)

  // Also while the next player has yet to answer, and the hidden dice go with the connection.
  await button(bo, 'Announce').click()
  await expect(readOut(bo)).toHaveText(/^You announced [^.]*\. Anna's turn\.$/)
  await bo.reload()
  await expect(readOut(bo)).toHaveText(/^You made a hidden roll of 2 dice: Nine, Nine\. You made an open roll: King\. You announced [^.]*\. Anna's turn\.$/)
  await connection.cut()
  await expect(bo.getByText(LOST)).toBeVisible()
  await expect(readOut(bo)).toBeEmpty()

  await anna.reload()
  await expect(readOut(anna)).toHaveText(/^Bo made a hidden roll of 2 dice\. Bo made an open roll: King\. Bo announced /)
})

test('a player who is out and was away for a whole lap hears of a Reroll like the one before it', async ({ browser, baseURL }) => {
  const { phones: [anna, bo, cleo] } = await startGame(browser, baseURL, [FIVE_ACES, PAIR_OF_TENS, [1], [1]], {
    counters: 1, names: ['Anna', 'Bo', 'Cleo']
  })
  // Bo Announces the five aces Anna rolled, which Cleo can only Challenge and lose.
  await button(anna, 'Roll the dice').click()
  await button(anna, 'Announce').click()
  await button(bo, 'Accept').click()
  await bo.getByLabel('Hand', { exact: true }).selectOption('Five of a kind')
  await bo.getByLabel('Face').selectOption('Ace')
  await button(bo, 'Announce').click()
  await button(cleo, 'Challenge').click()
  await expect(cleo.getByText('You are out of the game, but you can keep watching.', { exact: true })).toBeVisible()

  const connection = await controlConnection(cleo)
  await cleo.reload()
  await button(anna, 'Roll the dice').click()
  await button(anna, 'Announce').click()
  await button(bo, 'Accept').click()
  await yourDice(bo).nth(0).check()
  await button(bo, 'Hidden roll').click()
  await expect(yourDice(bo).nth(0)).toBeDisabled()
  await button(bo, 'Announce').click()
  await expect(readOut(cleo)).toHaveText(/^Bo announced [^.]*\. Anna's turn\.$/)
  await expect(cleo.getByText('Bo made a hidden roll of 1 die.', { exact: true })).toBeVisible()
  await connection.cut()
  await expect(cleo.getByText(LOST)).toBeVisible()

  await button(anna, 'Accept').click()
  await button(anna, 'Announce').click()
  await button(bo, 'Accept').click()
  await yourDice(bo).nth(0).check()
  await button(bo, 'Hidden roll').click()
  await expect(yourDice(bo).nth(0)).toBeDisabled()
  await button(bo, 'Announce').click()
  await expect(turnHeading(anna)).toHaveText('Your turn')
  connection.restore()

  await expect(readOut(cleo)).toHaveText(/^Bo made a hidden roll of 1 die\. Bo announced [^.]*\. Anna's turn\.$/)
  await expect(hiddenDice(cleo)).toHaveCount(0)
})

test('a player who was away when the Game started hears who lost a Counter, who left and who is Host', async ({ browser, baseURL }) => {
  const { anna, bo, cleo, connection } = await startWithoutCleo(browser, baseURL, [PAIR_OF_TENS, FIVE_ACES], 2)
  await button(anna, 'Roll the dice').click()
  await anna.getByLabel('Hand').selectOption('Five of a kind')
  await button(anna, 'Announce').click()
  await button(bo, 'Challenge').click()
  await button(bo, 'Roll the dice').click()
  await expect(turnHeading(anna)).toHaveText("Bo's turn")
  await anna.close()
  await expect(readOut(bo)).toHaveText('Anna is disconnected. You are now the host.')

  connection.restore()

  const missed = 'Anna now has 1 counter. Bo rolled the dice and is choosing a hand to announce. Anna is disconnected.'
  await expect(readOut(cleo)).toHaveText(`${missed} Bo is now the host.`, { timeout: 20000 })
  await cleo.reload()
  await expect(readOut(cleo)).toHaveText(missed)
})

test('when the Turn passes to a player who is away, that the Game waits is read out, also after a reload', async ({ browser, baseURL }) => {
  const { phones: [anna, bo, cleo] } = await startGame(browser, baseURL, [FIVE_ACES], { names: ['Anna', 'Bo', 'Cleo'] })
  await bo.close()
  await expect(readOut(cleo)).toHaveText('Bo is disconnected.')

  await button(anna, 'Roll the dice').click()
  await button(anna, 'Announce').click()

  const everything = `Anna announced Highest single number, Nine. Bo's turn. ${WAITS_FOR_BO}`
  await expect(readOut(cleo)).toHaveText(everything)
  await cleo.reload()
  await expect(readOut(cleo)).toHaveText(everything)
})

test('a player who was away from the waiting list hears that someone joined and left again', async ({ browser }) => {
  const anna = await openPhone(browser)
  const connection = await controlConnection(anna)
  const link = await createSession(anna, 'Anna')
  await connection.cut()
  const bo = await openPhone(browser)
  await join(bo, link, 'Bo')
  await bo.close()
  connection.restore()

  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo Disconnected Remove Bo'])
  await expect(readOut(anna)).toHaveText('Bo joined. Bo is disconnected.')
})

for (const [left, loss] of [[1, 'Anna now has 1 counter.'], [0, 'Anna has no counters left and is out of the game.']]) {
  test(`a player who missed the end of a Round hears who lost a Counter: ${left} left`, async ({ browser, baseURL }) => {
    const { phones: [anna, bo, cleo] } = await startGame(browser, baseURL, [PAIR_OF_TENS, FIVE_ACES], { counters: left + 1, names: ['Anna', 'Bo', 'Cleo'] })
    const connection = await controlConnection(cleo)
    await cleo.reload()
    await expect(readOut(cleo)).toHaveText("Anna's turn.")
    await connection.cut()

    await button(anna, 'Roll the dice').click()
    await anna.getByLabel('Hand').selectOption('Five of a kind')
    await button(anna, 'Announce').click()
    await button(bo, 'Challenge').click()
    await button(bo, 'Roll the dice').click()
    await expect(turnHeading(anna)).toHaveText("Bo's turn")
    connection.restore()

    await expect(readOut(cleo)).toHaveText(`${loss} Bo rolled the dice and is choosing a hand to announce.`)
  })
}
