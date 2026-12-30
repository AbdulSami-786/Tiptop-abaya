import { expect, test, type Page } from '@playwright/test'

/** Opens the first product in "New arrivals" from the home page. */
async function openFirstProductFromHome(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeAttached()
  await expect(page.getByRole('region', { name: 'Featured collections' })).toBeVisible()
  const card = page.locator('section[aria-labelledby="new-title"] a[href^="/products/"]').first()
  await card.scrollIntoViewIfNeeded()
  await card.click()
  await expect(page).toHaveURL(/\/products\//)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

async function addToCartWithSize(page: Page) {
  const addButton = page.getByRole('button', { name: 'Add to cart' }).first()

  // a size must be chosen first
  await addButton.click()
  await expect(page.getByText('Please select a size')).toBeVisible()

  await page.getByRole('radiogroup', { name: 'Size' }).locator('[role=radio]:not([disabled])').first().click()
  await expect(page.getByText('Please select a size')).toBeHidden()

  await addButton.click()
  const drawer = page.getByRole('dialog', { name: /Your cart \(1\)/ })
  await expect(drawer).toBeVisible()
  return drawer
}

test('home → product → add to cart → checkout shows validation errors', async ({ page }) => {
  await openFirstProductFromHome(page)
  const drawer = await addToCartWithSize(page)

  await drawer.getByRole('link', { name: 'Checkout' }).click()
  await expect(page).toHaveURL(/\/checkout$/)
  await expect(page.getByRole('heading', { name: 'Checkout' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Order summary' })).toBeVisible()

  // an empty form is rejected, field by field
  await page.getByRole('button', { name: /Place order/ }).click()
  await expect(page.getByText('Please enter your full name')).toBeVisible()
  await expect(page.getByText('Please enter your mobile number')).toBeVisible()
  await expect(page.getByText('Please select your city')).toBeVisible()
  await expect(page.getByText(/Please enter your full delivery address/)).toBeVisible()
  await expect(page).toHaveURL(/\/checkout$/) // still here: nothing was sent

  // a landline-style number is rejected with a helpful message
  await page.getByLabel('Mobile number').fill('02112345678')
  await page.getByRole('button', { name: /Place order/ }).click()
  await expect(page.getByText(/Enter a Pakistani mobile number/)).toBeVisible()
})

test('a valid order reaches the thank-you page and empties the cart (simulated API)', async ({ page }) => {
  await openFirstProductFromHome(page)
  const drawer = await addToCartWithSize(page)
  await drawer.getByRole('link', { name: 'Checkout' }).click()

  await page.getByLabel('Full name').fill('Ayesha Khan')
  await page.getByLabel('Mobile number').fill('0312 3456789')
  await page.getByLabel('City', { exact: true }).selectOption('Karachi')
  await expect(page.locator('form').getByText('Free Delivery in Karachi')).toBeVisible()
  await page.getByLabel('Full address').fill('House 12, Street 4, Gulshan')
  await page.getByRole('button', { name: /Place order/ }).click()

  await expect(page).toHaveURL(/\/order\/TT-/)
  await expect(page.getByRole('heading', { name: /Thank you, Ayesha/ })).toBeVisible()
  await expect(page.getByText(/^TT-\d{6}-/)).toBeVisible()

  // the cart is empty afterwards
  await page.goto('/cart')
  await expect(page.getByRole('heading', { name: 'Your cart is empty' })).toBeVisible()
})

for (const city of ['Hyderabad', 'Lahore']) {
  test(`${city}: Cash on Delivery with no advance, delivery Rs 300 (simulated API)`, async ({ page }) => {
    await openFirstProductFromHome(page)
    const drawer = await addToCartWithSize(page)
    await drawer.getByRole('link', { name: 'Checkout' }).click()
    await page.getByLabel('Full name').fill('Ayesha Khan')
    await page.getByLabel('Mobile number').fill('0312 3456789')
    await page.getByLabel('Full address').fill('House 12, Street 4, Main Road')

    // the delivery charge follows the city
    const citySelect = page.getByLabel('City', { exact: true })
    const fee = page.getByText('Rs 300', { exact: true }).filter({ visible: true })
    await citySelect.selectOption('Karachi')
    await expect(fee).toHaveCount(0)
    await citySelect.selectOption(city)
    await expect(fee.first()).toBeVisible()
    await expect(page.locator('form').filter({ hasText: 'Payment' })).not.toContainText(/advance|Meezan/i)

    await page.getByRole('button', { name: /Place order/ }).click()
    await expect(page).toHaveURL(/\/order\/TT-/)
  })
}

test('unknown pages show the 404 page', async ({ page }) => {
  await page.goto('/this-page-does-not-exist')
  await expect(page.getByRole('heading', { name: 'We could not find that page' })).toBeVisible()
})
