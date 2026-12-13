import { inflateSync } from 'node:zlib'
import { readFile } from 'node:fs/promises'
import { test, expect } from '@playwright/test'
import jsQR from 'jsqr'

async function authenticate(page, email, register = false) {
  await page.goto('/')
  if (register) await page.getByRole('button', { name: 'Create account' }).click()
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password', { exact: true }).fill('Browser-test-only')
  await page.locator('form').getByRole('button', { name: register ? 'Create account' : 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Upcoming events' })).toBeVisible()
}

async function checkout(page, name) {
  const card = page.getByRole('article').filter({ hasText: name })
  await card.getByRole('button', { name: 'Book', exact: true }).click()
  return page.getByRole('dialog')
}

async function review(dialog) {
  await dialog.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(dialog.getByRole('heading', { name: 'Review booking' })).toBeVisible()
  await expect(dialog.getByRole('timer')).toContainText(/Held for [0-5]:\d{2}/)
}

test('register, filter, book two tickets, restore session, cancel and sign out', async ({ page }) => {
  await authenticate(page, 'listener@example.test', true)
  await expect(page.getByRole('link', { name: 'Manage events' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Sold out' }).first()).toBeDisabled()
  await page.getByRole('searchbox').fill('Clay')
  await expect(page.getByRole('article')).toHaveCount(1)
  const dialog = await checkout(page, 'Clay & Coffee')
  await expect(dialog.getByRole('heading')).toHaveText('General admission')
  await dialog.getByRole('button', { name: 'Add ticket' }).click()
  await expect(dialog).toContainText('₹1,798')
  await review(dialog)
  await expect(dialog).toContainText('2 tickets × ₹899')
  await expect(dialog).toContainText('₹1,798')
  await dialog.getByRole('button', { name: 'Net banking' }).click()
  await dialog.getByRole('button', { name: 'Confirm booking' }).click()
  await expect(page.getByText('Booking confirmed', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'View my bookings' }).click()
  await expect(page).toHaveURL(/#bookings$/)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Clay & Coffee' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel booking' }).click()
  await dialog.getByRole('button', { name: 'Confirm cancellation' }).click()
  await expect(page.getByText('Cancelled', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'View ticket' })).toHaveCount(0)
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
  const dialog = await checkout(page, 'Laugh Lines')
  await expect(dialog).toContainText('₹499')
  await review(dialog)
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
  await review(dialog)
  await expect(dialog).toContainText('₹650')
  await dialog.getByRole('button', { name: 'Confirm booking' }).click()
  await expect(dialog).toContainText('Booking confirmed')
  await expect(dialog).toContainText('₹650')
})

test('a lost booking response directs the buyer to verify the reservation', async ({ page }) => {
  await authenticate(page, 'interrupted@example.test', true)
  const dialog = await checkout(page, 'Neon Nights')
  await review(dialog)
  let firstBooking
  await page.route('**/api/events/*/book', async route => {
    const response = await route.fetch()
    expect(response.status()).toBe(201)
    firstBooking = await response.json()
    await route.abort()
  }, { times: 1 })
  await dialog.getByRole('button', { name: 'Confirm booking' }).click()
  await expect(dialog.getByRole('alert')).toContainText('My bookings')
  await expect(dialog.getByRole('button', { name: 'Confirm booking' })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Check booking' }).click()
  await expect(dialog).toContainText('Booking confirmed')
  await expect(dialog).toContainText(firstBooking.id.slice(0, 8).toUpperCase())
  await dialog.getByRole('button', { name: 'View my bookings' }).click()
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByText('Confirmed', { exact: true })).toBeVisible()
})

test('a failed refresh after a booking conflict retries only the event lookup', async ({ page }) => {
  await authenticate(page, 'refresh@example.test', true)
  const dialog = await checkout(page, 'City Run 10K')
  await review(dialog)
  let attempts = 0
  await page.route('**/api/events/*/book', route => {
    attempts++
    return route.fulfill({ status: 409, json: { detail: 'Not enough seats available' } })
  })
  await page.route('**/api/events/*/seats', route => route.abort(), { times: 1 })
  await dialog.getByRole('button', { name: 'Confirm booking' }).click()
  await expect(dialog.getByRole('alert')).toContainText('Could not connect')
  await dialog.getByRole('button', { name: 'Refresh availability' }).click()
  await expect(dialog.getByRole('button', { name: 'Continue' })).toBeEnabled()
  await expect(dialog.getByText('Booking confirmed')).toHaveCount(0)
  expect(attempts).toBe(1)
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

test('a mobile buyer picks VIP seats and retries a declined demo payment without a second hold', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await authenticate(page, 'vip@example.test', true)
  const dialog = await checkout(page, 'Sunday Jazz Club')
  await expect(dialog.getByRole('button', { name: 'Standard' })).toHaveAttribute('aria-pressed', 'true')
  await dialog.getByRole('button', { name: 'VIP' }).click()
  await dialog.getByRole('button', { name: 'Add ticket' }).click()
  await dialog.getByRole('button', { name: 'Find seats together' }).click()
  await expect(dialog).toContainText('A5, A6')
  const seat = id => dialog.getByRole('button', { name: 'Seat ' + id, exact: true })
  await seat('A1').click()
  await seat('A1').press('ArrowRight')
  await expect(seat('A2')).toBeFocused()
  await seat('A2').press('Enter')
  await expect(dialog.getByLabel('Ticket quantity')).toHaveValue('2')
  await expect(dialog).toContainText('A1, A2')
  await expect(dialog).toContainText('₹1,947')

  const holds = []
  const purchases = []
  page.on('request', request => {
    if (request.url().endsWith('/holds')) holds.push(request.postDataJSON())
    if (request.url().endsWith('/book')) purchases.push(request.postDataJSON())
  })
  await review(dialog)
  await expect(dialog).toContainText('Seats A1, A2')
  await dialog.getByRole('button', { name: 'Card' }).click()
  await dialog.getByRole('button', { name: 'Simulate failure' }).click()
  await expect(dialog.getByRole('alert')).toContainText('still held')
  await expect(dialog.getByRole('timer')).toBeVisible()
  expect(purchases).toHaveLength(0)
  await dialog.getByRole('button', { name: 'Retry payment' }).click()
  await expect(dialog).toContainText('Booking confirmed')
  await expect(dialog).toContainText('Seats A1, A2')
  expect(holds).toEqual([{ tickets: 2, seats: ['A1', 'A2'], expected_unit_price_paise: 97350 }])
  expect(purchases).toHaveLength(1)
  expect(purchases[0]).toMatchObject({ tickets: 2, payment_method: 'card', expected_unit_price_paise: 97350 })
})

test('a lost hold response is recovered and a second customer sees the release', async ({ page, context }) => {
  await authenticate(page, 'reserved@example.test', true)
  const dialog = await checkout(page, 'Neon Nights')
  await dialog.getByRole('button', { name: 'VIP' }).click()
  await dialog.getByRole('button', { name: 'Seat A3', exact: true }).click()
  await page.route('**/api/events/*/holds', async route => {
    expect((await route.fetch()).status()).toBe(201)
    await route.abort()
  }, { times: 1 })
  await review(dialog)
  await expect(dialog).toContainText('Seats A3')
  await page.reload()
  await page.getByRole('article').filter({ hasText: 'Neon Nights' }).getByRole('button', { name: 'Resume' }).click()
  await expect(dialog.getByRole('timer')).toBeVisible()
  await expect(dialog).toContainText('Seats A3')

  const second = await context.newPage()
  await authenticate(second, 'another-buyer@example.test', true)
  const other = await checkout(second, 'Neon Nights')
  await other.getByRole('button', { name: 'VIP' }).click()
  const sameSeat = other.getByRole('button', { name: 'Seat A3', exact: true })
  await expect(sameSeat).toBeDisabled()
  await expect(sameSeat).toHaveAttribute('data-status', 'held')
  await dialog.getByRole('button', { name: 'Edit selection' }).click()
  await expect(dialog.getByRole('button', { name: 'Continue' })).toBeEnabled()
  await other.getByRole('button', { name: 'Refresh availability' }).click()
  await expect(sameSeat).toBeEnabled()
  await second.close()
})

async function download(page, button, filename) {
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()])
  expect(file.suggestedFilename()).toMatch(filename)
  return readFile(await file.path())
}

async function readTicketQR(image) {
  const { pixels, width, height } = await image.evaluate(async img => {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.width
    canvas.height = img.height
    const drawing = canvas.getContext('2d')
    drawing.imageSmoothingEnabled = false
    drawing.drawImage(img, 0, 0, img.width, img.height)
    const { data, width, height } = drawing.getImageData(0, 0, img.width, img.height)
    return { pixels: Array.from(data), width, height }
  })
  return jsQR(new Uint8ClampedArray(pixels), width, height)?.data
}

test('a free group booking exports a calendar and QR ticket that admits the party only once', async ({ page, context }) => {
  await authenticate(page, 'design@example.test', true)
  const dialog = await checkout(page, 'Design Assembly')
  await dialog.getByRole('button', { name: 'Add ticket' }).click()
  await review(dialog)
  await expect(dialog).toContainText('Free')
  await expect(dialog.getByRole('group', { name: 'Payment method' })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Confirm booking' }).click()
  await dialog.getByRole('button', { name: 'View my bookings' }).click()
  const calendar = await download(page, page.getByRole('button', { name: 'Add to calendar' }), /^frontrow-DESIGN\.ics$/)
  const text = calendar.toString('utf8')
  expect(text).toContain('BEGIN:VEVENT')
  expect(text).toContain('SUMMARY:Design Assembly')
  expect(text).toContain('LOCATION:Balgandharva Art Gallery\\, Pune')
  expect(text).toMatch(/DTSTART:\d{8}T\d{6}Z/)
  expect(text).toMatch(/DTEND:\d{8}T\d{6}Z/)

  await page.getByRole('button', { name: 'View ticket' }).click()
  const qr = dialog.getByRole('img', { name: 'Ticket QR code' })
  await expect(qr).toBeVisible()
  const code = await readTicketQR(qr)
  expect(code).toMatch(/^FR-[A-F\d]{8}(-[A-Z2-7]{4}){4}$/)
  await expect(dialog.getByLabel('Admission code')).toHaveText(code)
  const pdf = await download(page, dialog.getByRole('button', { name: 'Download PDF' }), /^frontrow-[a-f\d]{8}\.pdf$/)
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
  // jsPDF stores the ticket text in a compressed page content stream.
  const start = pdf.indexOf('stream\n') + 7
  const content = inflateSync(pdf.subarray(start, pdf.indexOf('\nendstream', start)))
  expect(content.toString('latin1').includes(code)).toBe(true)
  expect(text).not.toContain(code)

  const admin = await context.newPage()
  await authenticate(admin, 'admin@example.test')
  await admin.getByRole('link', { name: 'Manage events' }).click()
  await admin.getByRole('button', { name: 'Check in', exact: true }).click()
  const gate = admin.getByRole('dialog', { name: 'Check in guests' })
  const submit = async () => {
    await gate.getByLabel('Admission code').fill(code)
    await gate.getByRole('button', { name: 'Check in', exact: true }).click()
  }
  await submit()
  await expect(gate.getByRole('status')).toContainText('2 guests · Design Assembly')
  await gate.getByRole('button', { name: 'Next ticket' }).click()
  await submit()
  await expect(gate.getByRole('alert')).toContainText('already checked in')
  await gate.getByRole('button', { name: 'Close', exact: true }).click()
  await admin.getByLabel('Sales by event').selectOption({ label: 'Design Assembly' })
  const sales = admin.getByRole('region', { name: 'Ticket sales' })
  await expect(sales).toContainText('2 of 100')
  await expect(sales).toContainText('2% occupancy')
  await expect(sales.locator('div').filter({ has: admin.locator('dt', {hasText: 'Checked in'}) }).locator('dd')).toHaveText('2')
  await admin.close()
  await page.reload()
  await expect(page.getByText('Checked in', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'View ticket' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Cancel booking' })).toHaveCount(0)
})


test('details, theme and saved shows survive a new page load', async ({ page }) => {
  await page.setViewportSize({width: 375, height: 812})
  await authenticate(page, 'wishlist@example.test', true)
  await page.getByRole('button', { name: 'Use dark theme' }).click()
  await page.getByRole('link', { name: 'Details for Neon Nights' }).click()
  await expect(page.getByRole('heading', { name: 'Neon Nights', level: 1 })).toBeVisible()
  await expect(page.getByText('Tara Kale & The Night Shift')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Get directions' })).toHaveAttribute('href', /maps/)
  await page.getByRole('button', { name: 'Save Neon Nights', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Unsave Neon Nights' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Use light theme' })).toBeVisible()
  await page.getByRole('button', { name: 'Choose seats' }).click()
  await expect(page.getByRole('button', { name: 'Find seats together' })).toBeVisible()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('link', { name: 'Saved' }).click()
  await expect(page.getByRole('article')).toHaveCount(1)
  await page.getByRole('button', { name: 'Unsave Neon Nights' }).click()
  await expect(page.getByText('No saved events yet')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})


test('a slow confirmation offers recovery with the same hold ID', async ({ page }) => {
  await authenticate(page, 'slow-buyer@example.test', true)
  const dialog = await checkout(page, 'Indie After Hours')
  await review(dialog)
  const submitted = []
  await page.route('**/api/events/*/book', async route => {
    submitted.push(route.request().postDataJSON().hold_id)
    if (submitted.length > 1) return route.continue()
    // The server commits, but the browser never receives a response.
    expect((await route.fetch()).status()).toBe(201)
  })
  await dialog.getByRole('button', { name: 'Confirm booking' }).click()
  const retry = dialog.getByRole('button', { name: 'Check booking' })
  await expect(retry).toBeVisible({ timeout: 13000 })
  await retry.click()
  await expect(dialog).toContainText('Booking confirmed')
  expect(submitted).toEqual([submitted[0], submitted[0]])
  await dialog.getByRole('button', { name: 'View my bookings' }).click()
  await expect(page.getByRole('article')).toHaveCount(1)
})
