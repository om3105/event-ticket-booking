import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bookingBlock, canCancel, money, searchQuery } from '../src/format.js'

const starts_at = '2028-07-02T09:00:00Z'
const start = Date.parse(starts_at)

test('a visible event stops accepting bookings as soon as it starts', () => {
  const event = { starts_at, seats_available: 2 }
  assert.equal(bookingBlock(event, start - 1), '')
  assert.equal(bookingBlock(event, start), 'Started')
  assert.equal(bookingBlock({ ...event, seats_available: 0 }, start - 1), 'Sold out')
})

test('only a confirmed booking for a future event is cancellable', () => {
  const booking = { starts_at, status: 'confirmed' }
  assert.equal(canCancel(booking, start - 1), true)
  assert.equal(canCancel(booking, start), false)
  assert.equal(canCancel({ ...booking, status: 'cancelled' }, start - 1), false)
})

test('rupee filters become exact paise, including zero and decimal amounts', () => {
  const params = new URLSearchParams(searchQuery({
    name: '  Pop & Rock ', category: 'Music', venue: 'Pune', min: '0', max: '10.03',
  }))
  assert.deepEqual(Object.fromEntries(params), {
    name: 'Pop & Rock', category: 'Music', venue: 'Pune', min_price: '0', max_price: '1003',
  })
  assert.equal(money(0), 'Free')
  assert.equal(money(100050), '₹1,000.50')
})

test('date filters include the full final day in local time', () => {
  const date = '2028-07-02'
  const params = new URLSearchParams(searchQuery({ from: date, to: date }))
  assert.equal(params.get('date_from'), new Date(2028, 6, 2).toISOString())
  assert.equal(params.get('date_to'), new Date(2028, 6, 2, 23, 59, 59).toISOString())
  assert.equal(searchQuery({ name: '   ', venue: '', min: '' }), '')
})

test('invalid date bounds cannot crash search or change the other filters', () => {
  for (const date of ['10000-01-01', '0000-01-01', '2028-02-31', 'invalid']) {
    const params = new URLSearchParams(searchQuery({ from: date, to: date, venue: 'Pune' }))
    assert.deepEqual(Object.fromEntries(params), { venue: 'Pune' })
  }
})

test('UTC date bounds stay within the four-digit years supported by the API', () => {
  const params = new URLSearchParams(searchQuery({ from: '0001-01-01', to: '9999-12-31' }))
  assert.match(params.get('date_from'), /^0001-01-01T/)
  assert.match(params.get('date_to'), /^9999-12-31T/)
})

test('a buyer can resume their last-seat hold and cannot cancel after admission', () => {
  assert.equal(bookingBlock({ starts_at, seats_available: 0, has_hold: true }, start - 1), '')
  assert.equal(canCancel({ starts_at, status: 'confirmed', checked_at: starts_at }, start - 1), false)
})
