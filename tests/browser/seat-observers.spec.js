import { expect } from '@playwright/test'
import { openPhone, test } from './phones.js'
import { button, counters, expectEveryScreenGood, FIVE_ACES, readOut, startGame, stopServer, turnHeading } from './game-table.js'

test.afterEach(stopServer)

const waitingList = page => page.getByRole('list', { name: 'Players' }).getByRole('listitem')

async function joinByCode (browser, link, name) {
  const page = await openPhone(browser, new URL('/', link).href)
  const form = page.getByRole('region', { name: 'Join a session' })
  await form.getByLabel('Session code').fill(new URL(link).searchParams.get('code'))
  await form.getByLabel('Your name').fill(name)
  await button(page, 'Join session').click()
  return page
}

// Anna announces a Five of a kind that the dice beat, and Bo Challenges it.
async function boLosesAChallenge (anna, bo) {
  await button(anna, 'Roll the dice').click()
  await anna.getByLabel('Hand', { exact: true }).selectOption('Five of a kind')
  await button(anna, 'Announce').click()
  await button(bo, 'Challenge').click()
}

test('an Observer is seated last with the lowest count once the Round is complete, and plays from the next one', async ({ browser, baseURL }) => {
  const { anna, bo, link } = await startGame(browser, baseURL, [FIVE_ACES, FIVE_ACES])
  const cleo = await joinByCode(browser, link, 'Cleo')
  await expect(cleo.getByText('Watching: Cleo (you)', { exact: true })).toBeVisible()

  await boLosesAChallenge(anna, bo)
  const seated = 'Cleo joins the game, last in play order, with 2 counters.'
  for (const page of [anna, bo]) {
    await expect(page.getByText(seated, { exact: true })).toBeVisible()
    await expect(readOut(page)).toContainText(seated)
  }
  const yours = 'You join the game, last in play order, with 2 counters.'
  await expect(cleo.getByText(yours, { exact: true })).toBeVisible()
  await expect(readOut(cleo)).toContainText(yours)
  await expect(readOut(cleo)).toContainText("Bo's turn.")
  for (const page of [anna, bo, cleo]) {
    await expect(counters(page)).toHaveCount(3)
    await expect(page.getByText(/^Watching:/)).toHaveCount(0)
  }
  await expect(counters(cleo).nth(2)).toHaveText(/^\s*Cleo \(you\)\s+2 counters\s*$/)
  await expect(counters(anna)).toHaveText([/Anna.*3 counters/, /Bo.*2 counters/, /Cleo.*2 counters/])
  await expect(cleo.getByText(/You are watching/)).toHaveCount(0)
  await expectEveryScreenGood(cleo)

  // Reloading, the counts are as they were, with no news of Counters lost.
  await cleo.reload()
  await expect(counters(cleo).nth(2)).toContainText('2 counters')
  await expect(readOut(cleo)).toContainText(yours)
  await expect(readOut(cleo)).not.toContainText('now has')

  // The next Round: Cleo answers Bo, and the line about joining is gone.
  await button(bo, 'Roll the dice').click()
  await expect(anna.getByText(seated)).toHaveCount(0)
  await bo.getByLabel('Hand', { exact: true }).selectOption('One pair')
  await button(bo, 'Announce').click()
  await expect(turnHeading(cleo)).toHaveText('Your turn')
  await button(cleo, 'Challenge').click()
  await expect(counters(anna)).toHaveText([/Anna.*3 counters/, /Bo.*2 counters/, /Cleo.*1 counter$/])
})

test('someone who joins once the winner is named is in the waiting list of the next Game at once', async ({ browser, baseURL }) => {
  const { anna, bo, link } = await startGame(browser, baseURL, [FIVE_ACES], { counters: 1 })
  await boLosesAChallenge(anna, bo)
  await expect(turnHeading(anna)).toHaveText('Anna wins the game')

  const cleo = await joinByCode(browser, link, 'Cleo')
  await expect(cleo.getByRole('heading', { name: 'Game over', level: 1 })).toBeFocused()
  await expect(cleo.getByText('You are in the waiting list for the next game.', { exact: true })).toBeVisible()
  await expect(cleo.getByText('The host can start another game.', { exact: true })).toBeVisible()
  await expect(counters(cleo)).toHaveCount(2)
  await expect(cleo.getByText('Next game: Cleo (you)', { exact: true })).toBeVisible()
  // Not on the scoreboard until then.
  await expect(cleo.getByRole('table', { name: 'Scoreboard' }).getByRole('row')).toHaveCount(3)
  for (const page of [anna, bo]) {
    await expect(page.getByText('Next game: Cleo', { exact: true })).toBeVisible()
    await expect(readOut(page)).toHaveText('Cleo joins the next game.')
  }
  await expectEveryScreenGood(cleo, anna)

  await button(anna, 'Play again').click()
  for (const page of [anna, bo, cleo]) {
    await expect(waitingList(page)).toHaveCount(3)
    await expect(waitingList(page).nth(2)).toContainText('Cleo')
  }
})

test('the "Next game" line marks the Host once the role passes to a player of the next Game', async ({ browser, baseURL }) => {
  const { anna, bo, link } = await startGame(browser, baseURL, [FIVE_ACES], { counters: 1 })
  await boLosesAChallenge(anna, bo)
  await expect(turnHeading(anna)).toHaveText('Anna wins the game')
  const cleo = await joinByCode(browser, link, 'Cleo')
  await expect(cleo.getByText('Next game: Cleo (you)', { exact: true })).toBeVisible()
  const dilan = await joinByCode(browser, link, 'Dilan')

  // While the Host is in the play order, the line marks nobody as Host.
  await expect(anna.getByText('Next game: Cleo, Dilan', { exact: true })).toBeVisible()
  await expect(cleo.getByText('Next game: Cleo (you), Dilan', { exact: true })).toBeVisible()

  // The players of the finished Game leave, and the role passes to Cleo.
  await bo.close()
  await anna.close()
  await expect(button(cleo, 'Play again')).toBeVisible()
  await expect(cleo.getByText('Next game: Cleo (you) (Host), Dilan', { exact: true })).toBeVisible()
  await expect(dilan.getByText('Next game: Cleo (Host), Dilan (you)', { exact: true })).toBeVisible()
  await expectEveryScreenGood(cleo, dilan)

  // Dilan leaves too: "(Host)" stays right after the name and "(you)", before "(disconnected)".
  await dilan.close()
  await expect(cleo.getByText('Next game: Cleo (you) (Host), Dilan (disconnected)', { exact: true })).toBeVisible()
})

test('an Observer at the last Challenge hears that they are in the waiting list of the next Game', async ({ browser, baseURL }) => {
  const { anna, bo, link } = await startGame(browser, baseURL, [FIVE_ACES], { counters: 1 })
  const cleo = await joinByCode(browser, link, 'Cleo')
  await expect(cleo.getByText('Watching: Cleo (you)', { exact: true })).toBeVisible()

  await boLosesAChallenge(anna, bo)
  const yours = 'You are in the waiting list for the next game.'
  await expect(cleo.getByText(yours, { exact: true })).toBeVisible()
  await expect(readOut(cleo)).toContainText('Anna wins the game')
  await expect(readOut(cleo)).toContainText(yours)
  for (const page of [anna, bo]) await expect(readOut(page)).toContainText('Cleo joins the next game.')

  // Reloading, it is on the screen but no longer news.
  await cleo.reload()
  await expect(cleo.getByText(yours, { exact: true })).toBeVisible()
  await expect(readOut(cleo)).not.toContainText(yours)
})

test('a removed player who watches is seated again under their name, next to the line of their removed seat', async ({ browser, baseURL }) => {
  const { anna, phones: [, bo, cleo], link } = await startGame(browser, baseURL, [FIVE_ACES, FIVE_ACES], { names: ['Anna', 'Bo', 'Cleo'] })
  await button(anna, 'Roll the dice').click()
  await anna.getByLabel('Hand', { exact: true }).selectOption('One pair')
  await button(anna, 'Announce').click()
  // Bo leaves on his Turn, so removing him cancels the Round.
  const context = bo.context()
  await bo.close()
  await button(anna, 'Remove Bo').click()
  await expect(counters(anna).nth(1)).toContainText('Removed')
  const again = await context.newPage()
  await again.goto(link)
  await expect(again.getByText('Watching: Bo (you)', { exact: true })).toBeVisible()

  // Cleo starts after the cancelled Round, and Anna loses her Challenge.
  await button(cleo, 'Roll the dice').click()
  await cleo.getByLabel('Hand', { exact: true }).selectOption('Five of a kind')
  await button(cleo, 'Announce').click()
  await button(anna, 'Challenge').click()

  await expect(again.getByText('You join the game, last in play order, with 2 counters.', { exact: true })).toBeVisible()
  await expect(counters(again)).toHaveText([/Anna.*2 counters/, /Bo.*Out.*Removed.*0 counters/, /Cleo.*3 counters/, /Bo \(you\).*2 counters/])
  for (const page of [anna, cleo]) {
    await expect(page.getByText('Bo joins the game, last in play order, with 2 counters.', { exact: true })).toBeVisible()
    await expect(counters(page).nth(3)).toHaveText(/^\s*Bo\s+2 counters\s*$/)
  }
  await expectEveryScreenGood(again, anna)

  // The Host can remove the Bo who is seated now, once away. The news names them once.
  await again.close()
  await expect(counters(anna).nth(3)).toContainText('Disconnected')
  await expect(readOut(anna)).toHaveText('Bo is disconnected.')
  await button(anna, 'Remove Bo').click()
  await expect(counters(anna).nth(3)).toContainText('Removed')
  await expect(readOut(anna)).toHaveText('Bo was removed from the game.')
})

test('a newcomer can take the seat of a player removed since they were seated, and is last in play order', async ({ browser, baseURL }) => {
  const { anna, bo, link } = await startGame(browser, baseURL, [FIVE_ACES, FIVE_ACES, FIVE_ACES])
  const cleo = await joinByCode(browser, link, 'Cleo')
  const dilan = await joinByCode(browser, link, 'Dilan')
  await boLosesAChallenge(anna, bo)
  await expect(counters(anna)).toHaveText([/Anna/, /Bo/, /Cleo/, /Dilan/])

  // Cleo leaves before her Turn and is removed. Eve watches, and is seated when Dilan loses
  // his Challenge: last in play order, where Cleo's line was.
  await cleo.close()
  await button(anna, 'Remove Cleo').click()
  await expect(counters(anna).nth(2)).toContainText('Removed')
  const eve = await joinByCode(browser, link, 'Eve')
  await expect(eve.getByText('Watching: Eve (you)', { exact: true })).toBeVisible()
  await button(bo, 'Roll the dice').click()
  await bo.getByLabel('Hand', { exact: true }).selectOption('Five of a kind')
  await button(bo, 'Announce').click()
  await button(dilan, 'Challenge').click()

  const seated = 'Eve joins the game, last in play order, with 1 counter.'
  for (const page of [anna, bo, dilan]) {
    await expect(page.getByText(seated, { exact: true })).toBeVisible()
    await expect(counters(page)).toHaveText([/Anna.*3 counters/, /Bo.*2 counters/, /Dilan.*1 counter$/, /Eve.*1 counter$/])
    await expect(readOut(page)).not.toContainText('no longer in the session')
  }
  await expect(counters(eve).nth(3)).toHaveText(/^\s*Eve \(you\)\s+1 counter\s*$/)
  await expectEveryScreenGood(eve)

  // Dilan starts, and Eve answers him.
  await button(dilan, 'Roll the dice').click()
  await dilan.getByLabel('Hand', { exact: true }).selectOption('One pair')
  await button(dilan, 'Announce').click()
  await expect(turnHeading(eve)).toHaveText('Your turn')
})

test('the scoreboard follows play order once a newcomer has taken the seat of a removed player', async ({ browser, baseURL }) => {
  const { anna, bo, phones: [,, fay], link } = await startGame(browser, baseURL, Array(4).fill(FIVE_ACES), { counters: 1, names: ['Anna', 'Bo', 'Fay'] })
  const cleo = await joinByCode(browser, link, 'Cleo')
  const dilan = await joinByCode(browser, link, 'Dilan')
  // Bo is out, and Cleo and Dilan are seated. Cleo leaves and the Host removes her.
  await boLosesAChallenge(anna, bo)
  await expect(counters(anna)).toHaveText([/Anna/, /Bo/, /Fay/, /Cleo/, /Dilan/])
  await cleo.close()
  await button(anna, 'Remove Cleo').click()
  await expect(counters(anna).nth(3)).toContainText('Removed')

  // Eve takes Cleo's seat when Anna loses a Challenge to Dilan: last in play order.
  const eve = await joinByCode(browser, link, 'Eve')
  await expect(eve.getByText('Watching: Eve (you)', { exact: true })).toBeVisible()
  const announce = async (page, hand) => {
    await page.getByLabel('Hand', { exact: true }).selectOption(hand)
    await button(page, 'Announce').click()
  }
  await button(fay, 'Roll the dice').click()
  await announce(fay, 'One pair')
  await button(dilan, 'Accept').click()
  await announce(dilan, 'Five of a kind')
  await button(anna, 'Challenge').click()
  await expect(counters(eve)).toHaveText([/Anna/, /Bo/, /Fay/, /Dilan/, /Eve/])

  // Dilan, then Fay, lose a Challenge, and Eve wins.
  await button(fay, 'Roll the dice').click()
  await announce(fay, 'One pair')
  await button(dilan, 'Challenge').click()
  await button(eve, 'Roll the dice').click()
  await announce(eve, 'One pair')
  await button(fay, 'Challenge').click()

  for (const page of [anna, bo, fay, dilan, eve]) {
    await expect(page.getByRole('table', { name: 'Scoreboard' }).getByRole('rowheader')).toHaveText(['Anna', 'Bo', 'Fay', 'Dilan', 'Eve'])
  }
})

test('a newly seated player whose removal ends the Game is said to join before being removed', async ({ browser, baseURL }) => {
  const { anna, phones: [, bo, dee], link } = await startGame(browser, baseURL, [FIVE_ACES], { counters: 1, names: ['Anna', 'Bo', 'Dee'] })
  const cleo = await joinByCode(browser, link, 'Cleo')
  await expect(cleo.getByText('Watching: Cleo (you)', { exact: true })).toBeVisible()
  // Bo takes Anna's One pair and announces a Five of a kind that the dice beat. Dee loses
  // his Challenge and is out, so Cleo, seated after him, starts the next Round.
  await button(anna, 'Roll the dice').click()
  await anna.getByLabel('Hand', { exact: true }).selectOption('One pair')
  await button(anna, 'Announce').click()
  await button(bo, 'Accept').click()
  await bo.getByLabel('Hand', { exact: true }).selectOption('Five of a kind')
  await button(bo, 'Announce').click()
  await button(dee, 'Challenge').click()
  const joins = 'Cleo joins the game, last in play order, with 1 counter.'
  await expect(anna.getByText(joins, { exact: true })).toBeVisible()
  await expect(turnHeading(cleo)).toHaveText('Your turn')

  // Bo and then Cleo leave, and the Host removes them. Removing Cleo cancels the Round and
  // leaves Anna as the last player with Counters.
  await bo.close()
  await button(anna, 'Remove Bo').click()
  await expect(counters(anna).nth(1)).toContainText('Removed')
  await cleo.close()
  await button(anna, 'Remove Cleo').click()
  const removed = 'Cleo was removed from the game. The round is cancelled, and nobody loses a counter for it.'
  for (const page of [anna, dee]) {
    await expect(turnHeading(page)).toHaveText('Anna wins the game')
    const texts = await page.getByRole('main').getByRole('paragraph').allTextContents()
    expect(texts.filter(text => text === joins || text === removed)).toEqual([joins, removed])
    // After the result of Dee's Challenge, still on the screen.
    await expect(readOut(page)).toContainText(`Dee has no counters left and is out of the game. ${joins} ${removed} Anna wins the game.`)
  }
  await expectEveryScreenGood(anna)
})

test('an Observer seated when a removal cancels the Round is said to join after that removal', async ({ browser, baseURL }) => {
  const { anna, phones: [, bo, dee], link } = await startGame(browser, baseURL, [FIVE_ACES], { counters: 2, names: ['Anna', 'Bo', 'Dee'] })
  await button(anna, 'Roll the dice').click()
  await anna.getByLabel('Hand', { exact: true }).selectOption('One pair')
  await button(anna, 'Announce').click()
  const cleo = await joinByCode(browser, link, 'Cleo')
  await expect(cleo.getByText('Watching: Cleo (you)', { exact: true })).toBeVisible()
  // Bo leaves on his Turn. Removing him cancels the Round, and then Cleo is seated.
  await bo.close()
  await button(anna, 'Remove Bo').click()
  const removed = 'Bo was removed from the game. The round is cancelled, and nobody loses a counter for it.'
  const joins = 'Cleo joins the game, last in play order, with 2 counters.'
  for (const page of [anna, dee]) {
    await expect(page.getByText(joins, { exact: true })).toBeVisible()
    const texts = await page.getByRole('main').getByRole('paragraph').allTextContents()
    expect(texts.filter(text => text === joins || text === removed)).toEqual([removed, joins])
    await expect(readOut(page)).toHaveText(`${removed} ${joins} ${page === dee ? 'Your turn. Roll the dice.' : "Dee's turn."}`)
  }
})
