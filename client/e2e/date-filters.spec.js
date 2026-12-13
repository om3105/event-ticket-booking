import { test, expect } from '@playwright/test'

test('a buyer can correct a five-digit year in either date filter without losing the page', async ({ page }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Create account' }).click()
  await page.getByLabel('Email address').fill('date-filter@example.test')
  await page.getByLabel('Password', { exact: true }).fill('Browser-test-only')
  await page.locator('form button[type=submit]').click()
  await page.getByRole('button', { name: 'Filters' }).click()

  const dialog = page.getByRole('dialog')
  const apply = dialog.getByRole('button', { name: 'Apply filters' })
  await dialog.getByLabel('Venue').fill('Mahalaxmi')
  for (const [label, valid] of [['From date', '2020-01-01'], ['To date', '2099-12-31']]) {
    const field = dialog.getByLabel(label)
    await field.fill('10000-01-01')
    await apply.click()
    await expect(dialog.getByRole('alert')).toContainText('9999')
    await field.fill(valid)
    await expect(dialog.getByRole('alert')).toHaveCount(0)
  }
  await apply.click()
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByRole('article')).toContainText('Neon Nights')
  expect(errors).toEqual([])
})
