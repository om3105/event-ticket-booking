import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, RotateCw, TicketCheck, X } from 'lucide-react'
import { api } from './api'
import { cover, eventTime, money } from './format'
import { bestSeats, holdClock, sectionsFor } from './seating'
import { Venue, Quantity } from './Venue'
import Payment from './Payment'
import './checkout.css'

function initialChoice(plan, previous) {
  const count = previous?.tickets || 1
  if (plan.mode === 'general') return { tickets: Math.min(plan.available, count), seats: [] }
  const sections = sectionsFor(plan.seats)
  const tier = sections.find(item => item.name === (previous?.section || 'Standard') && item.open)
    || sections.find(item => item.open) || sections[0]
  const tickets = Math.min(count, tier?.open || 0, 10)
  const retained = previous?.seats?.length === tickets && previous.seats.every(id =>
    plan.seats.some(seat => seat.id === id && seat.section === tier.name && seat.status === 'available'))
  const seats = retained ? previous.seats : bestSeats(plan.seats, tier?.name, tickets)
  return { tickets, seats, section: tier?.name, suggested: !retained }
}

function GeneralAdmission({ plan, choice, change, busy, onContinue, refresh, error, started }) {
  const { tickets } = choice
  const price = plan.price_paise
  const valid = Number.isInteger(tickets) && tickets >= 1 && tickets <= plan.available
  return <fieldset disabled={busy} className="choice-controls">
    <div className="order-line">
      <div className="ticket-stock">
        <div><strong>Tickets</strong><p className="muted">{plan.available} available</p></div>
        <button className="checkout-refresh" onClick={refresh} title="Refresh availability" aria-label="Refresh availability">
          <RotateCw size={16} />
        </button>
      </div>
      <Quantity count={tickets} max={plan.available} change={count => change({ tickets: count, seats: [] })} />
    </div>
    <div className="choice-recap order-line" aria-live="polite">
      <span className="muted">{valid ? tickets + ' × ' : ''}{money(price)}</span>
      <strong className="order-total">{valid ? money(tickets * price) : '—'}</strong>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {!valid && plan.available > 0 && <p className="error" role="alert">Choose a whole number from 1 to {plan.available}.</p>}
    {!plan.available || started
      ? <p role="status">{started ? 'This event has started.' : 'No tickets available.'}</p>
      : <button className="button primary" disabled={!valid} onClick={() => onContinue(price)}>
        {busy ? 'Holding tickets…' : 'Continue'}<ArrowRight size={17} />
      </button>}
  </fieldset>
}

function scheduleNotice(previous, current) {
  if (previous.venue === current.venue && previous.starts_at === current.starts_at) return ''
  return 'The venue or start time changed. Review the new details before continuing.'
}

export default function Checkout({ event: listing, email, now, onClose, onChanged }) {
  const dialog = useRef(null)
  const heading = useRef(null)
  const [plan, setPlan] = useState(null)
  const [choice, setChoice] = useState(null)
  const [hold, setHold] = useState(null)
  const [booking, setBooking] = useState(null)
  const [uncertain, setUncertain] = useState(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState('loading')
  const schedule = hold ?? plan ?? listing
  const event = { ...listing, venue: schedule.venue, starts_at: schedule.starts_at }
  const path = '/events/' + listing.id
  const clock = hold && holdClock(hold, now - hold.receivedAt)
  const expired = clock === '0:00' && pending !== 'payment'
  const started = Date.parse(event.starts_at) <= now
  const picking = !hold && !booking && !uncertain && plan
  const showMap = picking && plan.mode === 'reserved'
  const reviewing = hold && !expired && !booking && !uncertain
  const title = booking ? 'Booking confirmed' : uncertain ? 'Check your booking'
    : hold ? expired ? 'Hold expired' : 'Review booking'
    : !plan ? 'Book tickets' : showMap ? 'Choose seats' : 'General admission'

  const change = useCallback(next => {
    setChoice(next)
    setError('')
  }, [])

  async function refresh(message = '', signal) {
    setPending('loading')
    setError(message)
    try {
      const latest = await api(path + '/seats', { signal })
      if (signal?.aborted) return
      setError(scheduleNotice(event, latest) || message)
      setPlan(latest)
      const active = latest.active_hold
      setHold(active ? { ...active, receivedAt: Date.now() } : null)
      setChoice(active ? { tickets: active.tickets, seats: active.seats, section: active.section } : initialChoice(latest, choice))
    } catch (err) {
      if (signal?.aborted) return
      setPlan(null)
      setHold(null)
      setError(err.message)
    } finally {
      if (!signal?.aborted) setPending('')
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    const element = dialog.current
    element.showModal()
    refresh('', controller.signal)
    return () => {
      controller.abort()
      element.close()
    }
  }, [])

  useEffect(() => {
    dialog.current.scrollTop = 0
    heading.current.focus({ preventScroll: true })
  }, [title])

  async function reserve(price) {
    if (pending || started) return
    setPending('holding')
    setError('')
    try {
      const held = await api(path + '/holds', {
        method: 'POST',
        body: { tickets: choice.tickets, seats: choice.seats, expected_unit_price_paise: price },
      })
      setError(scheduleNotice(event, held))
      setHold({ ...held, receivedAt: Date.now() })
      setPending('')
    } catch (err) {
      await refresh(err.outcomeUnknown ? 'Check your selection before continuing.' : err.message)
    }
  }

  async function release() {
    if (!hold || expired) return
    try {
      await api('/holds/' + hold.id, { method: 'DELETE' })
    } catch (err) {
      if (err.status !== 404) throw err
    }
  }

  async function edit(message = '') {
    setPending('editing')
    try {
      await release()
    } catch {
      message = 'Couldn’t verify release. Refresh to check your tickets.'
    }
    setUncertain(null)
    await refresh(message)
  }

  async function pay(method) {
    if (pending) return
    setPending('payment')
    setError('')
    try {
      if (!uncertain && method !== 'free') await new Promise(resolve => setTimeout(resolve, 550))
      if (method === 'failure') return
      const result = await api(path + '/book', {
        method: 'POST',
        // Timing out does not undo a server commit. Retry only with this hold ID.
        signal: AbortSignal.timeout?.(10000),
        body: {
          tickets: hold.tickets, hold_id: hold.id, payment_method: method,
          expected_unit_price_paise: hold.unit_price_paise,
        },
      })
      setUncertain(null)
      setBooking(result)
    } catch (err) {
      if (err.outcomeUnknown) setUncertain(method)
      else if (err.status === 404 || err.status === 409) await edit(err.message)
      else setError(err.message)
    } finally {
      setPending('')
    }
  }

  async function close(viewBookings = false) {
    if (pending && pending !== 'loading') return
    setPending('closing')
    let message
    try {
      if (!booking && !uncertain) await release()
    } catch {
      message = 'Tickets will be released when the hold expires.'
    }
    onClose()
    onChanged(message)
    if (viewBookings) location.hash = 'bookings'
  }

  return <dialog ref={dialog} className={showMap ? 'checkout venue' : reviewing ? 'checkout payment' : 'checkout'} aria-labelledby="checkout-title"
    onCancel={e => { e.preventDefault(); close() }}
    onClick={e => { if (e.target === dialog.current) close() }}>
    {showMap ? <Venue event={event} plan={plan}
      heading={heading} choice={choice} change={change} busy={!!pending}
      started={started} error={error} onContinue={reserve}
      refresh={() => refresh()} close={() => close()} />
      : reviewing ? <Payment event={event} email={email}
        heading={heading} hold={hold} clock={clock} pending={pending} error={error}
        pay={pay} edit={() => edit()} close={() => close()} />
      : <div>
      <header className="checkout-header">
        <h2 ref={heading} id="checkout-title" tabIndex={-1}>{title}</h2>
        <button className="icon-button" aria-label="Close" disabled={!!pending && pending !== 'loading'} onClick={() => close()}><X size={18} /></button>
      </header>
      <div className="checkout-event">
        <img src={cover(event)} alt="" />
        <div>
          <strong>{event.name}</strong>
          <p>{eventTime(event.starts_at)} · {event.venue}</p>
        </div>
      </div>
      {booking || uncertain ? <div className="checkout-note">
        {booking ? <div role="status">
          <TicketCheck size={32} />
          <strong>{booking.tickets} {booking.tickets === 1 ? 'ticket' : 'tickets'} · {money(booking.total_price_paise)}</strong>
          {hold.seats.length > 0 && <p>Seats {hold.seats.join(', ')}</p>}
          <p className="muted">Ref. {booking.id.slice(0, 8).toUpperCase()}</p>
        </div> : <>
          <p role="alert">Confirmation hasn’t arrived. Select “Check booking” to retry with the same reservation, or look in My bookings.</p>
          <button className="button secondary" disabled={!!pending} onClick={() => pay(uncertain)}>
            {pending ? 'Checking…' : 'Check booking'}
          </button>
        </>}
        <button className="button primary" disabled={!!pending} onClick={() => close(true)}>View my bookings</button>
      </div> : expired ? <div className="checkout-note">
        <p role="alert">Your tickets have been released. Check availability to try again.</p>
        <button className="button primary" disabled={!!pending} onClick={() => edit()}>Choose again</button>
      </div> : plan ? <GeneralAdmission plan={plan} choice={choice} busy={!!pending} onContinue={reserve} started={started}
          refresh={() => refresh()} error={error} change={change} />
        : <div className="checkout-note">{pending ? <p role="status">Checking availability…</p> : <>
          <p role="alert" className="error">{error}</p>
          <button className="button secondary" onClick={() => refresh()}>Refresh availability</button>
        </>}</div>}
    </div>}
  </dialog>
}
