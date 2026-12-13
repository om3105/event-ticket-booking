import { useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { api } from './api.js'
import { cover, eventTime, money } from './format.js'
import { Modal } from './ui.jsx'

function localDateTime(iso) {
  const date = new Date(iso)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

function eventDetails(form, event) {
  const { name, code, venue, category, start, price, seats } = Object.fromEntries(form)
  if (![name, code, venue, category].every(value => value.trim())) {
    throw new Error('Enter an event name, code, venue and category.')
  }
  const date = new Date(event && start === localDateTime(event.starts_at) ? event.starts_at : start)
  if (!(date.getTime() > Date.now()) || localDateTime(date) !== start) {
    throw new Error('Choose a valid start time in the future.')
  }
  const pricePaise = Math.round(Number(price) * 100)
  if (!Number.isSafeInteger(pricePaise)) throw new Error('Enter a smaller ticket price.')
  const body = {
    name: name.trim(), code: code.trim(), venue: venue.trim(), category: category.trim(),
    starts_at: date.toISOString(), price_paise: pricePaise,
  }
  if (!event) return { ...body, seats_available: Number(seats) }
  const changes = Object.fromEntries(Object.entries(body).filter(([key, value]) =>
    key === 'starts_at' ? Date.parse(value) !== Date.parse(event.starts_at) : value !== event[key]
  ))
  if (!Object.keys(changes).length) throw new Error('Change an event detail before saving.')
  return changes
}

function EventFields({ event }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <label className="field sm:col-span-2">
        Event name
        <input name="name" defaultValue={event?.name} maxLength={200} required />
      </label>
      <label className="field">
        Event code
        <input name="code" defaultValue={event?.code} maxLength={64} className="uppercase" required />
      </label>
      <label className="field">
        Category
        <input name="category" defaultValue={event?.category} maxLength={80} required />
      </label>
      <label className="field sm:col-span-2">
        Venue
        <input name="venue" defaultValue={event?.venue} maxLength={200} required />
      </label>
      <label className="field sm:col-span-2">
        Start time ({Intl.DateTimeFormat().resolvedOptions().timeZone})
        <input type="datetime-local" name="start" defaultValue={event && localDateTime(event.starts_at)} required />
      </label>
      <label className={event ? 'field sm:col-span-2' : 'field'}>
        Ticket price (₹)
        <input type="number" name="price" min="0" step="0.01" inputMode="decimal"
          defaultValue={event && (event.price_paise / 100).toFixed(2)} required />
      </label>
      {!event && (
        <label className="field">
          Available seats
          <input type="number" name="seats" min="0" max={Number.MAX_SAFE_INTEGER} required />
        </label>
      )}
    </div>
  )
}

const actions = {
  create: { title: 'Create event', method: 'POST', success: 'Event created.' },
  edit: { title: 'Edit event', method: 'PUT', success: 'Changes saved.' },
  add: { title: 'Add seats', method: 'POST', success: 'Seats added.' },
  delete: { title: 'Delete event', method: 'DELETE', success: 'Event deleted.' },
}

function EventDialog({ action, event, onClose, onChanged }) {
  const [busy, setBusy] = useState(false)
  const [checkSeats, setCheckSeats] = useState(false)
  const [error, setError] = useState('')
  const { title, method, success } = actions[action]

  async function submit(e) {
    e.preventDefault()
    if (busy) return
    setError('')
    setBusy(true)
    try {
      const form = new FormData(e.currentTarget)
      const path = event ? `/events/${event.id}` : '/events'
      if (action === 'add') {
        await api(`${path}/add-seats`, { method, body: { seats: Number(form.get('seats')) } })
      } else if (action === 'delete') {
        await api(path, { method })
      } else {
        await api(path, { method, body: eventDetails(form, event) })
      }
    } catch (err) {
      if (action === 'add' && err.outcomeUnknown) setCheckSeats(true)
      setError(err.message)
      setBusy(false)
      return
    }
    onClose()
    onChanged(success)
  }

  if (checkSeats) {
    function checkInventory() {
      onClose()
      onChanged()
    }
    return <Modal title={title} onClose={checkInventory}>
      <p role="alert" className="mb-5">We couldn’t confirm the update. Check the seat count for {event.name} before adding more seats.</p>
      <button className="button primary w-full" onClick={checkInventory}>Check seat count</button>
    </Modal>
  }

  return (
    <Modal title={title} onClose={onClose} busy={busy}>
      <form onSubmit={submit} className="space-y-5 wrap-anywhere">
        {action === 'delete' ? (
          <p>Delete <strong>{event.name}</strong>? This removes the event from listings. Existing bookings stay in booking history.</p>
        ) : action === 'add' ? (
          <>
            <p><strong>{event.name}</strong> has {event.seats_available} of {event.total_seats} seats available.</p>
            <label className="field">
              Seats to add
              <input type="number" name="seats" min="1" max={Number.MAX_SAFE_INTEGER - event.total_seats} required />
            </label>
          </>
        ) : <EventFields event={event} />}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="button secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button className={action === 'delete' ? 'button danger' : 'button primary'} disabled={busy}>
            {busy ? 'Working…' : action === 'edit' ? 'Save changes' : title}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export default function Admin({ events, onChanged, now }) {
  const [dialog, setDialog] = useState(null)
  const upcoming = events.filter(event => Date.parse(event.starts_at) > now)

  return (
    <>
      <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Manage events</h1>
          <p className="muted mt-1">{upcoming.length} upcoming {upcoming.length === 1 ? 'event' : 'events'}</p>
        </div>
        <button className="button primary" onClick={() => setDialog({ action: 'create' })}>
          <Plus size={18} /> Create event
        </button>
      </div>
      {!upcoming.length && <p className="muted rounded-2xl bg-white p-10 text-center">Create an event to start selling tickets.</p>}
      <ul className="divide-y divide-black/10 rounded-2xl bg-white shadow-sm">
        {upcoming.map(event => (
          <li key={event.id} className="grid items-center gap-4 p-4 sm:p-5 md:grid-cols-[1fr_auto] lg:grid-cols-[1fr_auto_auto] lg:gap-8">
            <div className="flex min-w-0 items-center gap-4 md:col-span-2 lg:col-span-1">
              <img src={cover(event)} alt="" className="size-16 shrink-0 rounded-xl object-cover sm:h-20 sm:w-28" />
              <div className="min-w-0 wrap-anywhere">
                <p className="muted text-xs font-medium">{event.code} · {event.category}</p>
                <h2 className="my-1 text-lg font-semibold leading-tight">{event.name}</h2>
                <p className="muted text-sm">{eventTime(event.starts_at)} · {event.venue}</p>
              </div>
            </div>
            <div className="flex items-center justify-between gap-5 text-sm tabular-nums lg:gap-8">
              <strong>{money(event.price_paise)}</strong>
              <div className="min-w-32">
                {event.seats_available ? (
                  <span>{event.seats_available} of {event.total_seats} available</span>
                ) : <span className="font-semibold text-red-700">Sold out</span>}
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-black/10">
                  <div className="h-full rounded-full bg-[#304bdf]" style={{ width: `${100 * event.seats_available / (event.total_seats || 1)}%` }} />
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button className="button secondary" aria-label={`Add seats to ${event.name}`} onClick={() => setDialog({ action: 'add', event })}>
                <Plus size={16} /> Add seats
              </button>
              <button className="icon-button" title="Edit event" aria-label={`Edit ${event.name}`} onClick={() => setDialog({ action: 'edit', event })}>
                <Pencil size={17} />
              </button>
              <button className="icon-button" title="Delete event" aria-label={`Delete ${event.name}`} onClick={() => setDialog({ action: 'delete', event })}>
                <Trash2 size={17} className="text-red-700" />
              </button>
            </div>
          </li>
        ))}
      </ul>
      {dialog && <EventDialog {...dialog} onClose={() => setDialog(null)} onChanged={onChanged} />}
    </>
  )
}
