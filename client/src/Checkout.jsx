import { memo, useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft, ArrowRight, CreditCard, Landmark, Minus, Plus, RotateCw,
  Smartphone, TicketCheck, Timer, Users, X,
} from 'lucide-react'
import { api } from './api'
import { cover, eventTime, money } from './format'
import { bestSeats, holdClock, seatRows } from './seating'
import './checkout.css'

function sectionsFor(seats) {
  const sections = new Map()
  for (const { section, price_paise, status } of seats) {
    if (!sections.has(section)) sections.set(section, { name: section, price: price_paise, open: 0 })
    if (status === 'available') sections.get(section).open++
  }
  return [...sections.values()]
}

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

function Quantity({ count, max, change }) {
  return <div className="quantity">
    <button type="button" aria-label="Remove ticket" disabled={count <= 1} onClick={() => change(count - 1)}>
      <Minus size={16} />
    </button>
    <input aria-label="Ticket quantity" type="number" min={1} max={max} value={count} required
      onChange={e => change(e.target.value === '' ? '' : Number(e.target.value))} />
    <button type="button" aria-label="Add ticket" disabled={count >= max} onClick={() => change(Number(count) + 1)}>
      <Plus size={16} />
    </button>
  </div>
}

const SeatMap = memo(function SeatMap({ inventory, choice, max, change }) {
  const container = useRef(null)
  const { section, seats, suggested } = choice
  const rows = seatRows(inventory, section)
  const buttons = rows.flat()
  const first = buttons.find(seat => seats.includes(seat.id))
    || buttons.find(seat => seat.status === 'available')
  useEffect(() => {
    if (!suggested) return
    const list = container.current
    const seat = list.querySelector('[aria-pressed=true]')
    if (!seat) return
    const { top, bottom } = list.getBoundingClientRect()
    const box = seat.getBoundingClientRect()
    if (box.top < top || box.bottom > bottom) list.scrollTop += box.top - top - list.clientHeight / 3
  }, [seats, suggested])

  function select(id) {
    const selected = seats.includes(id)
    const next = selected ? seats.filter(item => item !== id) : [...(suggested ? [] : seats), id]
    if (next.length <= max) change({ section, seats: next, tickets: next.length || 1, suggested: false })
  }

  function navigate(e, seat) {
    const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -10, ArrowDown: 10 }[e.key]
    if (!offset) return
    e.preventDefault()
    for (let i = buttons.indexOf(seat) + offset; buttons[i]; i += offset) {
      if (buttons[i].status === 'available') {
        container.current.querySelectorAll('button')[i].focus()
        return
      }
    }
  }

  return <div className="seating-plan">
    <div className="stage" aria-hidden="true">
      <svg viewBox="0 0 300 20" preserveAspectRatio="none">
        <path d="M4 18 Q150 -10 296 18" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
      </svg>
      Stage
    </div>
    <div className="seat-rows" ref={container} key={section} role="group" aria-label={section + ' seats, use arrow keys to move'}>
      {rows.map(row => <div className="seat-row" key={row[0].row}>
        <b aria-hidden="true">{row[0].row}</b>
        {row.map(seat => <button type="button" key={seat.id} className="seat"
          data-status={seat.status} aria-label={'Seat ' + seat.id} aria-pressed={seats.includes(seat.id)}
          aria-description={seat.status === 'available' ? money(seat.price_paise) : seat.status}
          title={seat.id + ' · ' + (seat.status === 'available' ? money(seat.price_paise) : seat.status)}
          disabled={seat.status !== 'available'} tabIndex={seat === first ? 0 : -1}
          onClick={() => select(seat.id)} onKeyDown={e => navigate(e, seat)}>
          {seat.number}
        </button>)}
        <b aria-hidden="true">{row[0].row}</b>
      </div>)}
    </div>
    <div className="seat-key">
      <span>Available</span><span>Selected</span><span>Held</span><span>Booked</span>
    </div>
  </div>
})

function Selection({ plan, choice, change, busy, onContinue, refresh, error, started }) {
  const reserved = plan.mode === 'reserved'
  const sections = sectionsFor(plan.seats)
  const { section, seats, tickets, suggested } = choice
  const tier = sections.find(item => item.name === section)
  const price = tier?.price ?? plan.price_paise
  const max = reserved ? Math.min(tier?.open || 0, 10) : plan.available
  const valid = Number.isInteger(tickets) && tickets >= 1 && tickets <= max
  const picked = !reserved || seats.length === tickets
  const split = reserved && valid && suggested && !picked
  function suggest(count, name = section, allowSplit = false) {
    const selection = reserved ? bestSeats(plan.seats, name, count, allowSplit) : []
    change({ section: name, tickets: count, seats: selection, suggested: true })
  }

  return <fieldset disabled={busy} className={'choice-layout' + (reserved ? ' with-map' : '')}>
    {reserved && <div className="choice-map">
      <div role="group" aria-label="Ticket category" className="seat-categories">
        {sections.map(item => <button key={item.name} type="button"
          aria-label={item.name} aria-pressed={item.name === section} disabled={!item.open}
          onClick={() => suggest(Math.min(item.open, valid ? tickets : 1), item.name)}>
          <b>{item.name}</b>
          <span>{item.open ? money(item.price) : 'Sold out'}</span>
        </button>)}
      </div>
      <SeatMap inventory={plan.seats} choice={choice} max={max} change={change} />
    </div>}
    <div className="choice-controls">
      <div className="order-line">
        <div className="ticket-stock">
          <div><strong>Tickets</strong><p className="muted">{tier?.open ?? plan.available} available</p></div>
          <button className="checkout-refresh" onClick={refresh} title="Refresh availability" aria-label="Refresh availability">
            <RotateCw size={16} />
          </button>
        </div>
        <Quantity count={tickets} max={max} change={suggest} />
      </div>
      {reserved && <>
        <button className="button secondary suggest-seats" disabled={!valid} onClick={() => suggest(tickets, section, split)}>
          <Users size={17} />{split ? 'Allow split seating' : 'Find seats together'}
        </button>
        <p className="choice-hint muted">{split ? 'No adjacent seats left for this group. Allow separate seats or try another section.'
          : 'Tap seats to pick your own. Up to 10 per booking.'}</p>
      </>}
      <div className="choice-recap" aria-live="polite">
        {reserved && <div className="order-line selection-list">
          <span>{suggested ? 'Suggested' : 'Selected'}</span>
          <strong>{seats.join(', ') || 'Pick your seats'}</strong>
        </div>}
        <div className="order-line">
          <span className="muted">{valid ? tickets + ' × ' : ''}{money(price)}</span>
          <strong className="order-total">{valid && picked ? money(tickets * price) : '—'}</strong>
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {!valid && max > 0 && <p className="error" role="alert">Choose a whole number from 1 to {max}.</p>}
      {!max || started
        ? <p role="status">{started ? 'This event has started.' : 'No tickets available.'}</p>
        : <button className="button primary" disabled={!valid || !picked} onClick={() => onContinue(price)}>
          {busy ? 'Holding tickets…' : 'Continue'}<ArrowRight size={17} />
        </button>}
    </div>
  </fieldset>
}

const methods = [
  ['upi', 'UPI', Smartphone],
  ['card', 'Card', CreditCard],
  ['netbanking', 'Net banking', Landmark],
]

function Review({ hold, clock, pay, pending, error }) {
  const [method, setMethod] = useState('upi')
  const [failed, setFailed] = useState(false)
  const free = hold.total_price_paise === 0
  return <fieldset className="order-review" disabled={!!pending}>
    <div className="order-line">
      <strong>{hold.section === 'General' ? 'General admission' : hold.section}</strong>
      <span className="hold-timer" role="timer"><Timer size={16} /> Held for {clock}</span>
    </div>
    {hold.seats.length > 0 && <p className="review-seats">Seats {hold.seats.join(', ')}</p>}
    <div className="order-line muted">
      <span>{hold.tickets} {hold.tickets === 1 ? 'ticket' : 'tickets'} × {money(hold.unit_price_paise)}</span>
      <span>{money(hold.total_price_paise)}</span>
    </div>
    {!free && <div className="order-line muted"><span>Booking fee</span><span>₹0</span></div>}
    <div className="order-line review-total"><b>Total</b><strong className="order-total">{money(hold.total_price_paise)}</strong></div>
    {!free && <>
      <div className="demo-notice"><strong>Simulated payment</strong><p className="muted">No real payment details or charges.</p></div>
      <div className="payment-methods" role="group" aria-label="Payment method">
        {methods.map(([key, label, Icon]) => <button type="button" key={key}
          onClick={() => setMethod(key)} aria-pressed={method === key}>
          <Icon size={19} />{label}
        </button>)}
      </div>
    </>}
    {error ? <p role="alert" className="error">{error}</p> : failed && !pending &&
      <p role="alert" className="error">Demo payment declined. Your tickets are still held. Retry before the timer runs out.</p>}
    <button className="button primary" onClick={() => pay(free ? 'free' : method)}>
      {pending ? 'Processing…' : failed ? 'Retry payment' : 'Confirm booking'}
    </button>
    {!free && !failed && <button className="checkout-refresh" onClick={async () => {
      await pay('failure')
      setFailed(true)
    }}>Simulate failure</button>}
  </fieldset>
}

export default function Checkout({ event, now, onClose, onChanged }) {
  const dialog = useRef(null)
  const heading = useRef(null)
  const [plan, setPlan] = useState(null)
  const [choice, setChoice] = useState(null)
  const [hold, setHold] = useState(null)
  const [booking, setBooking] = useState(null)
  const [uncertain, setUncertain] = useState(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState('loading')
  const path = '/events/' + event.id
  const clock = hold && holdClock(hold, now - hold.receivedAt)
  const expired = clock === '0:00' && pending !== 'payment'
  const started = Date.parse(plan?.starts_at || event.starts_at) <= now
  const picking = !hold && !booking && !uncertain && plan
  const wide = picking && plan.mode === 'reserved'
  const title = booking ? 'Booking confirmed' : uncertain ? 'Check your booking'
    : hold ? expired ? 'Hold expired' : 'Review booking'
    : !plan ? 'Book tickets' : wide ? 'Choose seats' : 'General admission'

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

  return <dialog ref={dialog} className={'checkout' + (wide ? ' checkout-wide' : '')} aria-labelledby="checkout-title"
    onCancel={e => { e.preventDefault(); close() }}
    onClick={e => { if (e.target === dialog.current) close() }}>
    <div>
      <header className="checkout-header">
        {hold && !booking && !uncertain && !expired && <button className="icon-button"
          aria-label="Edit selection" disabled={!!pending} onClick={() => edit()}><ArrowLeft size={18} /></button>}
        <h2 ref={heading} id="checkout-title" tabIndex={-1}>{title}</h2>
        <button className="icon-button" aria-label="Close" disabled={!!pending && pending !== 'loading'} onClick={() => close()}><X size={18} /></button>
      </header>
      <div className="checkout-event">
        <img src={cover(event)} alt="" />
        <div>
          <strong>{event.name}</strong>
          <p>{eventTime(plan?.starts_at || event.starts_at)} · {event.venue}</p>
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
      </div> : hold ? <Review hold={hold} clock={clock} pay={pay} pending={pending} error={error} />
        : plan ? <Selection plan={plan} choice={choice} busy={!!pending} onContinue={reserve} started={started}
          refresh={() => refresh()} error={error} change={change} />
        : <div className="checkout-note">{pending ? <p role="status">Checking availability…</p> : <>
          <p role="alert" className="error">{error}</p>
          <button className="button secondary" onClick={() => refresh()}>Refresh availability</button>
        </>}</div>}
    </div>
  </dialog>
}
