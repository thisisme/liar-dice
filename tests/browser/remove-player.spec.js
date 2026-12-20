import { expect } from '@playwright/test'
import { controlConnection, openPhone, test } from './phones.js'
import {
  button, counters, expectDice, expectEveryScreenGood, FIVE_ACES, hiddenDice, join, openDice, openSession, PAIR_OF_TENS,
  readOut, startGame, stopServer, turnHeading, yourDice
} from './game-table.js'

test.afterEach(stopServer)

const NO_LONGER = 'You no longer have a place in this session. You can join it again as a new player.'
const WATCHING_REMOVED = 'The host removed you while you were away, so you are watching this game. You join it, last in play order, when the round in progress is complete.'

const waitingList = page => page.getByRole('list', { name: 'Players' }).getByRole('listitem')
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

async function pressWithKeyboard (page, name) {
  await button(page, name).focus()
  await page.keyboard.press('Enter')
}

test('the Host removes a disconnected player from the waiting list, with the keyboard', async ({ browser, baseURL }) => {
  const { phones: [anna, bo, cleo], link } = await openSession(browser, baseURL, [], { names: ['Anna', 'Bo', 'Cleo'] })
  await expect(anna.getByRole('button', { name: /^Remove/ })).toHaveCount(0)
  const context = await leave(bo, 'Bo', anna, cleo)
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo Disconnected Remove Bo', 'Cleo'])
  await expect(waitingList(cleo)).toHaveText(['Anna Host', 'Bo Disconnected', 'Cleo (you)'])
  await expectEveryScreenGood(anna)

  await pressWithKeyboard(anna, 'Remove Bo')

  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Cleo'])
  await expect(waitingList(cleo)).toHaveText(['Anna Host', 'Cleo (you)'])
  for (const page of [anna, cleo]) await expect(readOut(page)).toHaveText('Bo is no longer in the session.')
  await expect(anna.getByRole('heading', { name: 'Players', exact: true })).toBeFocused()
  await expectEveryScreenGood(anna, cleo)

  const again = await context.newPage()
  await again.goto(link)
  await expect(again.getByLabel('Your name')).toHaveAccessibleDescription(NO_LONGER)
  await again.getByLabel('Your name').fill('Bo')
  await button(again, 'Join session').click()
  await expect(waitingList(again)).toHaveText(['Anna Host', 'Cleo', 'Bo (you)'])
})

test('removing the player whose Turn it is cancels the Round on every screen, and the next player starts', async ({ browser, baseURL }) => {
  const { phones: [anna, bo, cleo], link } = await startGame(browser, baseURL, [PAIR_OF_TENS, [6], FIVE_ACES], { names: ['Anna', 'Bo', 'Cleo'] })
  await button(anna, 'Roll the dice').click()
  await button(anna, 'Announce').click()
  await button(bo, 'Accept').click()
  await yourDice(bo).nth(0).check()
  await button(bo, 'Open roll').click()
  await expectDice(openDice(cleo), ['Ace'])
  const context = await leave(bo, 'Bo', anna, cleo)
  await expect(button(cleo, 'Remove Bo')).toHaveCount(0)
  await expect(counters(cleo).nth(1)).toHaveText(/Current turn\s*Disconnected/)
  await expect(button(anna, 'Remove Cleo')).toHaveCount(0)
  await expectEveryScreenGood(anna)

  await pressWithKeyboard(anna, 'Remove Bo')

  const cancelled = 'Bo was removed from the game. The round is cancelled, and nobody loses a counter for it.'
  for (const page of [anna, cleo]) {
    await expect(page.getByText(cancelled, { exact: true })).toBeVisible()
    await expect(counters(page).nth(1)).toHaveText(/^Bo\s*Out\s*Removed\s*0 counters\s*$/)
    await expect(openDice(page)).toHaveCount(0)
    await expect(page.getByText(/announced|made an open roll/)).toHaveCount(0)
  }
  await expect(readOut(anna)).toHaveText(`${cancelled} Cleo's turn.`)
  await expect(readOut(cleo)).toHaveText(`${cancelled} Your turn. Roll the dice.`)
  await expect(anna.getByText('Cleo starts the next round.', { exact: true })).toBeVisible()
  await expect(anna.getByRole('heading', { name: 'Play order' })).toBeFocused()
  await expect(counters(anna).nth(0)).toContainText('3 counters')
  await expect(counters(anna).nth(2)).toContainText('3 counters')
  await expectEveryScreenGood(anna, cleo)

  // Bo comes back to this Game only to watch it, and is told why.
  const again = await context.newPage()
  await again.goto(link)
  await expect(again.getByText(WATCHING_REMOVED, { exact: true })).toBeVisible()
  await expect(again.getByText('Watching: Bo (you)', { exact: true })).toBeVisible()
  await expect(counters(again).nth(1)).toHaveText(/^Bo\s*Out\s*Removed\s*0 counters\s*$/)
  for (const page of [anna, cleo]) {
    await expect(page.getByText('Watching: Bo', { exact: true })).toBeVisible()
    await expect(page.getByText(WATCHING_REMOVED)).toHaveCount(0)
  }
  await expect(readOut(anna)).toHaveText('Bo is watching.')
  await expectEveryScreenGood(again)

  await button(cleo, 'Roll the dice').click()
  await expectDice(hiddenDice(cleo), Array(5).fill('Ace'))
  await expect(hiddenDice(again)).toHaveCount(0)
  await expect(button(again, 'Roll the dice')).toHaveCount(0)
  await expect(anna.getByText(cancelled, { exact: true })).toHaveCount(0)
})

test('removing someone the Round does not depend on leaves it running, and says so', async ({ browser, baseURL }) => {
  const { phones: [anna, bo, cleo] } = await startGame(browser, baseURL, [PAIR_OF_TENS], { names: ['Anna', 'Bo', 'Cleo'] })
  await button(anna, 'Roll the dice').click()
  await button(anna, 'Announce').click()
  await leave(cleo, 'Cleo', anna, bo)

  await button(anna, 'Remove Cleo').click()

  for (const page of [anna, bo]) {
    await expect(readOut(page)).toHaveText('Cleo was removed from the game.')
    await expect(counters(page).nth(2)).toContainText('Removed')
    await expect(page.getByText('Anna announced Highest single number, Nine.', { exact: true })).toBeVisible()
  }
  await expect(hiddenDice(anna)).toHaveCount(5)
  await button(bo, 'Accept').click()
  await button(bo, 'Announce').click()
  await expect(turnHeading(anna)).toHaveText('Your turn')

  // The same is read out to a player who was away then.
  await bo.reload()
  await expect(readOut(bo)).toContainText('Cleo was removed from the game.')
  await expect(readOut(bo)).not.toContainText('Cleo has no counters left')
})

test('a removal that leaves one player with Counters makes that player the winner', async ({ browser, baseURL }) => {
  const { anna, bo, phones: [,, cleo] } = await startGame(browser, baseURL, [FIVE_ACES, PAIR_OF_TENS], { names: ['Anna', 'Bo', 'Cleo'], counters: 1 })
  await button(anna, 'Roll the dice').click()
  await anna.getByLabel('Hand', { exact: true }).selectOption('Five of a kind')
  await anna.getByLabel('Face', { exact: true }).selectOption('Ace')
  await button(anna, 'Announce').click()
  await button(bo, 'Challenge').click()
  await button(cleo, 'Roll the dice').click()
  await expect(turnHeading(bo)).toHaveText("Cleo's turn")
  await leave(cleo, 'Cleo', anna, bo)

  await button(anna, 'Remove Cleo').click()

  for (const page of [anna, bo]) {
    await expect(turnHeading(page)).toHaveText('Anna wins the game')
    await expect(readOut(page)).toHaveText('Cleo was removed from the game. The round is cancelled, and nobody loses a counter for it. Anna wins the game.')
    // Cleo is no longer in the Session.
    await expect(scores(page)).toHaveText([/Player/, /Anna\s*1/, /Bo\s*0/])
    await expectEveryScreenGood(page)
  }
  await button(anna, 'Play again').click()
  await expect(waitingList(bo)).toHaveText(['Anna Host', 'Bo (you)'])
})

for (const [startingCounters, out] of [[2, false], [1, true]]) {
  test(`the result of the last Round stays right when its loser is removed: ${startingCounters} starting Counters`, async ({ browser, baseURL }) => {
    const { anna, bo, phones: [,, cleo] } = await startGame(browser, baseURL, [FIVE_ACES], { names: ['Anna', 'Bo', 'Cleo'], counters: startingCounters })
    await button(anna, 'Roll the dice').click()
    await anna.getByLabel('Hand', { exact: true }).selectOption('Five of a kind')
    await anna.getByLabel('Face', { exact: true }).selectOption('Ace')
    await button(anna, 'Announce').click()
    await button(bo, 'Challenge').click()
    await leave(bo, 'Bo', anna, cleo)

    await button(anna, 'Remove Bo').click()

    await expect(counters(cleo).nth(1)).toHaveText(/\sOut\s*Removed\s/)
    await expect(turnHeading(cleo)).toHaveText('Your turn')
    await expect(cleo.getByText('Bo puts a counter in the pot.', { exact: true })).toBeVisible()
    await expect(cleo.getByText('Bo has no counters left and is out of the game.', { exact: true })).toHaveCount(out ? 1 : 0)
    // Bo was to start the next Round only with a Counter left.
    const cancelled = cleo.getByText('Bo was removed from the game. The round is cancelled, and nobody loses a counter for it.', { exact: true })
    if (out) await expect(cancelled).toHaveCount(0)
    else await expect(cancelled).toBeVisible()
    if (out) {
      await expect(readOut(cleo)).toHaveText('Bo was removed from the game.')
    } else {
      await expect(readOut(cleo)).toHaveText('Bo challenged Anna, who announced Five of a kind, Aces. The dice show Five of a kind, Aces, which is not lower. ' +
        'Bo puts a counter in the pot. Bo was removed from the game. The round is cancelled, and nobody loses a counter for it. Your turn. Roll the dice.')
    }
  })
}

test('removing the starter before the first roll cancels the Round on every screen', async ({ browser, baseURL }) => {
  const { anna, bo, phones: [,, cleo] } = await startGame(browser, baseURL, [], { names: ['Anna', 'Bo', 'Cleo'] })
  await leave(anna, 'Anna', bo, cleo)

  await button(bo, 'Remove Anna').click()

  const cancelled = 'Anna was removed from the game. The round is cancelled, and nobody loses a counter for it.'
  await expect(readOut(bo)).toHaveText(`${cancelled} Your turn. Roll the dice.`)
  await expect(readOut(cleo)).toHaveText(`${cancelled} Bo's turn.`)
  for (const page of [bo, cleo]) await expect(page.getByText(cancelled, { exact: true })).toBeVisible()
})

test('a removal that arrives just after the player returned is refused, and the reason stays while the Host plays on', async ({ browser, baseURL }) => {
  const { phones: [anna, bo], link } = await startGame(browser, baseURL, [FIVE_ACES])
  const context = await leave(bo, 'Bo', anna)
  const connection = await controlConnection(anna)
  await anna.reload()
  // The request leaves the Host's phone, and arrives once Bo is back.
  await anna.evaluate(() => {
    const { send } = WebSocket.prototype
    WebSocket.prototype.send = function (data) {
      if (JSON.parse(data).type === 'remove') window.arrive = () => send.call(this, data)
      else send.call(this, data)
    }
  })
  await button(anna, 'Remove Bo').click()
  const again = await context.newPage()
  await again.goto(link)
  await expect(readOut(anna)).toHaveText('Bo is back.')
  await expect(anna.getByRole('heading', { name: 'Play order' })).toBeFocused()

  const held = connection.hold()
  await anna.evaluate(() => window.arrive())
  await button(anna, 'Roll the dice').click()
  await held
  connection.release()

  await expect(hiddenDice(anna)).toHaveCount(5)
  const reason = anna.getByRole('alert').filter({ hasText: 'Bo is connected, so you cannot remove them.' })
  await expect(reason).toBeVisible()
  await expectEveryScreenGood(anna)
  await expect(counters(again)).toHaveText([/3 counters/, /3 counters/])
  await button(anna, 'Announce').click()
  await expect(reason).toHaveCount(0)
})

test('the Host can act while removals wait for their answers', async ({ browser, baseURL }) => {
  const { phones: [anna, bo, cleo, dilan] } = await startGame(browser, baseURL, [FIVE_ACES], { names: ['Anna', 'Bo', 'Cleo', 'Dilan'] })
  // Bo leaves too, so that Anna stays the Host when the page is reloaded.
  await leave(bo, 'Bo', anna)
  await leave(cleo, 'Cleo', anna)
  await leave(dilan, 'Dilan', anna)
  const connection = await controlConnection(anna)
  await anna.reload()
  await expect(button(anna, 'Remove Dilan')).toBeVisible()
  const held = connection.hold()

  await button(anna, 'Remove Cleo').dblclick()
  await button(anna, 'Remove Dilan').click()
  await button(anna, 'Roll the dice').click()
  await held
  connection.release()

  await expectDice(hiddenDice(anna), Array(5).fill('Ace'))
  await expect(turnHeading(anna)).toBeFocused()
  for (const place of [2, 3]) await expect(counters(anna).nth(place)).toHaveText(/\sOut\s*Removed\s/)
  for (const alert of await anna.getByRole('alert').all()) await expect(alert).toBeEmpty()
})

test('a removal whose answer is lost counts once, and the Host sees it when they are back', async ({ browser, baseURL }) => {
  const { phones: [anna, bo] } = await startGame(browser, baseURL, [])
  await leave(bo, 'Bo', anna)
  const connection = await controlConnection(anna)
  await anna.reload()
  await expect(button(anna, 'Remove Bo')).toBeVisible()
  const held = connection.hold()
  await button(anna, 'Remove Bo').click()
  await held
  await expect(turnHeading(anna)).toHaveText('Your turn')

  await connection.cut()
  await expect(anna.getByRole('alert').filter({ hasText: 'You are not connected to the game.' })).toBeVisible()
  connection.restore()

  await expect(turnHeading(anna)).toHaveText('Anna wins the game')
  await expect(scores(anna)).toHaveText([/Player/, /Anna\s*1/])
  await expect(anna.getByText('You are not connected to the game.')).toHaveCount(0)
})

async function openForm (page, link, how) {
  await page.goto(how === 'by link' ? link : new URL('/', link).href)
  const form = how === 'by link' ? page : page.getByRole('region', { name: 'Join a session' })
  if (how === 'by code') await form.getByLabel('Session code').fill(new URL(link).searchParams.get('code'))
  await form.getByLabel('Your name').fill('Bo')
  return form
}

async function expectToldAndFreeToJoin (bo, anna) {
  await expect(bo.getByRole('heading', { name: /^Join session / })).toBeVisible()
  await expect(bo.getByLabel('Your name')).toHaveAccessibleDescription(NO_LONGER)
  await expect(bo.getByLabel('Your name')).toBeFocused()
  await expect(bo.getByRole('alert')).toHaveText(NO_LONGER)
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host'])
  // They can still choose to.
  await bo.getByLabel('Your name').fill('Bo')
  await button(bo, 'Join session').click()
  await expect(waitingList(bo)).toHaveText(['Anna Host', 'Bo (you)'])
  await bo.reload()
  await expect(waitingList(bo)).toHaveText(['Anna Host', 'Bo (you)'])
}

for (const [how, seated] of [['by link', false], ['by code', false], ['by code', true]]) {
  test(`a player who was removed before their Join was answered does not come back by themselves: ${how}${seated ? ', with a seat from before' : ''}`, async ({ browser, baseURL }) => {
    const { phones: [anna], link } = await openSession(browser, baseURL, [], { names: ['Anna'] })
    const bo = await openPhone(browser, 'about:blank')
    const connection = await controlConnection(bo)
    if (seated) {
      await join(bo, link, 'Bo')
      await bo.goto('about:blank')
      await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo Disconnected Remove Bo'])
    }
    const form = await openForm(bo, link, how)
    connection.hold()
    await button(form, 'Join session').click()
    await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo'])
    await connection.cut()
    await button(anna, 'Remove Bo').click()
    await expect(waitingList(anna)).toHaveText(['Anna (you) Host'])

    connection.restore()

    await expectToldAndFreeToJoin(bo, anna)
  })

  if (seated) continue
  test(`a player who was removed after a Join that arrived late is told, and does not come back by the Join sent again: ${how}`, async ({ browser, baseURL }) => {
    const { phones: [anna], link } = await openSession(browser, baseURL, [], { names: ['Anna'] })
    const bo = await openPhone(browser, 'about:blank')
    // Each Join waits until the test lets it through.
    const joins = []
    await bo.routeWebSocket('**/ws', route => {
      const server = route.connectToServer()
      // The server does not notice that the page closed the connection.
      route.onClose(() => {})
      route.onMessage(message => {
        if (JSON.parse(message).type !== 'join' || joins.length === 2) return server.send(message)
        joins.push({ route, server, arrive: () => server.send(message) })
      })
    })
    await button(await openForm(bo, link, how), 'Join session').click()
    await expect.poll(() => joins.length).toBe(1)
    await joins[0].route.close()
    await expect.poll(() => joins.length).toBe(2)
    joins[0].arrive()
    await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo'])
    await joins[0].server.close()
    await button(anna, 'Remove Bo').click()
    await expect(waitingList(anna)).toHaveText(['Anna (you) Host'])

    joins[1].arrive()

    await expectToldAndFreeToJoin(bo, anna)
  })
}

for (const seated of [true, false]) {
  test(`a Join that never arrived is not sent again once another tab ${seated ? 'got the seat back with it' : 'joined after it'} and was removed`, async ({ browser, baseURL }) => {
    const { phones: [anna], link } = await openSession(browser, baseURL, [], { names: ['Anna'] })
    const first = await openPhone(browser, 'about:blank')
    if (seated) {
      await join(first, link, 'Bo')
      await first.goto('about:blank')
      await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo Disconnected Remove Bo'])
    }
    const connection = await controlConnection(first)
    const form = await openForm(first, link, 'by code')
    connection.silence()
    await button(form, 'Join session').click()
    await connection.cut()
    await expect(first.getByRole('alert').filter({ hasText: 'You are not connected to the game.' })).toBeVisible()
    const second = await first.context().newPage()
    await button(await openForm(second, link, 'by code'), 'Join session').click()
    await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo'])
    await leave(second, 'Bo', anna)
    await button(anna, 'Remove Bo').click()
    await expect(waitingList(anna)).toHaveText(['Anna (you) Host'])

    connection.restore()
    // Connects again now, as a phone does that is back online.
    await first.evaluate(() => window.dispatchEvent(new Event('online')))

    await expectToldAndFreeToJoin(first, anna)
  })
}

test('a late answer that a removed player has no seat leaves the seat another tab of theirs got meanwhile', async ({ browser, baseURL }) => {
  const { phones: [anna], link } = await openSession(browser, baseURL, [], { names: ['Anna'] })
  const first = await openPhone(browser, 'about:blank')
  await join(first, link, 'Bo')
  await first.goto('about:blank')
  await button(anna, 'Remove Bo').click()
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host'])
  // The browser still has the key of the seat that was taken away. Bo joins again by code,
  // with a name that is taken, and the answer is slow.
  const connection = await controlConnection(first)
  const form = await openForm(first, link, 'by code')
  await form.getByLabel('Your name').fill('Anna')
  const refused = connection.hold()
  await button(form, 'Join session').click()
  await refused
  // Meanwhile a second tab opens the link, and the answer to it is slow too.
  const second = await first.context().newPage()
  const late = { answers: [] }
  await second.routeWebSocket('**/ws', route => {
    const server = route.connectToServer()
    late.route = route
    server.onMessage(message => late.answers ? late.answers.push(message) : route.send(message))
  })
  await second.goto(link)
  await expect.poll(() => late.answers.length).toBeGreaterThan(0)
  connection.release()
  await expect(form.getByLabel('Your name')).toHaveAccessibleDescription(/already called Anna/)
  await form.getByLabel('Your name').fill('Bo')
  await button(form, 'Join session').click()
  await expect(waitingList(first)).toHaveText(['Anna Host', 'Bo (you)'])

  const answers = late.answers
  late.answers = null
  answers.forEach(message => late.route.send(message))
  await expect(second.getByLabel('Your name')).toHaveAccessibleDescription(NO_LONGER)

  await first.reload()
  await expect(waitingList(first)).toHaveText(['Anna Host', 'Bo (you)'])
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo'])
})

test('focus stays in the list when the player returns just as the Host is about to remove them', async ({ browser, baseURL }) => {
  const { phones: [anna, bo], link } = await openSession(browser, baseURL, [])
  const context = await leave(bo, 'Bo', anna)
  await button(anna, 'Remove Bo').focus()

  await (await context.newPage()).goto(link)

  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo'])
  await expect(anna.getByRole('heading', { name: 'Players', exact: true })).toBeFocused()
})

test('a tab with focus on the button gives way to another tab like any other', async ({ browser, baseURL }) => {
  const { phones: [anna, bo], link } = await openSession(browser, baseURL, [])
  await leave(bo, 'Bo', anna)
  await button(anna, 'Remove Bo').focus()
  const replacement = await anna.context().newPage()

  await replacement.goto(link)

  await expect(anna.getByRole('alert')).toContainText('You opened this session in another tab or window.')
  await expect(anna.getByRole('heading', { level: 1 })).toBeFocused()
  await button(replacement, 'Remove Bo').click()
  await expect(waitingList(replacement)).toHaveText(['Anna (you) Host'])
})

for (const [screen, open] of [['waiting list', openSession], ['Game', startGame]]) {
  test(`a Host without a connection is told why nobody was removed: ${screen}`, async ({ browser, baseURL }) => {
    const { phones: [anna, bo] } = await open(browser, baseURL, [])
    const connection = await controlConnection(anna)
    await anna.reload()
    // Bo was the Host since the reload, until now.
    await leave(bo, 'Bo', anna)
    await expect(button(anna, 'Remove Bo')).toBeVisible()
    await connection.cut()

    await button(anna, 'Remove Bo').click()

    await expect(anna.getByRole('alert').filter({ hasText: 'You are not connected to the game. Try again in a moment.' })).toBeVisible()
    await expectEveryScreenGood(anna)
    connection.restore()
    await expect(anna.getByText('You are not connected to the game.')).toHaveCount(0)
    await expect(button(anna, 'Remove Bo')).toBeVisible()
  })
}

test('a player with a long name can be removed on a screen 320 CSS pixels wide', async ({ browser, baseURL }) => {
  const names = ['Anna', 'W'.repeat(20), 'M'.repeat(20)]
  const { phones: [anna, bo, cleo] } = await openSession(browser, baseURL, [], { names, viewport: { width: 320, height: 640 } })
  await leave(bo, names[1], anna, cleo)
  await expect(button(anna, `Remove ${names[1]}`)).toBeVisible()
  await expectEveryScreenGood(anna)

  await button(anna, 'Start game').click()
  await expect(button(anna, `Remove ${names[1]}`)).toBeVisible()
  await expectEveryScreenGood(anna)
  await button(anna, `Remove ${names[1]}`).click()
  await expect(counters(anna).nth(1)).toContainText('Removed')
  await expectEveryScreenGood(anna, cleo)
})

test('a removed player whose page was still open, back once the winner is named, is told why and plays in the next Game', async ({ browser, baseURL }) => {
  const { anna, bo } = await startGame(browser, baseURL, [PAIR_OF_TENS])
  const connection = await controlConnection(bo)
  await bo.reload()
  await expect(readOut(anna)).toHaveText('Bo is back.')
  await connection.cut()
  await button(anna, 'Remove Bo').click()
  await expect(turnHeading(anna)).toHaveText('Anna wins the game')

  connection.restore()

  await expect(bo.getByText('The host removed you while you were away. You are in the next game. You join its waiting list when the host plays again.', { exact: true })).toBeVisible()
  await expect(turnHeading(bo)).toHaveText('Anna wins the game')
  await expect(button(bo, 'Play again')).toHaveCount(0)
  await expect(anna.getByText('Next game: Bo', { exact: true })).toBeVisible()
  await expectEveryScreenGood(bo)
  await button(anna, 'Play again').click()
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Bo'])
  await expect(waitingList(bo)).toHaveText(['Anna Host', 'Bo (you)'])
})
