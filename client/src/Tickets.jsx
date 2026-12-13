import { useState } from 'react'
import { Check, Minus, Plus, Ticket } from 'lucide-react'
import { api } from './api'
import { bookingBlock, canCancel, cover, eventTime, money } from './format'
import { Modal } from './ui'

function Summary({ event }) {
  return <div className="flex items-center gap-4">
    <img className="size-18 rounded-lg object-cover" src={cover(event)} alt="" />
    <div className="min-w-0 wrap-anywhere">
      <h3 className="text-lg font-bold">{event.name || event.event_name}</h3>
      <p className="muted text-sm">{eventTime(event.starts_at)}</p>
      <p className="muted text-sm">{event.venue}</p>
    </div>
  </div>
}

export function BookDialog({ event: initialEvent, now, onClose, onChanged }) {
  const [event, setEvent] = useState(initialEvent)
  const [unavailable, setUnavailable] = useState(false)
  const [quantity, setQuantity] = useState(1)
  const [booking, setBooking] = useState(null)
  const [unknown, setUnknown] = useState(false)
  const [needsRefresh, setNeedsRefresh] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const blocked = unavailable ? 'Unavailable' : bookingBlock(event, now)
  const valid = Number.isInteger(quantity) && quantity >= 1 && quantity <= event.seats_available

  async function refreshAvailability(message) {
    setBusy(true)
    try {
      const latest = await api('/events')
      const updated = latest.find(item => item.id === event.id)
      if (updated) setEvent(updated)
      else setUnavailable(true)
      setNeedsRefresh(false)
      setError(updated ? message : 'This event is no longer available.')
    } catch {
      setNeedsRefresh(true)
      setError('Couldn’t check the latest price and seat count. Refresh before booking.')
    } finally {
      setBusy(false)
    }
  }

  async function submit(action) {
    action.preventDefault()
    if (busy || blocked || !valid || needsRefresh || unknown) return
    setBusy(true)
    setError('')
    try {
      const saved = await api('/events/' + event.id + '/book', {
        method: 'POST', body: { tickets: quantity, expected_unit_price_paise: event.price_paise },
      })
      setBooking(saved)
    } catch (err) {
      if (err.status === 409) return await refreshAvailability(err.message)
      if (err.status === 404) setUnavailable(true)
      if (err.outcomeUnknown) setUnknown(true)
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  function close() {
    onClose()
    if (booking || error) onChanged()
  }
  return (
    <Modal title={booking ? 'Booking confirmed' : 'Book tickets'} onClose={close} busy={busy}>
      <Summary event={event} />
      {booking || unknown ? <div className="mt-6 space-y-5">
        {unknown ? <p role="alert">We couldn’t confirm the result. Check My bookings before trying again.</p>
        : <p role="status" className="flex items-center gap-2 rounded-lg bg-green-50 p-4 text-green-900"><Check size={18} />
          {booking.tickets} {booking.tickets === 1 ? 'ticket' : 'tickets'} · {money(booking.total_price_paise)}
        </p>}
        <button className="button primary w-full" onClick={() => { close(); location.hash = 'bookings' }}>View my bookings</button>
      </div> : <form onSubmit={submit}>
        <div className="my-6 flex flex-wrap items-center justify-between gap-3 border-y border-dashed border-black/20 py-5">
          <div><strong>{money(event.price_paise)} per ticket</strong><p className="muted text-sm">{event.seats_available} seats available</p></div>
          <div className="quantity">
            <button type="button" aria-label="Remove ticket" disabled={busy || quantity <= 1} onClick={() => setQuantity(quantity - 1)}><Minus size={16} /></button>
            <input aria-label="Ticket quantity" type="number" min={1} max={event.seats_available} value={quantity} required
              disabled={busy} onChange={change => setQuantity(change.target.value === '' ? '' : Number(change.target.value))} />
            <button type="button" aria-label="Add ticket" disabled={busy || quantity >= event.seats_available} onClick={() => setQuantity(Number(quantity) + 1)}><Plus size={16} /></button>
          </div>
        </div>
        <p className="mb-5 flex justify-between text-lg font-bold">Total <span>{valid ? money(quantity * event.price_paise) : '—'}</span></p>
        {(!valid || error) && <p role="alert" className="error mb-4">{error || 'Enter a whole number within the available seats.'}</p>}
        {needsRefresh ? <button type="button" className="button primary w-full" disabled={busy}
          onClick={() => refreshAvailability('Review the latest total before confirming.')}>
          {busy ? 'Refreshing…' : 'Refresh availability'}
        </button> : <button className="button primary w-full" disabled={busy || !valid || !!blocked}>
          {blocked || (busy ? 'Booking…' : 'Confirm booking')}
        </button>}
      </form>}
    </Modal>
  )
}

function CancelDialog({ booking, now, onClose, onChanged }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function cancel() {
    if (busy) return
    setBusy(true)
    try {
      await api('/bookings/' + booking.id + '/cancel', { method: 'POST' })
      onClose()
      onChanged('Booking cancelled.')
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }
  const eligible = canCancel(booking, now)
  return <Modal title="Cancel booking?" onClose={onClose} busy={busy}>
    <Summary event={booking} />
    <p className="my-5">{eligible
      ? 'Release ' + booking.tickets + (booking.tickets === 1 ? ' ticket' : ' tickets') + ' for booking ' + booking.id.slice(0, 8).toUpperCase() + '? This cannot be undone.'
      : 'The event has already started.'}</p>
    {error && <p role="alert" className="error mb-4">{error}</p>}
    <div className="flex flex-wrap justify-end gap-2">
      <button className="button secondary" disabled={busy} onClick={onClose}>Keep tickets</button>
      <button className="button danger" disabled={busy || !eligible} onClick={cancel}>{busy ? 'Cancelling…' : 'Confirm cancellation'}</button>
    </div>
  </Modal>
}

export function Bookings({ bookings, now, onChanged }) {
  const [selected, setSelected] = useState(null)
  return <>
    <h1 className="page-title mb-7">My bookings</h1>
    {!bookings.length && <div className="empty">
      <Ticket size={32} /><h2>No tickets yet</h2>
      <a href="#discover" className="button primary">Discover events</a>
    </div>}
    <div className="grid gap-5">
      {bookings.map(booking => {
        const active = canCancel(booking, now)
        const cancelled = booking.status === 'cancelled'
        return <article className="ticket-card" key={booking.id}>
          <img src={cover(booking)} alt="" />
          <div className="ticket-copy">
            <span className={'eyebrow ' + (active ? 'text-green-800' : 'muted')}>{cancelled ? 'Cancelled' : active ? 'Confirmed' : 'Started'}</span>
            <h2>{booking.event_name}</h2>
            <p>{eventTime(booking.starts_at)}</p>
            <p>{booking.venue}</p>
          </div>
          <div className="ticket-stub">
            <strong>{booking.tickets} {booking.tickets === 1 ? 'ticket' : 'tickets'} · {money(booking.total_price_paise)}</strong>
            <span className="muted text-sm">Booked {eventTime(booking.booked_at)}</span>
            <span className="font-mono text-xs uppercase">Ref. {booking.id.slice(0, 8)}</span>
            {active && <button className="link mt-2 text-sm" aria-label={'Cancel booking ' + booking.id.slice(0, 8) + ' for ' + booking.event_name}
              onClick={() => setSelected(booking)}>Cancel booking</button>}
          </div>
        </article>
      })}
    </div>
    {selected && <CancelDialog booking={selected} now={now} onClose={() => setSelected(null)} onChanged={onChanged} />}
  </>
}
