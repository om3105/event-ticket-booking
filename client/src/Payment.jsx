import { useState } from 'react'
import {
  ArrowRight, CalendarDays, Check, ChevronDown, CreditCard, Landmark, MapPin, Pencil,
  QrCode, Smartphone, Ticket, Timer, X,
} from 'lucide-react'
import { cover, duration, eventTime, money } from './format'
import { Logo } from './ui'
import './payment.css'

const methods = [
  { id: 'upi', label: 'UPI', hint: 'Pay with a UPI app', icon: Smartphone },
  { id: 'card', label: 'Card', hint: 'Credit or debit card', icon: CreditCard },
  { id: 'netbanking', label: 'Net banking', hint: 'Pay through your bank', icon: Landmark },
]

function PaymentHeader({ heading, clock, close, busy }) {
  return <header className="pay-header">
    <div className="pay-bar">
      <Logo />
      <div className="pay-steps">
        <span><Check size={14} /> Tickets</span>
        <h2 ref={heading} id="checkout-title" tabIndex={-1} aria-current="step">Review booking</h2>
        <span>Confirmation</span>
      </div>
      <div className="pay-controls">
        <span role="timer" className={clock.startsWith('0:') ? 'error' : ''}>
          <Timer size={18} /> Held for {clock}
        </span>
        <button aria-label="Close" disabled={busy} onClick={close}><X size={21} /></button>
      </div>
    </div>
  </header>
}

function BookingDetails({ event, startsAt, hold, edit, busy }) {
  const facts = [event.category, event.language, event.duration_minutes && duration(event.duration_minutes), event.age_limit]
  const reserved = hold.seats.length > 0
  return <section className="pay-ticket" aria-label="Booking details">
    <div className="pay-event">
      <img src={cover(event)} alt="" />
      <div>
        <p className="pay-facts">{facts.filter(Boolean).join(' · ')}</p>
        <h3>{event.name}</h3>
        {event.performer && <p className="muted">{event.performer}</p>}
      </div>
      <div className="pay-when">
        <time dateTime={startsAt}><CalendarDays />{eventTime(startsAt)}</time>
        <p><MapPin />{event.venue}</p>
      </div>
    </div>
    <div className="pay-stub">
      <Ticket size={23} />
      <div>
        <strong>{reserved ? hold.section : 'General admission'} · {hold.tickets} {hold.tickets === 1 ? 'ticket' : 'tickets'}</strong>
        {reserved && <p>Seats {hold.seats.join(', ')}</p>}
      </div>
      <button className="link" aria-label="Edit selection" disabled={busy} onClick={edit}>
        <Pencil size={15} /> Edit
      </button>
    </div>
  </section>
}

function PaymentMethods({ method, choose, simulate, busy }) {
  return <section className="pay-methods">
    <h3>Payment method</h3>
    <div role="group" aria-label="Payment method">
      {methods.map(option => {
        const { id, label, hint, icon: Icon } = option
        return <button key={id} aria-label={label} disabled={busy} aria-pressed={method.id === id}
          onClick={() => choose(option)}>
          <Icon size={21} />
          <span>{label}<small>{hint}</small></span>
          <span className="pay-radio" aria-hidden="true" />
        </button>
      })}
    </div>
    <div className="pay-demo">
      <p>Demo payment. No money will be charged.</p>
      {simulate && <button disabled={busy} onClick={simulate}>Simulate failure</button>}
    </div>
  </section>
}

function TicketCost({ hold }) {
  const unit = hold.unit_price_paise ? money(hold.unit_price_paise) : '₹0'
  const cost = <><span>{hold.tickets} {hold.tickets === 1 ? 'ticket' : 'tickets'} × {unit}</span>
    <strong>{money(hold.total_price_paise)}</strong></>
  if (hold.seats.length < 2) return <div className="pay-line">{cost}</div>
  return <details>
    <summary className="pay-line">{cost}<ChevronDown size={16} /></summary>
    {hold.seats.map(seat => <div key={seat} className="pay-line">
      <span>{hold.section} · Seat {seat}</span><span>{unit}</span>
    </div>)}
  </details>
}

function PriceBreakdown({ hold }) {
  return <section className="pay-bill" aria-label="Price breakdown">
    <h3>Price breakdown</h3>
    <TicketCost hold={hold} />
    <div className="pay-line"><span>Booking fee</span><span>₹0</span></div>
    <div className="pay-line"><span>Digital delivery</span><span>₹0</span></div>
    <div className="pay-line"><span>Additional taxes</span><span>₹0</span></div>
    <div className="pay-line pay-total"><strong>Total payable</strong><strong>{money(hold.total_price_paise)}</strong></div>
  </section>
}

function TicketDelivery({ email }) {
  return <>
    <section className="pay-delivery">
      <QrCode size={22} />
      <div>
        <h3>Mobile ticket</h3>
        <p>{email}</p>
        <p>Your QR ticket will appear in <b>My bookings</b>.</p>
      </div>
    </section>
    <p className="pay-policy">You can cancel in My bookings until check-in or the start time, whichever comes first.</p>
  </>
}

export default function Payment({ event, startsAt, email, heading, hold, clock, pending, error, pay, edit, close }) {
  const [method, choose] = useState(methods[0])
  const [failed, setFailed] = useState(false)
  const free = hold.total_price_paise === 0
  const busy = !!pending

  async function simulate() {
    await pay('failure')
    setFailed(true)
  }

  return <div className="pay-page">
    <PaymentHeader heading={heading} clock={clock} close={close} busy={busy} />
    <div className="pay-scroll">
      <div className="pay-layout">
        <div className="pay-main">
          <BookingDetails event={event} startsAt={startsAt} hold={hold} edit={edit} busy={busy} />
          {free ? <TicketDelivery email={email} />
            : <PaymentMethods method={method} choose={choose} busy={busy} simulate={!failed && simulate} />}
        </div>
        <div className="pay-side">
          <div className="pay-summary">
            <PriceBreakdown hold={hold} />
            <footer className="pay-action">
              {error ? <p className="error" role="alert">{error}</p> : failed && !busy &&
                <p className="error" role="alert">Demo payment declined. Your tickets are still held.</p>}
              <div>
                <strong>{money(hold.total_price_paise)}</strong>
                <span>{free ? 'No payment needed' : method.label + ' · Demo'}</span>
              </div>
              <button className="button primary" disabled={busy} onClick={() => pay(free ? 'free' : method.id)}>
                {pending === 'payment' ? 'Processing…' : failed ? 'Retry payment' : 'Confirm booking'}
                <ArrowRight size={18} />
              </button>
            </footer>
          </div>
          {!free && <TicketDelivery email={email} />}
        </div>
      </div>
    </div>
  </div>
}
