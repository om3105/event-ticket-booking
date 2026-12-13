import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bestSeats, holdClock } from '../src/seating.js'

function row(name, occupied = [], section = 'Standard', size = 10) {
  return Array.from({ length: size }, (_, index) => ({
    id: name + (index + 1), row: name, number: index + 1, section,
    status: occupied.includes(index + 1) ? 'booked' : 'available',
  }))
}

test('recommend adjacent seats at the centre in the chosen section', () => {
  const seats = [...row('A', [], 'VIP'), ...row('B', [5]), ...row('C'), ...row('D')]
  assert.deepEqual(bestSeats(seats, 'Standard', 2), ['C5', 'C6'])
  assert.deepEqual(bestSeats(seats, 'VIP', 4), ['A4', 'A5', 'A6', 'A7'])
  assert.deepEqual(bestSeats(seats, 'Gold', 1), [])
})

test('a short row has its own centre, with booked and held seats excluded', () => {
  const seats = row('AA', [2], 'Gold', 5)
  seats[2].status = 'held'
  assert.deepEqual(bestSeats(seats, 'Gold', 2), ['AA4', 'AA5'])
  assert.deepEqual(bestSeats(seats, 'Gold', 3), [])
})

test('never split a party by default, even across two consecutive rows', () => {
  const seats = [...row('A', [1, 2, 3, 4, 5, 6, 7, 8]), ...row('B', [3, 4, 5, 6, 7, 8, 9, 10])]
  assert.deepEqual(bestSeats(seats, 'Standard', 3), [])
  assert.deepEqual(bestSeats(seats, 'Standard', 3, true), ['A9', 'A10', 'B2'])
  assert.deepEqual(bestSeats(seats, 'Standard', 5, true), [])
})

test('split seating still favours keeping as many people together as possible', () => {
  const seats = row('A', [4, 7, 9])
  assert.deepEqual(bestSeats(seats, 'Standard', 5, true), ['A1', 'A2', 'A3', 'A5', 'A6'])
  // A7 and A8 have consecutive numbers, but are on opposite sides of an aisle.
  assert.deepEqual(bestSeats(row('A', [4, 6, 9]), 'Standard', 5, true), ['A1', 'A2', 'A3', 'A5', 'A7'])
  assert.deepEqual(bestSeats(seats, 'Standard', 1.5), [])
})

test('hold timer uses the server clock and never counts below zero', () => {
  const hold = { server_time: '2026-12-07T10:00:00Z', expires_at: '2026-12-07T10:05:00Z' }
  assert.equal(holdClock(hold, 0), '5:00')
  assert.equal(holdClock(hold, 1001), '4:59')
  assert.equal(holdClock(hold, 299900), '0:01')
  assert.equal(holdClock(hold, 300001), '0:00')
})

test('the centre block and the side blocks are separated by aisles', () => {
  const seats = row('A', [1, 2, 5, 6, 9, 10])
  assert.deepEqual(bestSeats(seats, 'Standard', 2), [])
  assert.deepEqual(bestSeats(seats, 'Standard', 2, true), ['A3', 'A4'])
  assert.deepEqual(bestSeats(row('A'), 'Standard', 5), [])
  assert.deepEqual(bestSeats(row('A'), 'Standard', 4), ['A4', 'A5', 'A6', 'A7'])
})
