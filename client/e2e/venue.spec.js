import { expect, test } from '@playwright/test'

const button = (scope, name) => scope.getByRole('button', { name, exact: true })

async function openVenue(page, email) {
  await page.goto('/')
  await button(page, 'Create account').click()
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password', { exact: true }).fill('Browser-test-only')
  await button(page.locator('form'), 'Create account').click()
  const card = page.getByRole('article').filter({ hasText: 'Neon Nights' })
  await button(card, 'Book').click()
  const map = page.getByRole('dialog', { name: 'Choose seats' })
  await expect(map.getByRole('button', { name: /^Seat [A-R]\d+$/ })).toHaveCount(180)
  return map
}

test('the complete venue supports direct seat selection, price review and editing', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 })
  const map = await openVenue(page, 'venue-desktop@example.test')
  const bounds = await map.boundingBox()
  expect(bounds.width).toBeGreaterThanOrEqual(1440 * 0.98)
  expect(bounds.height).toBeGreaterThanOrEqual(960 * 0.98)
  for (const id of ['A1', 'G1', 'R10']) await expect(button(map, 'Seat ' + id)).toBeInViewport()

  await expect(button(map, 'Standard')).toHaveAttribute('aria-pressed', 'true')
  await button(map, 'Seat A1').click()
  await button(map, 'Seat A2').click()
  await expect(button(map, 'VIP')).toHaveAttribute('aria-pressed', 'true')
  await expect(map).toContainText('₹4,497')

  const hold = page.waitForRequest(request => request.url().endsWith('/holds') && request.method() === 'POST')
  await button(map, 'Continue').click()
  expect((await hold).postDataJSON()).toMatchObject({
    seats: ['A1', 'A2'], tickets: 2, expected_unit_price_paise: 224850,
  })
  const review = page.getByRole('dialog', { name: 'Review booking' })
  await expect(review).toContainText('Seats A1, A2')
  await expect(review).toContainText('₹4,497')
  await button(review, 'Edit selection').click()
  await expect(button(map, 'Seat A1')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(map, 'Seat A2')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(map).toHaveCount(0)
})

test('mobile zoom and fit keep the chosen seat and booking controls accessible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const map = await openVenue(page, 'venue-phone@example.test')
  const seat = button(map, 'Seat G1')
  await seat.click()
  await expect(button(map, 'Gold')).toHaveAttribute('aria-pressed', 'true')
  const initial = await seat.boundingBox()
  await button(map, 'Zoom in').click()
  await expect.poll(async () => (await seat.boundingBox()).width).toBeGreaterThan(initial.width)
  await expect(seat).toHaveAttribute('aria-pressed', 'true')
  await button(map, 'Zoom out').click()
  await button(map, 'Zoom in').click()
  await button(map, 'Fit map').click()
  await expect(seat).toHaveAttribute('aria-pressed', 'true')
  await expect(button(map, 'Seat A1')).toBeInViewport()
  await expect(button(map, 'Seat R10')).toBeInViewport()
  await expect(button(map, 'Continue')).toBeInViewport()
  for (const [width, height] of [[1366, 768], [320, 568], [667, 375]]) {
    await page.setViewportSize({ width, height })
    await expect(button(map, 'Seat A1')).toBeInViewport()
    await expect(button(map, 'Seat R10')).toBeInViewport()
    await expect(button(map, 'Continue')).toBeInViewport()
    await expect(seat).toHaveAttribute('aria-pressed', 'true')
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await button(map, 'Close').click()
  await expect(map).toHaveCount(0)
})

test('a five-person suggestion asks before splitting across an aisle', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const map = await openVenue(page, 'venue-group@example.test')
  await map.getByLabel('Ticket quantity').fill('5')
  await expect(button(map, 'Continue')).toBeDisabled()
  await expect(map.getByRole('alert')).toContainText('No adjacent seats')
  await button(map, 'Allow split seating').click()
  await expect(map.getByRole('button', { name: /^Seat [A-R]\d+$/, pressed: true })).toHaveCount(5)
  await expect(map).toContainText('₹7,495')
  await expect(button(map, 'Continue')).toBeEnabled()
  await button(map, 'Close').click()
})
