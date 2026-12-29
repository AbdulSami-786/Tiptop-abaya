import { expect, test, type Page } from '@playwright/test'

// connect.facebook.net is unreachable here (playwright.config.ts), so every call stays readable in the pixel's own queue.
type Call = [string, string, Record<string, unknown>?, { eventID?: string }?]
const calls = (page: Page) =>
  page.evaluate(() => (window as unknown as { fbq?: { queue: Call[] } }).fbq?.queue ?? []) as Promise<Call[]>
const events = async (page: Page) => (await calls(page)).filter((c) => c[0] === 'track').map((c) => c[1])
const last = async (page: Page, name: string) => (await calls(page)).filter((c) => c[1] === name).at(-1)!

async function fillKarachi(page: Page) {
  await page.getByLabel('Full name').fill('TEST Khan')
  await page.getByLabel('Mobile number').fill('0312 3456789')
  await page.getByLabel('City', { exact: true }).selectOption('Karachi')
  await page.getByLabel('Full address').fill('House 12, Street 4, Gulshan')
}
async function openProductAndAdd(page: Page, query = '') {
  await page.goto(`/products/classic-abaya-001${query}`)
  await page.getByRole('radiogroup', { name: 'Size' }).locator('[role=radio]:not([disabled])').first().click()
  await page.getByRole('button', { name: 'Add to cart' }).first().click()
  await page
    .getByRole('dialog', { name: /Your cart/ })
    .getByRole('link', { name: 'Checkout' })
    .click()
  await expect(page.getByRole('heading', { name: 'Checkout' })).toBeVisible()
}

test('from an ad to a purchase: every event once, in order, with the catalogue ID', async ({ page }) => {
  await openProductAndAdd(page, '?utm_source=facebook&utm_campaign=TEST&fbclid=abc')
  await expect
    .poll(() => events(page))
    .toEqual(['PageView', 'ViewContent', 'AddToCart', 'PageView', 'InitiateCheckout'])

  // an incomplete form reports nothing
  await page.getByRole('button', { name: /Place order/ }).click()
  await expect(page.getByText('Please enter your full name')).toBeVisible()
  expect(await events(page)).toHaveLength(5)

  await fillKarachi(page)
  await page.getByRole('button', { name: /Place order/ }).click()
  await expect(page).toHaveURL(/\/order\/TT-/)
  await expect(page.getByRole('heading', { name: /Thank you/ })).toBeVisible()
  await expect
    .poll(() => events(page))
    .toEqual([
      'PageView',
      'ViewContent',
      'AddToCart',
      'PageView',
      'InitiateCheckout',
      'AddPaymentInfo',
      'Purchase',
      'PageView',
    ])

  for (const name of ['ViewContent', 'AddToCart', 'InitiateCheckout', 'AddPaymentInfo', 'Purchase']) {
    expect((await last(page, name))[2]).toMatchObject({
      content_ids: ['TT-ABY-001'],
      content_type: 'product',
      currency: 'PKR',
      num_items: 1,
    })
  }
  const orderId = page.url().split('/').pop()!
  expect((await last(page, 'Purchase'))[3]).toEqual({ eventID: `order-${orderId}` })
  // each event has an id of its own, so Meta can match its server copy
  const ids = (await calls(page)).filter((c) => c[0] === 'track').map((c) => c[3]?.eventID)
  expect(ids.every(Boolean)).toBe(true)
  expect(new Set(ids).size).toBe(8)
  expect((await calls(page)).filter((c) => c[0] === 'init')).toHaveLength(1)
  await expect(page.locator('script[src*="fbevents.js"]')).toHaveCount(1)

  // opening the confirmation again is not a second purchase
  await page.reload()
  await expect(page.getByRole('heading', { name: /Thank you/ })).toBeVisible()
  await expect.poll(() => events(page)).toEqual(['PageView'])
})

test('a failed order shows an error and is not a purchase', async ({ page }) => {
  await openProductAndAdd(page)
  await fillKarachi(page)
  await page.evaluate(() => {
    ;(window as unknown as { __failOrder: boolean }).__failOrder = true
  })
  await page.getByRole('button', { name: /Place order/ }).click()
  await expect(page.locator('form').getByRole('alert')).toContainText('Simulated failure')
  await expect(page).toHaveURL(/\/checkout$/)
  expect(await events(page)).not.toContain('Purchase')
})

test('search reports the words once', async ({ page }) => {
  await page.goto('/search?q=black')
  await expect(page.getByRole('heading', { name: /Results for/ })).toBeVisible()
  await expect.poll(() => events(page)).toEqual(['PageView', 'Search'])
  expect((await last(page, 'Search'))[2]).toMatchObject({ search_string: 'black', content_type: 'product' })
})
