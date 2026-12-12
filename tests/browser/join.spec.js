import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

async function expectAccessible (page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze()
  expect(violations).toEqual([])
}

async function expectFitsScreen (page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
}

// Each player is a separate phone, with its own browser context.
async function openPhone (browser, url = '/') {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto(url)
  return page
}

function waitingList (page) {
  return page.getByRole('list', { name: 'Players' }).getByRole('listitem')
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

test('a link to a Session that does not exist explains why and lets the player type another code', async ({ browser }) => {
  const anna = await openPhone(browser)
  const startForm = anna.getByRole('region', { name: 'Start a new session' })
  await startForm.getByLabel('Your name').fill('Anna')
  await startForm.getByRole('button', { name: 'Create session' }).click()
  const link = await anna.getByLabel('Link to share').inputValue()
  const code = new URL(link).searchParams.get('code')

  const bo = await openPhone(browser, '/?code=IIIII')
  await bo.getByLabel('Your name').fill('Bo')
  await bo.getByRole('button', { name: 'Join session' }).click()

  const joinForm = bo.getByRole('region', { name: 'Join a session' })
  const codeField = joinForm.getByLabel('Session code')
  const message = 'There is no session with the code IIIII. Check the code and try again.'
  await expect(codeField).toHaveAccessibleDescription(message)
  await expect(codeField).toBeFocused()
  await expect(codeField).toHaveValue('IIIII')
  await expect(bo.getByRole('alert')).toHaveText(message)
  await expect(joinForm.getByLabel('Your name')).toHaveValue('Bo')
  await expectAccessible(bo)
  await expectFitsScreen(bo)

  await codeField.fill(code)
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
})
