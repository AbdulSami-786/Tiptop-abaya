import { expect, test } from '@playwright/test'

// All of this runs against the simulated API (see playwright.config.ts): no real Sheet is touched.

test('a guest who opens the chat is asked to log in or sign up', async ({ page }) => {
  await page.goto('/')
  await page.locator('button[aria-label="Chat with us"]').click()
  const chat = page.getByRole('dialog', { name: 'Chat with us' })
  await expect(chat.getByText(/log in or create an account to chat/i)).toBeVisible()
  await chat.getByRole('link', { name: 'Create an account' }).click()
  await expect(page).toHaveURL(/\/signup\?next=/)
  await expect(page.getByRole('heading', { name: 'Create an account' })).toBeVisible()
})

test('sign up → edit profile → chat → log out → log back in', async ({ page }) => {
  await page.goto('/signup')

  // bad input is rejected before anything is sent
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByText('Please enter your name')).toBeVisible()
  await expect(page.getByText('Please enter your email')).toBeVisible()
  await page.locator('#main').getByLabel('Full name').fill('Ayesha Khan')
  await page.locator('#main').getByLabel('Email').fill('ayesha@example.com')
  await page.locator('#main').getByLabel('Password').fill('short')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByText(/at least 8 characters/).first()).toBeVisible()

  await page.locator('#main').getByLabel('Password').fill('correct-horse')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page).toHaveURL(/\/account$/)
  await expect(page.getByRole('heading', { name: 'My account' })).toBeVisible()
  await expect(page.getByText('Hello, Ayesha.')).toBeVisible()
  await expect(page.getByText('You have not placed an order yet.')).toBeVisible()

  // profile
  await page.locator('#main').getByLabel('Mobile number').fill('0312 3456789')
  await page.locator('#main').getByLabel('City').selectOption('Lahore')
  await page.locator('#main').getByLabel('Delivery address').fill('House 12, Street 4, Gulberg III')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  await page.reload()
  await expect(page.locator('#main').getByLabel('Delivery address')).toHaveValue(
    'House 12, Street 4, Gulberg III',
  )

  // chat: the message and the (simulated) reply both show
  await page.locator('button[aria-label="Chat with us"]').first().click()
  const chat = page.getByRole('dialog', { name: 'Chat with us' })
  await chat.getByLabel('Your message').fill('Is the black abaya available in size 56?')
  await chat.getByRole('button', { name: 'Send message' }).click()
  await expect(chat.getByText('Is the black abaya available in size 56?')).toBeVisible()
  await expect(chat.getByText(/Thanks for your message/)).toBeVisible({ timeout: 15_000 })
  await chat.getByRole('button', { name: 'Close chat' }).click()

  // log out, then log in again with a wrong and then the right password
  await page.getByRole('button', { name: 'Log out' }).click()
  await page.goto('/login')
  await page.locator('#main').getByLabel('Email').fill('ayesha@example.com')
  await page.locator('#main').getByLabel('Password').fill('wrong-password')
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page.locator('#main').getByRole('alert')).toContainText('Incorrect email or password')
  await page.locator('#main').getByLabel('Password').fill('correct-horse')
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page).toHaveURL(/\/account$/)
})

test('a logged-in customer gets their details filled in at checkout and the order shows in My orders', async ({
  page,
}) => {
  await page.goto('/signup?next=/account')
  await page.locator('#main').getByLabel('Full name').fill('Sana Ali')
  await page.locator('#main').getByLabel('Email').fill('sana@example.com')
  await page.locator('#main').getByLabel('Password').fill('correct-horse')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page).toHaveURL(/\/account$/)
  await page.locator('#main').getByLabel('City').selectOption('Karachi')
  await page.locator('#main').getByLabel('Delivery address').fill('Flat 4, Block 7, Clifton')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()

  await page.goto('/collections/all')
  // the listing swaps in its interactive version right after load; retry if the first click lands during the swap
  await expect(async () => {
    await page.locator('a[href^="/products/"]').first().click()
    await expect(page).toHaveURL(/\/products\//, { timeout: 4_000 })
  }).toPass({ timeout: 25_000 })
  await page.getByRole('radiogroup', { name: 'Size' }).locator('[role=radio]:not([disabled])').first().click()
  await page.getByRole('button', { name: 'Add to cart' }).first().click()
  await page
    .getByRole('dialog', { name: /Your cart/ })
    .getByRole('link', { name: 'Checkout' })
    .click()

  await expect(page.locator('#main').getByLabel('Full name')).toHaveValue('Sana Ali')
  await expect(page.locator('#main').getByLabel('Email')).toHaveValue('sana@example.com')
  await expect(page.locator('#main').getByLabel('Full address')).toHaveValue('Flat 4, Block 7, Clifton')
  await page.locator('#main').getByLabel('Mobile number').fill('0312 3456789')
  await page.getByRole('button', { name: /Place order/ }).click()
  await expect(page).toHaveURL(/\/order\/TT-/)

  await page.goto('/account')
  await expect(page.getByText(/^TT-\d{6}-/)).toBeVisible()
})

test('there is no WhatsApp ordering anywhere', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText(/whatsapp/i)).toHaveCount(0)
  await page.goto('/collections/all')
  await page.locator('a[href^="/products/"]').first().click()
  await expect(page.getByText(/whatsapp/i)).toHaveCount(0)
})

test('account pages need a login', async ({ page }) => {
  await page.goto('/account')
  await expect(page).toHaveURL(/\/login\?next=/)
})
