import { useState } from 'react'
import { Ticket } from 'lucide-react'
import { api } from './api'
import { canCancel, cover, eventTime, money } from './format'
import { Modal } from './ui'
import { TicketActions } from './Pass'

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
        const state = cancelled ? 'Cancelled' : booking.checked_at ? 'Checked in'
          : booking.event_removed ? 'Event removed' : active ? 'Confirmed' : 'Started'
        const method = { upi: 'UPI', card: 'Card', netbanking: 'Net banking' }[booking.payment_method]
        return <article className="ticket-card" key={booking.id}>
          <img src={cover(booking)} alt="" />
          <div className="ticket-copy">
            <span className={'eyebrow ' + (state === 'Confirmed' ? 'text-green-800' : 'muted')}>{state}</span>
            <h2>{booking.event_name}</h2>
            <p>{eventTime(booking.starts_at)}</p>
            <p>{booking.venue}</p>
            {booking.seats?.length > 0 && <strong className="mt-2 text-sm">{booking.section} · {booking.seats.join(', ')}</strong>}
            {!cancelled && !booking.checked_at && !booking.event_removed && <TicketActions booking={booking} />}
          </div>
          <div className="ticket-stub">
            <strong>{booking.tickets} {booking.tickets === 1 ? 'ticket' : 'tickets'} · {money(booking.total_price_paise)}</strong>
            <span className="muted text-sm">Booked {eventTime(booking.booked_at)}</span>
            {method && <span className="muted text-sm">{method} · Demo payment</span>}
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
