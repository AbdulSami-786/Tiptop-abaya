import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'

const SCREENSHOT = join(process.cwd(), 'public/brand/logo-black.png') // any real PNG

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
  await expect(page.getByText('Free Delivery in Karachi. No advance payment needed.')).toBeVisible()
  await expect(page.getByRole('heading', { name: /advance payment required/ })).toBeHidden()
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
  test(`${city}: the Rs 500 advance and screenshot are required (simulated API)`, async ({ page }) => {
    await openFirstProductFromHome(page)
    const drawer = await addToCartWithSize(page)
    await drawer.getByRole('link', { name: 'Checkout' }).click()
    await page.getByLabel('Full name').fill('Ayesha Khan')
    await page.getByLabel('Mobile number').fill('0312 3456789')
    await page.getByLabel('Full address').fill('House 12, Street 4, Main Road')

    // the advance follows the city
    const citySelect = page.getByLabel('City', { exact: true })
    const advance = page.getByRole('region', { name: /Rs 500 advance payment required/ })
    await citySelect.selectOption('Karachi')
    await expect(advance).toBeHidden()
    await citySelect.selectOption(city)
    await expect(advance).toBeVisible()
    await expect(page.getByText('Remaining on delivery')).toBeVisible()
    await expect(page.getByText('Rs 299', { exact: true }).filter({ visible: true }).first()).toBeVisible()
    await citySelect.selectOption('Karachi')
    await expect(advance).toBeHidden()
    await expect(page.getByText('Rs 299', { exact: true }).filter({ visible: true })).toHaveCount(0)
    await expect(page.getByText('Remaining on delivery')).toBeHidden()
    await citySelect.selectOption(city)
    await expect(advance).toContainText('Meezan Bank')
    await expect(advance).toContainText('01280114183643')
    await expect(advance).toContainText('TIPTOP ABAYA HOUSE')
    await expect(advance).toContainText('Why is a Rs. 500 advance payment required?')
    await advance.getByRole('button', { name: 'Copy account number' }).click()
    await expect(advance.getByRole('button', { name: 'Copied' })).toBeVisible()

    // blocked without the screenshot, then without the confirmation
    const submit = page.getByRole('button', { name: /Place order/ })
    await submit.click()
    await expect(page.getByText('Please upload your Rs 500 payment screenshot')).toBeVisible()
    await expect(page).toHaveURL(/\/checkout$/)
    const upload = page.getByLabel('Upload payment screenshot')
    await upload.setInputFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') })
    await expect(page.getByText('Please upload a JPG, JPEG or PNG picture.')).toBeVisible()
    await upload.setInputFiles(SCREENSHOT)
    await expect(page.getByAltText('Your payment screenshot')).toBeVisible()
    await submit.click()
    await expect(page.getByText('Please confirm that you have transferred Rs 500')).toBeVisible()
    await expect(page).toHaveURL(/\/checkout$/)

    await page.getByLabel(/I confirm that I have transferred/).check()
    await submit.click()
    await expect(page).toHaveURL(/\/order\/TT-/)
    await expect(page.getByText('Advance Payment Pending Verification')).toBeVisible()
    await expect(page.getByText('Remaining on delivery')).toBeVisible()
  })
}

test('unknown pages show the 404 page', async ({ page }) => {
  await page.goto('/this-page-does-not-exist')
  await expect(page.getByRole('heading', { name: 'We could not find that page' })).toBeVisible()
})
