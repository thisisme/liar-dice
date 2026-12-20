import { expect } from '@playwright/test'
import { expectAccessible, expectFitsScreen, openPhone, test } from './phones.js'

function waitingList (page) {
  return page.getByRole('list', { name: 'Players' }).getByRole('listitem')
}

function playOrder (page) {
  return page.getByRole('list', { name: 'Play order' }).getByRole('listitem')
}

test('one player creates a Session, a second joins by link and a third by code', async ({ browser }) => {
  const anna = await openPhone(browser)
  await expect(anna.getByRole('heading', { level: 1, name: "Liar's Dice" })).toBeVisible()
  await expectAccessible(anna)
  await expectFitsScreen(anna)

  await anna.getByRole('region', { name: 'Start a new session' }).getByLabel('Your name').fill('Anna')
  await anna.getByRole('button', { name: 'Create session' }).click()

  await expect(anna.getByRole('heading', { name: 'Waiting for players' })).toBeVisible()
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host'])
  const link = await anna.getByLabel('Link to share').inputValue()
  const code = new URL(link).searchParams.get('code')
  expect(code).toMatch(/^[A-Z]{5}$/)
  await expect(anna.getByText(code, { exact: true })).toBeVisible()
  await expectAccessible(anna)
  await expectFitsScreen(anna)

  const bo = await openPhone(browser, link)
  await expect(bo.getByRole('heading', { name: `Join session ${code}` })).toBeVisible()
  await expectAccessible(bo)
  await bo.getByLabel('Your name').fill('Anna (host)')
  await bo.getByRole('button', { name: 'Join session' }).click()

  await expect(waitingList(bo)).toHaveText(['Anna Host', 'Anna (host) (you)'])
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Anna (host)'])

  const cleo = await openPhone(browser)
  const joinForm = cleo.getByRole('region', { name: 'Join a session' })
  await joinForm.getByLabel('Session code').fill(code.toLowerCase())
  await joinForm.getByLabel('Your name').fill('Cleo')
  await joinForm.getByRole('button', { name: 'Join session' }).click()

  await expect(waitingList(cleo).nth(0).getByText('Host', { exact: true })).toBeVisible()
  await expect(waitingList(cleo).nth(1).getByText('Host', { exact: true })).toHaveCount(0)
  await expect(waitingList(cleo)).toHaveText(['Anna Host', 'Anna (host)', 'Cleo (you)'])
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host', 'Anna (host)', 'Cleo'])
  await expect(waitingList(bo)).toHaveText(['Anna Host', 'Anna (host) (you)', 'Cleo'])
})

test('a refused join explains why, next to the field', async ({ browser }) => {
  const anna = await openPhone(browser)
  const startForm = anna.getByRole('region', { name: 'Start a new session' })
  await startForm.getByLabel('Your name').fill('Anna')
  await startForm.getByRole('button', { name: 'Create session' }).click()
  const link = await anna.getByLabel('Link to share').inputValue()

  const other = await openPhone(browser, link)
  await other.getByLabel('Your name').fill(' anna ')
  await other.getByRole('button', { name: 'Join session' }).click()

  const name = other.getByLabel('Your name')
  await expect(name).toHaveAccessibleDescription('Someone in this session is already called Anna. Choose another name.')
  await expect(name).toHaveAttribute('aria-invalid', 'true')
  await expectAccessible(other)

  const stranger = await openPhone(browser)
  const joinForm = stranger.getByRole('region', { name: 'Join a session' })
  await joinForm.getByLabel('Session code').fill('IIIII')
  await joinForm.getByLabel('Your name').fill('Bo')
  await joinForm.getByRole('button', { name: 'Join session' }).click()

  await expect(joinForm.getByLabel('Session code'))
    .toHaveAccessibleDescription('There is no session with the code IIIII. Check the code and try again.')
  await expectAccessible(stranger)
})

test('the name You is refused in any case, next to the name field', async ({ browser }) => {
  const reserved = 'The name You is reserved, as the game calls each player You on their own screen. Choose another name.'
  const anna = await openPhone(browser)
  const startForm = anna.getByRole('region', { name: 'Start a new session' })
  await startForm.getByLabel('Your name').fill('YOU')
  await startForm.getByRole('button', { name: 'Create session' }).click()

  await expect(startForm.getByLabel('Your name')).toHaveAccessibleDescription(reserved)
  await expect(startForm.getByLabel('Your name')).toHaveAttribute('aria-invalid', 'true')
  await expectAccessible(anna)

  await startForm.getByLabel('Your name').fill('Anna')
  await startForm.getByRole('button', { name: 'Create session' }).click()
  const link = await anna.getByLabel('Link to share').inputValue()

  const other = await openPhone(browser, link)
  await other.getByLabel('Your name').fill(' you ')
  await other.getByRole('button', { name: 'Join session' }).click()

  await expect(other.getByLabel('Your name')).toHaveAccessibleDescription(reserved)
  await expect(other.getByLabel('Your name')).toHaveAttribute('aria-invalid', 'true')
  await expectAccessible(other)
  await expect(waitingList(anna)).toHaveText(['Anna (you) Host'])
})

test('the link of an ended Session says so at once and lets the player type another code', async ({ browser }) => {
  const anna = await openPhone(browser)
  const startForm = anna.getByRole('region', { name: 'Start a new session' })
  await startForm.getByLabel('Your name').fill('Anna')
  await startForm.getByRole('button', { name: 'Create session' }).click()
  const link = await anna.getByLabel('Link to share').inputValue()
  const code = new URL(link).searchParams.get('code')

  const bo = await openPhone(browser, '/?code=IIIII')

  const joinForm = bo.getByRole('region', { name: 'Join a session' })
  const codeField = joinForm.getByLabel('Session code')
  const message = 'Session IIIII has ended or does not exist. Start a new session, or check the code.'
  await expect(codeField).toHaveAccessibleDescription(message)
  await expect(codeField).toBeFocused()
  await expect(codeField).toHaveValue('IIIII')
  await expect(bo.getByRole('alert')).toHaveText(message)
  await expectAccessible(bo)
  await expectFitsScreen(bo)

  await codeField.fill(code)
  await joinForm.getByLabel('Your name').fill('Bo')
  await joinForm.getByRole('button', { name: 'Join session' }).click()

  await expect(waitingList(bo)).toHaveText(['Anna Host', 'Bo (you)'])
})

test('a Session can be created with the keyboard alone', async ({ page }) => {
  await page.goto('/')

  await page.keyboard.press('Tab')
  await expect(page.getByRole('region', { name: 'Start a new session' }).getByLabel('Your name')).toBeFocused()
  await page.keyboard.type('Anna')
  await page.keyboard.press('Enter')

  await expect(waitingList(page)).toHaveText(['Anna (you) Host'])
})

test('a refusal is read out even when the field already has focus', async ({ page }) => {
  await page.goto('/')
  const name = page.getByRole('region', { name: 'Start a new session' }).getByLabel('Your name')
  await name.focus()

  await page.keyboard.press('Enter')

  await expect(page.getByRole('alert')).toHaveText('Type a name.')
  await expect(name).toBeFocused()
  await expect(name).toHaveAccessibleDescription('Type a name.')
})

test('only the Host can start by keyboard and every phone shows the Game', async ({ page: anna, browser }) => {
  await anna.goto('/')
  await anna.keyboard.press('Tab')
  await anna.keyboard.type('Anna')
  await anna.keyboard.press('Enter')

  const heading = anna.getByRole('heading', { name: 'Waiting for players' })
  const start = anna.getByRole('button', { name: 'Start game' })
  const counters = anna.getByLabel('Starting counters')
  await expect(heading).toBeFocused()
  await expect(start).toBeDisabled()
  await expect(anna.getByText('At least two players are needed to start the game.')).toBeVisible()
  await expect(counters).toHaveValue('3')
  await expect(counters.getByRole('option')).toHaveText(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'])
  await expectAccessible(anna)

  const link = await anna.getByLabel('Link to share').inputValue()
  const bo = await openPhone(browser, link)
  await bo.getByLabel('Your name').fill('Bo')
  await bo.getByRole('button', { name: 'Join session' }).click()
  await expect(bo.getByText('The host starts the game.')).toBeVisible()
  await expect(bo.getByRole('button', { name: 'Start game' })).toHaveCount(0)
  await expect(bo.getByLabel('Starting counters')).toHaveCount(0)
  await expectAccessible(bo)
  await expect(start).toBeEnabled()
  await expectAccessible(anna)

  await anna.keyboard.press('Tab')
  await expect(anna.getByLabel('Link to share')).toBeFocused()
  await anna.keyboard.press('Tab')
  await expect(anna.getByRole('button', { name: 'Copy link' })).toBeFocused()
  await anna.keyboard.press('Tab')
  await expect(counters).toBeFocused()
  await anna.keyboard.press('ArrowDown')
  await expect(counters).toHaveValue('4')
  await anna.keyboard.press('Tab')
  await expect(start).toBeFocused()
  await anna.keyboard.press('Enter')

  for (const [you, page] of [anna, bo].entries()) {
    await expect(page.getByRole('heading', { name: 'Game in progress' })).toBeFocused()
    await expect(page).toHaveTitle("Game in progress – Liar's Dice")
    const players = playOrder(page)
    await expect(players).toHaveCount(2)
    await expect(players.nth(0)).toContainText('Anna')
    await expect(players.nth(0).getByText('Host', { exact: true })).toBeVisible()
    await expect(players.nth(1)).toContainText('Bo')
    await expect(players.nth(you)).toContainText('(you)')
    await expect(players.nth(1 - you)).not.toContainText('(you)')
    for (const player of await players.all()) await expect(player.getByText('4 counters')).toBeVisible()
    const starter = page.getByText(/^(Anna|Bo) starts\.$/)
    await expect(starter).toBeVisible()
    const current = players.filter({ has: page.getByText('Current turn', { exact: true }) })
    await expect(current).toContainText((await starter.textContent()).replace(/ starts\.$/, ''))
    const rollOff = page.getByRole('region', { name: 'Opening roll-off' })
    await expect(rollOff.getByRole('heading', { name: 'Roll 1', exact: true })).toBeVisible()
    const faces = /^(Nine|Ten|Jack|Queen|King|Ace)$/
    expect(await rollOff.getByRole('img', { name: faces }).count()).toBeGreaterThanOrEqual(10)
    await expectFitsScreen(page)
    await expectAccessible(page)
  }
  await expect(bo.getByText(/^(Anna|Bo) starts\.$/)).toHaveText(await anna.getByText(/^(Anna|Bo) starts\.$/).innerText())
  const annaRollOff = anna.getByRole('region', { name: 'Opening roll-off' })
  const boRollOff = bo.getByRole('region', { name: 'Opening roll-off' })
  await expect(boRollOff).toHaveText(await annaRollOff.textContent())
  const faceNames = rollOff => rollOff.getByRole('img').evaluateAll(images => images.map(img => img.alt))
  expect(await faceNames(boRollOff)).toEqual(await faceNames(annaRollOff))

  // Someone who joins now watches.
  const cleo = await openPhone(browser, link)
  await cleo.getByLabel('Your name').fill('Cleo')
  await cleo.getByRole('button', { name: 'Join session' }).click()
  await expect(cleo.getByRole('heading', { name: 'Game in progress', level: 1 })).toBeFocused()
  await expect(cleo.getByText('You are watching this game. You join it, last in play order, when the round in progress is complete.', { exact: true })).toBeVisible()
  await expect(cleo.getByText('Watching: Cleo (you)', { exact: true })).toBeVisible()
  await expect(cleo.getByRole('region', { name: 'Opening roll-off' })).toHaveText(await annaRollOff.textContent())
  for (const page of [anna, bo]) await expect(page.getByText('Watching: Cleo', { exact: true })).toBeVisible()
  await expectFitsScreen(cleo)
  await expectAccessible(cleo)
})

test('the Game shows a repeat roll only for the players tied for highest', async ({ page: host, browser }) => {
  const rollOff = [
    [
      { player: 0, dice: [6, 6, 4, 4, 1], hand: 'Two pair' },
      { player: 1, dice: [1, 1, 2, 3, 5], hand: 'One pair' },
      { player: 2, dice: [2, 4, 4, 6, 6], hand: 'Two pair' }
    ],
    [
      { player: 0, dice: [1, 2, 3, 4, 5], hand: 'Low straight' },
      { player: 2, dice: [2, 3, 4, 5, 6], hand: 'High straight' }
    ]
  ]
  await host.routeWebSocket('**/ws', route => {
    const server = route.connectToServer()
    route.onMessage(message => server.send(message))
    server.onMessage(message => {
      const response = JSON.parse(message)
      if (response.type === 'session' && response.session.game) {
        response.session.game.rollOff = rollOff
        response.session.game.turn = 2
        route.send(JSON.stringify(response))
      } else {
        route.send(message)
      }
    })
  })

  await host.goto('/')
  await host.getByRole('region', { name: 'Start a new session' }).getByLabel('Your name').fill('Anna')
  await host.getByRole('button', { name: 'Create session' }).click()
  const link = await host.getByLabel('Link to share').inputValue()

  for (const name of ['Bo', 'Cleo']) {
    const guest = await openPhone(browser, link)
    await guest.getByLabel('Your name').fill(name)
    await guest.getByRole('button', { name: 'Join session' }).click()
    await expect(waitingList(host).last()).toContainText(name)
  }

  await host.getByRole('button', { name: 'Start game' }).click()

  const opening = host.getByRole('region', { name: 'Opening roll-off' })
  await expect(opening.getByRole('heading', { name: 'Roll 2', exact: true })).toBeVisible()
  await expect(opening.getByText('The players tied for the highest hand roll again.', { exact: true })).toBeVisible()
  const rolls = opening.getByRole('list')
  await expect(rolls).toHaveCount(2)
  const repeatPlayers = rolls.nth(1).getByRole('listitem')
  await expect(repeatPlayers).toHaveCount(2)

  for (const [name, faces] of [
    ['Anna', ['Nine', 'Ten', 'Jack', 'Queen', 'King']],
    ['Cleo', ['Ten', 'Jack', 'Queen', 'King', 'Ace']]
  ]) {
    const player = repeatPlayers.filter({ has: host.getByText(name, { exact: true }) })
    await expect(player).toBeVisible()
    const dice = player.getByRole('img')
    await expect(dice).toHaveCount(faces.length)
    for (const [index, face] of faces.entries()) await expect(dice.nth(index)).toHaveAccessibleName(face)
  }

  await expect(host.getByText('Cleo starts.', { exact: true })).toBeVisible()
  await expectAccessible(host)
})

test('a refused start is announced next to the Counter choice and the Host can retry', async ({ page: host, browser }) => {
  let firstStart = true
  await host.routeWebSocket('**/ws', route => {
    const server = route.connectToServer()
    route.onMessage(message => {
      const request = JSON.parse(message)
      // Exercise the real refusal path. The select only offers valid values.
      if (request.type === 'start' && firstStart) {
        firstStart = false
        server.send(JSON.stringify({ ...request, counters: 0 }))
      } else {
        server.send(message)
      }
    })
  })
  await host.goto('/')
  await host.getByRole('region', { name: 'Start a new session' }).getByLabel('Your name').fill('Anna')
  await host.getByRole('button', { name: 'Create session' }).click()
  const guest = await openPhone(browser, await host.getByLabel('Link to share').inputValue())
  await guest.getByLabel('Your name').fill('Bo')
  await guest.getByRole('button', { name: 'Join session' }).click()

  const start = host.getByRole('button', { name: 'Start game' })
  await start.click()

  const message = 'Choose a whole number from 1 to 10 for starting counters.'
  const counters = host.getByLabel('Starting counters')
  await expect(counters).toBeFocused()
  await expect(counters).toHaveAccessibleDescription(message)
  await expect(host.getByRole('alert').filter({ hasText: message })).toHaveCount(1)
  await expect(host.getByText(message, { exact: true }).first()).toBeVisible()
  await expectAccessible(host)

  await start.click()
  await expect(host.getByRole('heading', { name: 'Game in progress' })).toBeVisible()
})

test.describe('at 320 CSS pixels wide', () => {
  test.use({ viewport: { width: 320, height: 640 } })

  test('a link with a malformed code shows the front page without scrolling sideways', async ({ page }) => {
    await page.goto(`/?code=${'X'.repeat(200)}`)

    await expect(page.getByRole('region', { name: 'Join a session' })).toBeVisible()
    await expectFitsScreen(page)
  })

  test('a waiting list with long names fits without scrolling sideways', async ({ browser }) => {
    const host = await openPhone(browser)
    await host.setViewportSize({ width: 320, height: 640 })
    const startForm = host.getByRole('region', { name: 'Start a new session' })
    await startForm.getByLabel('Your name').fill('W'.repeat(20))
    await startForm.getByRole('button', { name: 'Create session' }).click()

    await expect(waitingList(host)).toHaveText([`${'W'.repeat(20)} (you) Host`])
    await expectFitsScreen(host)
  })

  test('the Game with eight long-named players fits without scrolling sideways', async ({ page: host, browser }) => {
    const names = Array.from({ length: 8 }, (_, index) => 'W'.repeat(19) + index)
    await host.goto('/')
    await host.getByRole('region', { name: 'Start a new session' }).getByLabel('Your name').fill(names[0])
    await host.getByRole('button', { name: 'Create session' }).click()
    const link = await host.getByLabel('Link to share').inputValue()

    for (const name of names.slice(1)) {
      const guest = await openPhone(browser, link)
      await guest.getByLabel('Your name').fill(name)
      await guest.getByRole('button', { name: 'Join session' }).click()
      await expect(waitingList(host).last()).toContainText(name)
    }

    await expectFitsScreen(host)
    await host.getByRole('button', { name: 'Start game' }).click()
    await expect(playOrder(host)).toHaveCount(8)
    await expect(playOrder(host)).toContainText(names)
    await expectFitsScreen(host)
    await expectAccessible(host)
  })
})
