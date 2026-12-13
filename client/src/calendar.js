function stamp(date) {
  return date.toISOString().replaceAll(/[-:]/g, '').slice(0, 15) + 'Z'
}

function escapeText(text) {
  return text.replace(/([\\;,])/g, '\\$1').replace(/\r\n|\n|\r/g, '\\n')
}

function fold(line) {
  const encoder = new TextEncoder()
  let result = ''
  let size = 0
  for (const char of line) {
    const bytes = encoder.encode(char).length
    if (size + bytes > 75) {
      result += '\r\n '
      size = 1
    }
    result += char
    size += bytes
  }
  return result
}

export function calendarText(event) {
  const start = new Date(event.starts_at)
  const end = new Date(start.getTime() + (event.duration_minutes || 120) * 60_000)
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Frontrow//Events//EN',
    'BEGIN:VEVENT', 'UID:' + escapeText(event.event_id || event.id) + '@frontrow',
    'DTSTAMP:' + stamp(new Date()), 'DTSTART:' + stamp(start), 'DTEND:' + stamp(end),
    'SUMMARY:' + escapeText(event.event_name || event.name), 'LOCATION:' + escapeText(event.venue),
    'END:VEVENT', 'END:VCALENDAR', '',
  ].map(fold).join('\r\n')
}

export function addToCalendar(event) {
  const file = new Blob([calendarText(event)], { type: 'text/calendar;charset=utf-8' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = 'frontrow-' + (event.event_code || event.code || 'event') + '.ics'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30_000)
}
