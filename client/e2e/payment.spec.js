import { expect, test } from '@playwright/test'

const button = (scope, name) => scope.getByRole('button', { name, exact: true })

async function openCheckout(page, email, event) {
  await page.goto('/')
  await button(page, 'Create account').click()
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password', { exact: true }).fill('Browser-test-only')
  await button(page.locator('form'), 'Create account').click()
  const card = page.getByRole('article').filter({ hasText: event })
  await button(card, 'Book').click()
  return page.getByRole('dialog')
}

async function reviewBooking(page, selection) {
  await button(selection, 'Continue').click()
  const review = page.getByRole('dialog', { name: 'Review booking' })
  await expect(review).toBeVisible()
  const bounds = await review.boundingBox()
  const viewport = page.viewportSize()
  expect(bounds.width).toBeGreaterThanOrEqual(viewport.width * 0.98)
  expect(bounds.height).toBeGreaterThanOrEqual(viewport.height * 0.98)
  await expect(review.getByRole('heading', { name: 'Price breakdown' })).toBeVisible()
  return review
}

async function checkBreakdown(review, tickets, total) {
  const breakdown = review.getByRole('region', { name: 'Price breakdown' })
  await expect(breakdown).toContainText(tickets)
  await expect(breakdown).toContainText(/Booking fee\s*₹0/)
  await expect(breakdown).toContainText(/Digital delivery\s*₹0/)
  await expect(breakdown).toContainText(/Additional taxes\s*₹0/)
  await expect(breakdown).toContainText(total)
}

test('VIP payment review shows seat details and retains both seats when editing', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 })
  const selection = await openCheckout(page, 'payment-desktop@example.test', 'Neon Nights')
  await button(selection, 'Seat A1').click()
  await button(selection, 'Seat A2').click()
  const review = await reviewBooking(page, selection)
  await expect(review).toContainText('Neon Nights')
  await expect(review).toContainText('Mahalaxmi Lawns, Pune')
  await expect(review).toContainText('VIP')
  await expect(review).toContainText('Seats A1, A2')
  await checkBreakdown(review, '2 tickets × ₹2,248.50', /Total payable\s*₹4,497/)

  const costs = review.getByRole('region', { name: 'Price breakdown' })
  await costs.locator('summary').click()
  await expect(costs).toContainText(/VIP · Seat A1\s*₹2,248.50/)
  await expect(costs).toContainText(/VIP · Seat A2\s*₹2,248.50/)

  const methods = ['UPI', 'Card', 'Net banking']
  for (const selected of methods) {
    await button(review, selected).click()
    await expect(review.getByText(selected + ' · Demo')).toBeVisible()
    for (const method of methods) {
      await expect(button(review, method)).toHaveAttribute('aria-pressed', String(method === selected))
    }
    await expect(review.locator('input:not([type=hidden]), textarea')).toHaveCount(0)
  }
  await button(review, 'Edit selection').click()
  await expect(button(selection, 'Seat A1')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(selection, 'Seat A2')).toHaveAttribute('aria-pressed', 'true')
  await button(selection, 'Close').click()
  await expect(selection).toHaveCount(0)
})

test('small phones show the updated general admission bill and a reachable confirm button', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const email = 'payment-phone@example.test'
  const selection = await openCheckout(page, email, 'Clay & Coffee')
  await button(selection, 'Add ticket').click()
  const review = await reviewBooking(page, selection)
  await expect(review).toContainText('Clay & Coffee')
  await expect(review).toContainText('Studio Pottery, Pune')
  await expect(review).toContainText('General admission')
  await expect(review).toContainText(email)
  await checkBreakdown(review, '2 tickets × ₹899', /Total payable\s*₹1,798/)
  await expect(review.locator('input:not([type=hidden]), textarea')).toHaveCount(0)
  const scrollArea = review.locator('.pay-scroll')
  expect(await scrollArea.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const confirm = button(review, 'Confirm booking')
  await expect(confirm).toBeEnabled()
  await expect(confirm).toBeInViewport({ ratio: 1 })
  await scrollArea.evaluate(el => { el.scrollTop = el.scrollHeight })
  await expect(review.getByText(email)).toBeInViewport()
  await expect(confirm).toBeInViewport({ ratio: 1 })
  await button(review, 'Close').click()
  await expect(selection).toHaveCount(0)
})
