import { test } from 'node:test'
import assert from 'node:assert/strict'
import { calendarText } from '../src/calendar.js'

const event = {
  id: 'x1', name: 'Live, unplugged', venue: 'Auditorium; Pune',
  starts_at: '2027-07-02T19:00:00+05:30', duration_minutes: 75,
}

test('the event and its booking produce the same calendar entry in UTC', () => {
  const text = calendarText(event)
  assert.match(text, /DTSTART:20270702T133000Z/)
  assert.match(text, /DTEND:20270702T144500Z/)
  assert.ok(text.includes('SUMMARY:Live\\, unplugged'))
  assert.ok(text.includes('LOCATION:Auditorium\\; Pune'))
  const booking = { ...event, id: 'ticket1', event_id: event.id, event_name: event.name }
  const uid = entry => entry.match(/^UID:(.+)$/m)[1]
  assert.equal(uid(text), uid(calendarText(booking)))
  assert.ok(text.endsWith('END:VCALENDAR\r\n'))
})

test('calendar fields are escaped and folded without splitting unicode characters', () => {
  const title = 'संगीत'.repeat(10)
  const text = calendarText({ ...event, name: title + '\nATTENDEE:fake' })
  assert.ok(!text.includes('\nATTENDEE:'))
  assert.ok(text.replaceAll('\r\n ', '').includes(title + '\\nATTENDEE:fake'))
  for (const line of text.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75)
})
