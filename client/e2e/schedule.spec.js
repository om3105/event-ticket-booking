import { expect, test } from '@playwright/test'

const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const changes = [
  { field: 'venue', edit: { venue: 'New Hall, Mumbai' }, before: 'West Hall, Pune', after: 'New Hall, Mumbai' },
  { field: 'time', edit: { starts_at: '2099-05-12T20:30:00+05:30' }, before: /11 May.*7:00 PM/, after: /12 May.*8:30 PM/ },
]

for (const { field, edit, before, after } of changes) {
  test('a changed ' + field + ' requires a fresh review before booking', async ({ page, request }) => {
    const login = await request.post('/api/auth/login', {
      data: { email: 'admin@example.test', password: 'Browser-test-only' },
    })
    const headers = { Authorization: 'Bearer ' + (await login.json()).access_token }
    const name = 'Workshop changing ' + field
    const created = await request.post('/api/events', {
      headers,
      data: {
        name, code: 'CHANGE-' + field, category: 'Workshop', venue: 'West Hall, Pune',
        starts_at: '2099-05-11T19:00:00+05:30', price_paise: 50000, seats_available: 1,
      },
    })
    expect(created.status()).toBe(201)
    const path = '/api/events/' + (await created.json()).id
    try {
      await page.goto('/')
      await button(page, 'Create account').click()
      await page.getByLabel('Email address').fill('changed-' + field + '@example.test')
      await page.getByLabel('Password', { exact: true }).fill('Browser-test-only')
      await button(page.locator('form'), 'Create account').click()
      await button(page.getByRole('article').filter({ hasText: name }), 'Book').click()
      const dialog = page.getByRole('dialog')
      await button(dialog, 'Continue').click()
      await expect(dialog.getByRole('timer')).toBeVisible()
      await expect(dialog).toContainText(before)

      const changed = await request.put(path, { headers, data: edit })
      expect(changed.ok()).toBeTruthy()
      await button(dialog, 'Confirm booking').click()
      await expect(dialog.getByRole('alert')).toContainText(new RegExp(field, 'i'))
      await expect(dialog).toContainText(after)
      await expect(button(dialog, 'Confirm booking')).toHaveCount(0)
      const inventory = await request.get(path + '/seats', { headers })
      expect((await inventory.json()).available).toBe(1)

      await button(dialog, 'Continue').click()
      await expect(dialog.getByRole('region', { name: 'Booking details' })).toContainText(after)
      await button(dialog, 'Confirm booking').click()
      await expect(dialog).toContainText('Booking confirmed')
      await expect(dialog).toContainText(after)
      await button(dialog, 'View my bookings').click()
      await expect(page.getByRole('article')).toHaveCount(1)
      await expect(page.getByRole('article')).toContainText(after)
    } finally {
      await request.delete(path, { headers })
    }
  })
}
