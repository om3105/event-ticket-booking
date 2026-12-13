import { useState } from 'react'
import { ArrowUpRight, CalendarDays, ChevronLeft, ChevronRight, MapPin, Search, SlidersHorizontal, X } from 'lucide-react'
import { bookingBlock, cover, eventTime, searchQuery } from './format'
import { Modal, Problem } from './ui'
import { EventCard, Price, SaveButton } from './EventCard'
import Checkout from './Checkout'
import EventDetails from './EventDetails'
import { useResource } from './useResource'

function Featured({ events, select, onChanged }) {
  const [slide, setSlide] = useState(0)
  const index = slide % events.length
  const event = events[index]
  const count = events.length
  const step = delta => setSlide((index + delta + count) % count)
  return (
    <section className="spotlight" aria-label="Featured events">
      <div className="feature-copy" aria-live="polite">
        <span className="eyebrow"><span className="spark" aria-hidden="true">✳</span> Featured event</span>
        <h2 className={event.name.length > 17 ? 'long' : ''}><a href={'#event/' + event.id}>{event.name}</a></h2>
        <div className="feature-detail"><CalendarDays size={17} />{eventTime(event.starts_at)}</div>
        <div className="feature-detail"><MapPin size={17} />{event.venue}</div>
        <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2">
          <button className="button paper" onClick={() => select(event)}>{event.has_hold ? 'Resume checkout' : 'Book tickets'} <ArrowUpRight size={18} /></button>
          <a className="show-link" href={'#event/' + event.id}>Details</a>
          <strong className="text-lg"><Price event={event} /></strong>
        </div>
      </div>
      <div className="feature-photo">
        <a href={'#event/' + event.id} aria-label={'Explore ' + event.name}>
          <img src={cover(event)} alt="" fetchPriority="high" />
        </a>
        <SaveButton event={event} onChanged={onChanged} />
        {count > 1 && <div className="slide-control">
          <button aria-label="Previous featured event" onClick={() => step(-1)}><ChevronLeft size={19} /></button>
          <span>0{index + 1} / 0{count}</span>
          <button aria-label="Next featured event" onClick={() => step(1)}><ChevronRight size={19} /></button>
        </div>}
      </div>
    </section>
  )
}

function FilterDialog({ current, close, apply }) {
  const [error, setError] = useState('')
  const dateField = {
    type: 'date', min: '0001-01-01', max: '9999-12-31',
    onInvalid: () => setError('Enter a valid date with a year between 0001 and 9999.'),
    onChange: () => setError(''),
  }
  function submit(event) {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.currentTarget))
    if (data.from && data.to && data.from > data.to) return setError('End date must be on or after the start date.')
    if (data.min && data.max && Number(data.min) > Number(data.max)) return setError('Maximum price must be at least the minimum price.')
    apply(data)
  }
  return (
    <Modal title="Filters" onClose={close}>
      <form onSubmit={submit} className="space-y-5">
        <label className="field">Venue<input name="venue" defaultValue={current.venue} placeholder="Venue or city" /></label>
        <div className="filter-fields">
          <label className="field">From date<input {...dateField} name="from" defaultValue={current.from} /></label>
          <label className="field">To date<input {...dateField} name="to" defaultValue={current.to} /></label>
          <label className="field">Minimum price (₹)<input type="number" name="min" min="0" step="0.01" defaultValue={current.min} placeholder="0" /></label>
          <label className="field">Maximum price (₹)<input type="number" name="max" min="0" step="0.01" defaultValue={current.max} placeholder="Any" /></label>
        </div>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="flex justify-between gap-3">
          <button type="button" className="link" onClick={() => apply({})}>Clear filters</button>
          <button className="button primary">Apply filters</button>
        </div>
      </form>
    </Modal>
  )
}

export default function Discover({ events, email, now, onChanged, version, savedOnly, eventId }) {
  const [selected, setSelected] = useState(null)
  const props = { now, onChanged, select: setSelected }
  const event = events.find(item => item.id === eventId)
  const saved = events.filter(item => item.saved)
  return <>
    {eventId ? event ? <EventDetails key={eventId} event={event} events={events} {...props} />
      : <div className="empty"><h1>Event no longer available</h1><a className="link" href="#discover">Back to events</a></div>
      : savedOnly ? <>
        <h1 className="page-title mb-7">Saved events</h1>
        {!saved.length && <div className="empty">
          <h2>No saved events yet</h2><p>Tap the heart on an event to keep it here.</p>
          <a className="button primary" href="#discover">Explore events</a>
        </div>}
        <div className="event-grid">{saved.map(item => <EventCard key={item.id} event={item} {...props} />)}</div>
      </> : <Listings events={events} version={version} {...props} />}
    {selected && <Checkout event={selected} email={email} now={now} onClose={() => setSelected(null)} onChanged={onChanged} />}
  </>
}

function Listings({ events, now, onChanged, version, select }) {
  const [name, setName] = useState('')
  const [category, setCategory] = useState('')
  const [filters, setFilters] = useState({})
  const [filterOpen, setFilterOpen] = useState(false)
  const query = searchQuery({ ...filters, name, category })
  const result = useResource(query ? '/events/search?' + query : null, version, name ? 250 : 0)
  const listing = query ? result.data : events
  const feature = events.filter(event => !bookingBlock(event, now)).slice(0, 3)
  const categories = [...new Set(events.map(event => event.category))]
  const count = Object.values(filters).filter(Boolean).length
  function clear() {
    setName('')
    setCategory('')
    setFilters({})
  }
  return (
    <>
      {!query && feature.length > 0 && <Featured events={feature} select={select} onChanged={onChanged} />}
      <div className="discover-tools">
        <h1 className="page-title">Upcoming events</h1>
        <div className="search-tools">
          <label className="search">
            <Search size={18} />
            <input type="search" aria-label="Search events" placeholder="Search events" value={name} onChange={event => setName(event.target.value)} />
          </label>
          <button className="button secondary" onClick={() => setFilterOpen(true)}>
            <SlidersHorizontal size={16} /> Filters{count ? ' (' + count + ')' : ''}
          </button>
        </div>
      </div>
      <div className="category-bar">
        <div className="categories" role="group" aria-label="Categories">
          {['', ...categories].map(item => <button key={item} aria-pressed={category === item}
            onClick={() => setCategory(item)}>{item || 'All events'}</button>)}
        </div>
        {query && <button className="link flex shrink-0 items-center gap-1 text-sm" onClick={clear}><X size={15} /> Clear filters</button>}
      </div>
      {query && result.pending ? <p className="empty" role="status">Searching…</p>
        : query && result.error ? <Problem error={result.error} retry={() => onChanged()} />
        : !listing.length ? <div className="empty"><CalendarDays size={30} />
          <h2>{query ? 'No matching events' : 'No upcoming events'}</h2>
          <p>{query ? 'Try a different search or clear the filters.' : 'Check back soon for new dates.'}</p>
        </div>
        : <div className="event-grid">
          {listing.map(event => <EventCard key={event.id} event={event} now={now} select={select} onChanged={onChanged} />)}
        </div>}
      {filterOpen && <FilterDialog current={filters} close={() => setFilterOpen(false)} apply={values => {
        setFilters(values)
        setFilterOpen(false)
      }} />}
    </>
  )
}
