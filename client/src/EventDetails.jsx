import {
  ArrowLeft, ArrowRight, ArrowUpRight, CalendarPlus, Clock3, Languages, MapPin, Users,
} from 'lucide-react'
import { addToCalendar } from './calendar'
import { EventCard, SaveButton } from './EventCard'
import { bookingBlock, cover, money, timeLabel } from './format'
import './details.css'

function duration(minutes) {
  const hours = Math.floor(minutes / 60)
  const remainder = minutes % 60
  return [hours && hours + ' hr', remainder && remainder + ' min'].filter(Boolean).join(' ')
}

function EventBill({ event }) {
  return <header className="show-bill">
    <div className="show-art">
      <img src={cover(event)} fetchPriority="high" alt="" />
      <span className="eyebrow"><span aria-hidden="true">✳</span>{event.category}</span>
    </div>
    <h1 className={event.name.length > 25 ? 'long' : ''}>{event.name}</h1>
    {event.performer && <p className="show-artist"><span>With</span> {event.performer}</p>}
    <ul className="show-facts">
      <li><Clock3 />{duration(event.duration_minutes || 120)}</li>
      {event.language && <li><Languages />{event.language}</li>}
      {event.age_limit && <li><Users />{event.age_limit}</li>}
    </ul>
  </header>
}

function TicketPanel({ event, now, select }) {
  const start = new Date(event.starts_at)
  const blocked = bookingBlock(event, now)
  const reserved = event.seating === 'reserved'
  const action = event.has_hold ? 'Resume checkout' : reserved ? 'Choose seats' : 'Book tickets'
  const prices = reserved
    ? Object.entries(event.prices || { Standard: event.price_paise }).sort((a, b) => a[1] - b[1])
    : [['General admission', event.price_paise]]
  const directions = 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(event.venue)

  return <aside className="ticket-panel" aria-label="Event tickets">
    <div className="show-schedule">
      <time dateTime={event.starts_at}>
        <span className="show-date">
          <strong>{start.getDate()}</strong>
          {start.toLocaleDateString('en-IN', { month: 'short' })}
        </span>
        <span>
          <strong>{start.toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</strong>
          {timeLabel(event.starts_at)}
        </span>
      </time>
      <div className="show-venue">
        <MapPin size={22} />
        <div>
          <strong>{event.venue}</strong>
          <a className="link" href={directions} target="_blank" rel="noreferrer">
            Get directions <ArrowUpRight size={15} />
          </a>
        </div>
      </div>
    </div>
    <div className="ticket-prices">
      <div className="show-stock">
        <h2>Tickets</h2>
        {!blocked && <span>{event.has_hold ? 'On hold for you' : event.seats_available + ' available'}</span>}
      </div>
      <dl>
        {prices.map(([section, price]) => <div key={section}>
          <dt>{section}</dt>
          <dd>{money(price)}</dd>
        </div>)}
      </dl>
      <div className="show-book">
        <div>
          {prices.length > 1 && prices[0][1] > 0 && <span>From</span>}
          <strong>{money(prices[0]?.[1] ?? event.price_paise)}</strong>
        </div>
        <button className="button primary" disabled={!!blocked} onClick={() => select(event)}>
          {blocked || action}{!blocked && <ArrowRight size={18} />}
        </button>
      </div>
      <p>Cancel in My bookings until check-in or the start time, whichever comes first.</p>
    </div>
  </aside>
}

export default function EventDetails({ event, events, now, select, onChanged }) {
  const options = events.filter(item => item.id !== event.id && !bookingBlock(item, now))
  const similar = options.filter(item => item.category === event.category)
  const related = [...similar, ...options.filter(item => item.category !== event.category)].slice(0, 4)

  return <div className="event-details">
    <div className="show-tools">
      <a href="#discover"><ArrowLeft size={17} />Back to events</a>
      <button type="button" onClick={() => addToCalendar(event)} aria-label="Add to calendar" title="Add to calendar">
        <CalendarPlus size={18} /><span>Add to calendar</span>
      </button>
      <div><SaveButton event={event} onChanged={onChanged} /></div>
    </div>
    <div className="show-layout">
      <EventBill event={event} />
      <TicketPanel event={event} now={now} select={select} />
      {event.description && <section className="show-about">
        <h2>About this event</h2>
        <p>{event.description}</p>
      </section>}
    </div>
    {related.length > 0 && <section className="show-more">
      <h2>More events to explore</h2>
      <div className="event-grid">
        {related.map(item => <EventCard key={item.id} event={item} now={now} select={select} onChanged={onChanged} />)}
      </div>
    </section>}
  </div>
}
