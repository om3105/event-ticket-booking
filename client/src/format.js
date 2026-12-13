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

export function searchQuery(filters) {
  const params = new URLSearchParams()
  for (const key of ['name', 'venue', 'category']) {
    if (filters[key]?.trim()) params.set(key, filters[key].trim())
  }
  for (const key of ['min', 'max']) {
    if (filters[key]) params.set(key + '_price', Math.round(Number(filters[key]) * 100))
  }
  if (filters.from) params.set('date_from', new Date(filters.from + 'T00:00:00').toISOString())
  if (filters.to) params.set('date_to', new Date(filters.to + 'T23:59:59').toISOString())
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
