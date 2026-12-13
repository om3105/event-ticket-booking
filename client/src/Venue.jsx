import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft, ArrowRight, Maximize, Minus, Plus, RotateCw, Users,
} from 'lucide-react'
import { cover, eventTime, money } from './format'
import { aisleBefore, bestSeats, seatRows, sectionsFor } from './seating'
import './venue.css'

export function Quantity({ count, max, change }) {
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

function Stage() {
  return <div className="venue-stage" aria-label="Stage">
    <svg viewBox="0 0 400 42" preserveAspectRatio="none" aria-hidden="true">
      <path d="M1 0H399L383 30Q200 4 17 30Z" fill="currentColor" opacity=".09" />
      <path d="M17 30Q200 4 383 30" stroke="currentColor" strokeWidth="3" strokeLinecap="round" fill="none" />
    </svg>
    <span>Stage</span>
  </div>
}

// Scale the whole room as a unit. Extra-large venues scroll at a readable minimum size.
function useMapSize(viewport, rows, tiers, zoom) {
  const [bounds, setBounds] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const box = viewport.current
    const measure = () => setBounds({ width: box.clientWidth, height: box.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [viewport])

  const narrow = bounds.width <= 620
  const compact = bounds.height < 490
  const spacious = !narrow && bounds.height >= 655
  const stage = compact ? 26 : spacious ? 56 : 40
  const divider = compact ? 24 : spacious ? 42 : 34
  const padding = compact ? 6 : spacious ? 22 : 12
  const space = bounds.height - padding - stage - tiers * divider
  const fit = Math.max(1, Math.floor(space / Math.max(1, rows)))
  const minPitch = rows > 18 ? 24 : 10
  const pitch = Math.min(narrow ? 40 : 52, zoom < 0 ? fit : Math.max(minPitch, fit))
  const width = Math.min(60, Math.floor((bounds.width - padding) / 13))
  const cell = Math.min(width, Math.max(narrow ? 28 : 46, pitch * 1.75))
  const scale = 1.42 ** Math.max(0, zoom)
  return {
    '--pitch': Math.round(pitch * scale) + 'px',
    '--cell': Math.round(cell * scale) + 'px',
    '--divider': divider + 'px',
    '--stage': stage + 'px',
    '--map-pad': padding / 2 + 'px',
  }
}

function usePan(viewport) {
  const drag = useRef(null)
  return {
    onPointerDown(e) {
      drag.current = null
      if (e.pointerType !== 'mouse' || e.button !== 0) return
      const { scrollLeft, scrollTop } = viewport.current
      drag.current = { x: e.clientX, y: e.clientY, scrollLeft, scrollTop }
    },
    onPointerMove(e) {
      const start = drag.current
      if (!start || !(e.buttons & 1)) return
      const box = viewport.current
      const dx = e.clientX - start.x
      const dy = e.clientY - start.y
      if (!start.panning && Math.hypot(dx, dy) < 5) return
      if (box.scrollWidth <= box.clientWidth && box.scrollHeight <= box.clientHeight) return
      start.panning = true
      box.setPointerCapture(e.pointerId)
      box.scrollTo(start.scrollLeft - dx, start.scrollTop - dy)
    },
    onClickCapture(e) {
      if (drag.current?.panning && e.detail) e.stopPropagation()
      drag.current = null
    },
    onPointerCancel() { drag.current = null },
  }
}

const Floor = memo(function Floor({ inventory, sections, choice, change, zoom }) {
  const viewport = useRef(null)
  const pan = usePan(viewport)
  const tiers = useMemo(() => sections.map(item => ({
    ...item, rows: seatRows(inventory, item.name),
  })), [inventory, sections])
  const rows = tiers.reduce((sum, item) => sum + item.rows.length, 0)
  const size = useMapSize(viewport, rows, tiers.length, zoom)
  const { seats, section, suggested, tickets } = choice
  const entry = seats[0] || inventory.find(seat => seat.status === 'available')?.id

  const previousZoom = useRef(zoom)
  useLayoutEffect(() => {
    const box = viewport.current
    const resizing = zoom !== previousZoom.current
    previousZoom.current = zoom
    const target = box.querySelector('[aria-pressed=true][data-status]')
    if (target && (resizing || suggested)) {
      const align = resizing ? 'center' : 'nearest'
      target.scrollIntoView({ block: align, inline: align })
    } else if (resizing) {
      box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2
      box.scrollTop = 0
    }
  }, [zoom, suggested, seats, size['--cell'], size['--pitch']])

  function pick(seat) {
    const same = seat.section === section
    let next
    if (seats.includes(seat.id)) next = seats.filter(id => id !== seat.id)
    else next = [...(same && !suggested ? seats : []), seat.id]
    if (next.length > 10) return
    change({ section: seat.section, seats: next, tickets: next.length || 1, suggested: false })
  }

  function navigate(e, seat) {
    const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -10, ArrowDown: 10 }[e.key]
    if (!offset) return
    e.preventDefault()
    for (let i = inventory.indexOf(seat) + offset; inventory[i]; i += offset) {
      if (inventory[i].status === 'available') {
        viewport.current.querySelectorAll('[data-status]')[i].focus()
        return
      }
    }
  }

  return <div ref={viewport} className="venue-viewport" {...pan}>
    <div className="venue-scroll">
      <div className="venue-plan" data-overview={parseInt(size['--pitch']) < 12} style={size}>
        <Stage />
        {tiers.map(tier => <section className="venue-tier" key={tier.name} aria-label={tier.name + ' seats'}>
          <div className="tier-line">
            <button type="button" aria-label={tier.name} aria-pressed={tier.name === section}
              title={tier.open + ' available'} disabled={!tier.open}
              onClick={() => change(suggest(inventory, tier.name, Math.min(tier.open, tickets || 1, 10)))}>
              <strong>{tier.name}</strong><span>{tier.open ? money(tier.price) : 'Sold out'}</span>
            </button>
          </div>
          {tier.rows.map(row => <div className="venue-row" key={row[0].row}>
            <b aria-hidden="true">{row[0].row}</b>
            {row.map(seat => <button key={seat.id} type="button"
              className={'venue-seat' + (aisleBefore(seat, row) ? ' after-aisle' : '')}
              aria-label={'Seat ' + seat.id}
              aria-description={tier.name + ', ' + (seat.status === 'available' ? money(seat.price_paise) : seat.status)}
              title={seat.id + ' · ' + tier.name + ' · ' + (seat.status === 'available' ? money(seat.price_paise) : seat.status)}
              data-status={seat.status} disabled={seat.status !== 'available'}
              aria-pressed={seats.includes(seat.id)} tabIndex={seat.id === entry ? 0 : -1}
              onKeyDown={e => navigate(e, seat)} onClick={() => pick(seat)}>
              <span>{seat.number}</span>
            </button>)}
            <b aria-hidden="true">{row[0].row}</b>
          </div>)}
        </section>)}
      </div>
    </div>
  </div>
})

function suggest(inventory, section, tickets, allowSplit = false) {
  return { section, tickets, seats: bestSeats(inventory, section, tickets, allowSplit), suggested: true }
}

function Zoom({ level, setLevel }) {
  return <div className="venue-zoom" role="group" aria-label="Map scale">
    <button type="button" disabled={level <= 0} title="Zoom out" aria-label="Zoom out" onClick={() => setLevel(level - 1)}><Minus /></button>
    <button type="button" title="Fit map" aria-label="Fit map" onClick={() => setLevel(-1)}><Maximize /></button>
    <button type="button" disabled={level === 3} title="Zoom in" aria-label="Zoom in" onClick={() => setLevel(Math.max(0, level) + 1)}><Plus /></button>
  </div>
}

export function Venue({ event, plan, heading, choice, change, busy, started, error, onContinue, refresh, close }) {
  const [zoom, setZoom] = useState(0)
  const sections = useMemo(() => sectionsFor(plan.seats), [plan.seats])
  const { section, seats, tickets, suggested } = choice
  const tier = sections.find(item => item.name === section)
  const max = Math.min(tier?.open || 0, 10)
  const valid = Number.isInteger(tickets) && tickets >= 1 && tickets <= max
  const ready = valid && tickets === seats.length
  const split = valid && suggested && !ready
  const amount = ready ? money(tier.price * seats.length) : '—'
  const notice = error || (started ? 'This event has started.'
    : !max ? 'No seats available.'
    : !valid ? 'Select between 1 and ' + max + ' tickets.'
    : split ? 'No adjacent seats for this group. Allow separate seats or try another section.'
    : '')
  return <fieldset className="venue-screen" disabled={busy}>
    <header className="venue-header">
      <div className="venue-bar">
        <button type="button" className="venue-back" onClick={close} aria-label="Close" title="Back to events"><ArrowLeft /></button>
        <img src={cover(event)} alt="" />
        <div className="venue-event">
          <h2 id="checkout-title" ref={heading} tabIndex={-1} className="sr-only">Choose seats</h2>
          <strong>{event.name}</strong>
          <p>{event.venue}<span aria-hidden="true"> · </span>{eventTime(plan.starts_at)}</p>
        </div>
        <div className="venue-quantity">
          <span>Tickets</span>
          <Quantity count={tickets} max={max} change={count => change(suggest(plan.seats, section, count))} />
        </div>
        <div className="venue-tools">
          <button className="venue-suggest" disabled={!valid} onClick={() => change(suggest(plan.seats, section, tickets, split))}>
            <Users size={17} />{split ? 'Allow split seating' : 'Find seats together'}
          </button>
          <Zoom level={zoom} setLevel={setZoom} />
          <button className="venue-refresh" title="Refresh availability" aria-label="Refresh availability" onClick={refresh}>
            <RotateCw size={16} /><span>Refresh</span>
          </button>
        </div>
      </div>
    </header>
    <Floor inventory={plan.seats} sections={sections} choice={choice} change={change} zoom={zoom} />
    <div className="venue-legend">
      <span>Available</span><span>Selected</span><span>Held</span><span>Booked</span>
    </div>
    <footer className="venue-footer">
      {notice && <p role="alert" className="venue-notice">{notice}</p>}
      <div className="venue-bar">
        <div className="venue-recap" aria-live="polite">
          <span>{section} · {seats.length ? suggested ? 'Suggested' : 'Selected' : 'Choose your seats'}</span>
          <strong>{seats.join(', ') || 'No seats selected'}</strong>
        </div>
        <div className="venue-bill">
          <span>{seats.length} {seats.length === 1 ? 'ticket' : 'tickets'}</span>
          <strong>{amount}</strong>
        </div>
        <button className="button primary" disabled={!ready || started} onClick={() => onContinue(tier.price)}>
          {busy ? 'Holding…' : 'Continue'}<ArrowRight size={18} />
        </button>
      </div>
    </footer>
  </fieldset>
}
