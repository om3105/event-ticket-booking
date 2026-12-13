import { useState } from 'react'
import { ArrowUpRight, CalendarDays, Heart, MapPin } from 'lucide-react'
import { bookingBlock, cover, eventTime, money } from './format'
import { api } from './api'

export function Price({ event }) {
  const tiered = event.price_paise > 0 && Object.keys(event.prices ?? {}).length > 1
  return <>{tiered && <span className="text-sm font-normal">From </span>}{money(event.price_paise)}</>
}

export function SaveButton({ event, onChanged }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function toggle() {
    setBusy(true)
    setError('')
    try {
      await api('/events/' + event.id + '/saved', { method: event.saved ? 'DELETE' : 'PUT' })
      onChanged(event.saved ? 'Removed from saved events.' : 'Added to saved events.')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  const label = (event.saved ? 'Unsave ' : 'Save ') + event.name
  return <>
    <button className="save-show" title={label} aria-label={label} aria-pressed={event.saved} disabled={busy} onClick={toggle}>
      <Heart size={19} fill={event.saved ? 'currentColor' : 'none'} />
    </button>
    {error && <span className="save-error" role="alert">{error}</span>}
  </>
}

export function EventCard({ event, now, select, onChanged }) {
  const blocked = bookingBlock(event, now)
  const date = new Date(event.starts_at)
  return (
    <article className="event">
      <div className="event-image">
        <a href={'#event/' + event.id} aria-label={'Details for ' + event.name}>
          <img src={event.code === 'NEON' ? '/photos/dj.jpg' : cover(event)} alt="" loading="lazy" />
          <time className="date-stamp" dateTime={event.starts_at}>
            <strong>{date.getDate()}</strong>
            {date.toLocaleDateString('en-IN', { month: 'short' })}
          </time>
        </a>
        <SaveButton event={event} onChanged={onChanged} />
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="eyebrow wrap-anywhere">{event.category}</span>
        {!blocked && !event.has_hold && event.seats_available <= 5 && <span className="last-seats">Only {event.seats_available} left</span>}
      </div>
      <h3><a href={'#event/' + event.id}>{event.name}</a></h3>
      <p className="detail"><CalendarDays />{eventTime(event.starts_at)}</p>
      <p className="detail"><MapPin />{event.venue}</p>
      <div className="mt-auto flex items-center justify-between pt-4">
        <strong className="text-lg tracking-tight"><Price event={event} /></strong>
        <button className="button book" disabled={!!blocked} onClick={() => select(event)}>
          {blocked || (event.has_hold ? 'Resume' : 'Book')}{!blocked && <ArrowUpRight size={16} />}
        </button>
      </div>
    </article>
  )
}
