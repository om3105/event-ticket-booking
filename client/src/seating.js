export function sectionsFor(seats) {
  const sections = new Map()
  for (const { section, price_paise, status } of seats) {
    if (!sections.has(section)) sections.set(section, { name: section, price: price_paise, open: 0 })
    if (status === 'available') sections.get(section).open++
  }
  return [...sections.values()]
}

export function seatRows(seats, section) {
  const rows = new Map()
  for (const seat of seats) {
    if (seat.section !== section) continue
    if (!rows.has(seat.row)) rows.set(seat.row, [])
    rows.get(seat.row).push(seat)
  }
  return [...rows.values()].map(row => row.sort((a, b) => a.number - b.number))
}

// Full rows have a central block of four. A short final row stays together.
export function aisleBefore(seat, row) {
  return row.length === 10 && (seat.number === 4 || seat.number === 8)
}

function runsInRow(row) {
  const centre = (row[0].number + row.at(-1).number) / 2
  const runs = []
  let current
  for (const seat of row) {
    if (seat.status !== 'available') continue
    if (!current || aisleBefore(seat, row) || current.seats.at(-1).number + 1 !== seat.number) {
      current = { seats: [], centre }
      runs.push(current)
    }
    current.seats.push(seat)
  }
  return runs
}

function centredBlock(run, count) {
  const ideal = run.centre - (count - 1) / 2
  const start = Math.max(0, Math.min(run.seats.length - count, Math.round(ideal - run.seats[0].number)))
  const seats = run.seats.slice(start, start + count)
  return { ids: seats.map(seat => seat.id), distance: Math.abs(seats[0].number - ideal) }
}

export function bestSeats(seats, section, count, allowSplit = false) {
  if (!Number.isInteger(count) || count <= 0) return []
  const runs = seatRows(seats, section).flatMap(runsInRow)
  const blocks = runs.filter(run => run.seats.length >= count).map(run => centredBlock(run, count))
  if (blocks.length) return blocks.sort((a, b) => a.distance - b.distance)[0].ids
  if (!allowSplit) return []

  const selection = []
  for (const run of runs.sort((a, b) => b.seats.length - a.seats.length)) {
    const remaining = count - selection.length
    selection.push(...centredBlock(run, Math.min(remaining, run.seats.length)).ids)
    if (selection.length === count) return selection
  }
  return []
}

export function holdClock(hold, elapsedMs) {
  const duration = Date.parse(hold.expires_at) - Date.parse(hold.server_time)
  const seconds = Math.max(0, Math.ceil((duration - Math.max(0, elapsedMs)) / 1000))
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}
