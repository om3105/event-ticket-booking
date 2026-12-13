import { test, expect } from '@playwright/test'

async function authenticate(page, email, register = false) {
  await page.goto('/')
  if (register) await page.getByRole('button', { name: 'Create account' }).click()
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password', { exact: true }).fill('Browser-test-only')
  await page.locator('form').getByRole('button', { name: register ? 'Create account' : 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Upcoming events' })).toBeVisible()
}

test('register, filter, book two tickets, restore session, cancel and sign out', async ({ page }) => {
  await authenticate(page, 'listener@example.test', true)
  await expect(page.getByRole('link', { name: 'Manage events' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Sold out' }).first()).toBeDisabled()
  await page.getByRole('searchbox').fill('Clay')
  const event = page.getByRole('article').filter({ hasText: 'Clay & Coffee' })
  await expect(page.getByRole('article')).toHaveCount(1)
  await event.getByRole('button', { name: 'Book' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Add ticket' }).click()
  await expect(dialog).toContainText('₹1,798')
  await dialog.getByRole('button', { name: 'Confirm booking' }).click()
  await expect(page.getByText('Booking confirmed', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'View my bookings' }).click()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Clay & Coffee' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel booking' }).click()
  await dialog.getByRole('button', { name: 'Confirm cancellation' }).click()
  await expect(page.getByText('Cancelled', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cancel booking' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Account menu' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
})

test('mobile customer can filter by venue and price, then clear an empty result', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await authenticate(page, 'mobile@example.test', true)
  await page.getByRole('button', { name: 'Filters' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Venue').fill('Pune')
  await dialog.getByLabel('Maximum price').fill('0')
  await dialog.getByRole('button', { name: 'Apply filters' }).click()
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByRole('article')).toContainText('Design Assembly')
  await page.getByRole('searchbox').fill('impossible')
  await expect(page.getByText('No matching events')).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters' }).first().click()
  await expect(page.getByRole('article')).toHaveCount(8)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('admin creates, edits, adds seats and deletes an event', async ({ page }) => {
  await authenticate(page, 'admin@example.test')
  await page.getByRole('link', { name: 'Manage events' }).click()
  await page.getByRole('button', { name: 'Create event' }).click()
  const dialog = page.getByRole('dialog')
  const values = {
    name: 'Open Mic', code: 'MIC', category: 'Comedy', venue: 'The Studio',
    start: '2099-05-11T19:00', price: '125.50', seats: '12',
  }
  for (const [field, value] of Object.entries(values)) {
    await dialog.locator('input[name=' + field + ']').fill(value)
  }
  await dialog.getByRole('button', { name: 'Create event' }).click()
  await page.getByRole('button', { name: 'Edit Open Mic' }).click()
  await dialog.getByLabel('Event name').fill('Open Stage')
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await page.getByRole('button', { name: 'Add seats to Open Stage' }).click()
  await dialog.getByLabel('Seats to add').fill('3')
  await dialog.getByRole('button', { name: 'Add seats' }).click()
  await expect(page.getByText('15 of 15 available')).toBeVisible()
  await page.getByRole('button', { name: 'Delete Open Stage' }).click()
  await dialog.getByRole('button', { name: 'Delete event' }).click()
  await expect(page.getByText('Event deleted.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Open Stage' })).toHaveCount(0)
})

test('a price change during checkout requires a fresh confirmation', async ({ page }) => {
  await authenticate(page, 'checkout@example.test', true)
  const card = page.getByRole('article').filter({ hasText: 'Laugh Lines' })
  await card.getByRole('button', { name: 'Book' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('₹499')
  const login = await page.request.post('/api/auth/login', {
    data: { email: 'admin@example.test', password: 'Browser-test-only' },
  })
  const headers = { Authorization: 'Bearer ' + (await login.json()).access_token }
  const events = await page.request.get('/api/events/search?name=Laugh', { headers })
  const [show] = await events.json()
  const edit = await page.request.put('/api/events/' + show.id, { headers, data: { price_paise: 65000 } })
  expect(edit.ok()).toBeTruthy()
  await dialog.getByRole('button', { name: 'Confirm booking' }).click()
  await expect(dialog.getByRole('alert')).toContainText(/price/i)
  await expect(dialog).toContainText('₹650')
  await dialog.getByRole('button', { name: 'Confirm booking' }).click()
  await expect(dialog).toContainText('Booking confirmed')
  await expect(dialog).toContainText('₹650')
})

test('a lost booking response directs the buyer to verify the reservation', async ({ page }) => {
  await authenticate(page, 'interrupted@example.test', true)
  await page.getByRole('button', { name: 'Book tickets' }).click()
  await page.route('**/api/events/*/book', async route => {
    const response = await route.fetch()
    expect(response.status()).toBe(201)
    await route.abort()
  })
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Confirm booking' }).click()
  await expect(dialog.getByRole('alert')).toContainText('My bookings')
  await expect(dialog.getByRole('button', { name: 'Confirm booking' })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'View my bookings' }).click()
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByText('Confirmed', { exact: true })).toBeVisible()
})

test('a failed refresh after a booking conflict retries only the event lookup', async ({ page }) => {
  await authenticate(page, 'refresh@example.test', true)
  await page.getByRole('button', { name: 'Book tickets' }).click()
  const dialog = page.getByRole('dialog')
  await page.route('**/api/events/*/book', route => route.fulfill({
    status: 409, json: { detail: 'Not enough seats available' },
  }), { times: 1 })
  await page.route('**/api/events', route => route.abort(), { times: 1 })
  await dialog.getByRole('button', { name: 'Confirm booking' }).click()
  await dialog.getByRole('button', { name: 'Refresh availability' }).click({ timeout: 3500 })
  await expect(dialog.getByRole('button', { name: 'Confirm booking' })).toBeEnabled()
  await expect(dialog.getByText('Booking confirmed')).toHaveCount(0)
})

test('a failed background fetch keeps unsaved admin edits intact', async ({ page }) => {
  await authenticate(page, 'admin@example.test')
  await page.getByRole('link', { name: 'Manage events' }).click()
  await page.getByRole('button', { name: 'Edit Neon Nights' }).click()
  const input = page.getByLabel('Event name')
  await input.fill('Neon Nights Live')
  await page.route('**/api/events', route => route.abort(), { times: 1 })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.locator('main [role=alert]')).toContainText('refresh')
  await expect(input).toHaveValue('Neon Nights Live')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.locator('main [role=alert]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Edit Neon Nights' })).toBeVisible()
})

test('a lost seat update prompts an inventory check before adding again', async ({ page }) => {
  await authenticate(page, 'admin@example.test')
  await page.getByRole('link', { name: 'Manage events' }).click()
  await page.getByRole('button', { name: 'Add seats to Indie After Hours' }).click()
  await page.route('**/api/events/*/add-seats', async route => {
    expect((await route.fetch()).ok()).toBeTruthy()
    await route.abort()
  })
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Seats to add').fill('5')
  await dialog.getByRole('button', { name: 'Add seats' }).click()
  await expect(dialog.getByRole('alert')).toContainText('seat count')
  await dialog.getByRole('button', { name: 'Check seat count' }).click()
  await expect(page.getByText('75 of 75 available')).toBeVisible()
})
