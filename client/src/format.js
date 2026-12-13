const rupees = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2,
})

export function money(paise) {
  if (paise === 0) return 'Free'
  if (paise % 100 === 0) return rupees.format(paise / 100)
  return (paise / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR' })
}

export const dateLabel = iso => new Date(iso).toLocaleDateString('en-IN', {
  weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
})
export const timeLabel = iso => new Date(iso).toLocaleTimeString('en-IN', {
  hour: 'numeric', minute: '2-digit', hour12: true,
}).toUpperCase()
export const eventTime = iso => dateLabel(iso) + ' · ' + timeLabel(iso)

export function duration(minutes) {
  const hours = Math.floor(minutes / 60)
  const remainder = minutes % 60
  return [hours && hours + ' hr', remainder && remainder + ' min'].filter(Boolean).join(' ')
}

export function bookingBlock(event, now) {
  if (Date.parse(event.starts_at) <= now) return 'Started'
  return event.seats_available > 0 || event.has_hold ? '' : 'Sold out'
}

export const canCancel = (booking, now) =>
  booking.status === 'confirmed' && !booking.checked_at && Date.parse(booking.starts_at) > now

function dateBound(day, time) {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return
  const date = new Date(day + 'T' + time)
  // Reject invalid dates and dates JavaScript rolls forward into the next month.
  if (!date.getFullYear() || date.getDate() !== Number(day.slice(-2))) return
  // Converting a local day to UTC can cross the API's supported year range.
  if (date.getUTCFullYear() < 1) return '0001-01-01T00:00:00.000Z'
  if (date.getUTCFullYear() > 9999) return '9999-12-31T23:59:59.000Z'
  return date.toISOString()
}

export function searchQuery(filters) {
  const params = new URLSearchParams()
  for (const key of ['name', 'venue', 'category']) {
    if (filters[key]?.trim()) params.set(key, filters[key].trim())
  }
  for (const key of ['min', 'max']) {
    if (filters[key]) params.set(key + '_price', Math.round(Number(filters[key]) * 100))
  }
  const from = dateBound(filters.from, '00:00:00')
  const to = dateBound(filters.to, '23:59:59')
  if (from) params.set('date_from', from)
  if (to) params.set('date_to', to)
  return params.toString()
}

const photos = ['neon', 'laugh', 'clay', 'run', 'indie', 'act', 'design', 'jazz']
const categories = new Map([
  ['music', 'indie'], ['concert', 'neon'], ['theatre', 'act'], ['comedy', 'laugh'],
  ['workshop', 'clay'], ['sports', 'run'], ['conference', 'design'], ['jazz', 'jazz'],
])

export function cover(event) {
  const code = (event.code || event.event_code).toLowerCase()
  const image = photos.includes(code) ? code : categories.get(event.category.toLowerCase()) || 'design'
  return '/photos/' + image + '.jpg'
}
