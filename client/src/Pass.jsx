import { useCallback, useEffect, useRef, useState } from 'react'
import {
  CalendarPlus, Check, Copy, Download, QrCode, ScanLine, TicketCheck,
} from 'lucide-react'
import { api } from './api'
import { addToCalendar } from './calendar'
import { cover, eventTime, money } from './format'
import { Modal, Problem } from './ui'
import './pass.css'

function admission(booking) {
  return [booking.section || 'General admission', booking.seats?.join(', ')].filter(Boolean).join(' · ')
}

function party(size) {
  return size + (size === 1 ? ' guest' : ' guests')
}

// Draw the local artwork and multilingual event details using the browser’s fonts.
// The QR is added separately to the PDF so JPEG compression never touches it.
async function downloadTicket(booking, pass) {
  const photo = new Image()
  photo.src = cover(booking)
  const [{ jsPDF }] = await Promise.all([
    import('jspdf'), photo.decode().catch(() => null), document.fonts.ready,
  ])
  const canvas = document.createElement('canvas')
  const width = 400
  const scale = 3
  canvas.width = width * scale
  canvas.height = 1300 * scale
  const ctx = canvas.getContext('2d')
  ctx.scale(scale, scale)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, 1300)
  ctx.fillStyle = '#304bdf'
  ctx.fillRect(0, 0, width, 152)
  if (photo.naturalWidth) {
    const height = photo.naturalHeight * width / photo.naturalWidth
    ctx.drawImage(photo, 0, (108 - height) / 2, width, height)
    ctx.fillRect(0, 108, width, 44)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 152, width, 1148)
  }
  ctx.fillStyle = '#ffffff'
  ctx.font = '800 24px "DM Sans Variable", sans-serif'
  ctx.fillText('frontrow', 22, 138)
  ctx.fillStyle = '#e2ff63'
  ctx.font = 'bold 14px monospace'
  ctx.fillText('REF ' + booking.id.slice(0, 8).toUpperCase(), 276, 135)

  let y = 174
  ctx.textBaseline = 'top'
  function line(text, size, weight, color = '#191a1b') {
    ctx.fillStyle = color
    ctx.font = weight + ' ' + size + 'px "DM Sans Variable", sans-serif'
    let current = ''
    for (const word of text.split(/\s+/)) {
      if (current && ctx.measureText(current + ' ' + word).width > width - 44) {
        ctx.fillText(current, 22, y, width - 44)
        y += size * 1.25
        current = ''
      }
      current += (current ? ' ' : '') + word
    }
    ctx.fillText(current, 22, y, width - 44)
    y += size * 1.25 + 6
  }
  line(booking.event_name, 24, 800)
  line(eventTime(booking.starts_at), 16, 700, '#304bdf')
  line(booking.venue, 15, 500)
  y += 10
  line(admission(booking), 16, 700)
  line(party(booking.tickets) + '  /  ' + money(booking.total_price_paise), 14, 500)
  const height = Math.ceil(y + 10)
  const header = document.createElement('canvas')
  header.width = canvas.width
  header.height = height * scale
  header.getContext('2d').drawImage(canvas, 0, 0)

  const pdf = new jsPDF({ unit: 'pt', format: [width, height + 236], compress: true })
  pdf.setProperties({ title: 'Frontrow · ' + booking.event_name })
  pdf.addImage(header.toDataURL('image/jpeg', 0.96), 'JPEG', 0, 0, width, height)
  pdf.setDrawColor('#bdbfc4').setLineDashPattern([4, 4], 0).line(14, height, width - 14, height)
  pdf.addImage(pass.qr, 'PNG', 116, height + 5, 168, 168)
  pdf.setFont('courier', 'bold').setFontSize(13).text(pass.token, 200, height + 186, { align: 'center' })
  pdf.setFont('helvetica').setFontSize(11).setTextColor('#56585d')
  pdf.text('One scan admits your entire party. Keep this ticket private.', 200, height + 209, { align: 'center' })
  pdf.save('frontrow-' + booking.id.slice(0, 8) + '.pdf')
}

function TicketDialog({ booking, onClose }) {
  const [pass, setPass] = useState(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [saving, setSaving] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const [{ token }, { default: QRCode }] = await Promise.all([
          api('/bookings/' + booking.id + '/pass', { signal: controller.signal }),
          import('qrcode'),
        ])
        const qr = await QRCode.toDataURL(token, { margin: 4, width: 420 })
        if (!controller.signal.aborted) setPass({ token, qr })
      } catch (err) {
        if (!controller.signal.aborted) setError(err.message)
      }
    }
    load()
    return () => controller.abort()
  }, [booking.id, attempt])

  async function copyCode() {
    setError('')
    try {
      await navigator.clipboard.writeText(pass.token)
      setCopied(true)
    } catch {
      setError('Select the admission code above to copy it manually.')
    }
  }

  async function save() {
    setSaving(true)
    setError('')
    try {
      await downloadTicket(booking, pass)
    } catch {
      setError('Couldn’t download the PDF. You can still show this ticket at the door.')
    } finally {
      setSaving(false)
    }
  }

  return <Modal title="Your ticket" onClose={onClose} busy={saving}>
    {!pass ? error
      ? <Problem error={error} retry={() => { setError(''); setAttempt(attempt + 1) }} />
      : <p role="status">Preparing your ticket…</p>
      : <>
        <article className="entry-pass">
          <header>
            <img src={cover(booking)} alt="" />
            <div>
              <h3>{booking.event_name}</h3>
              <p>{eventTime(booking.starts_at)}</p>
              <p>{booking.venue}</p>
            </div>
          </header>
          <div className="entry-details">
            <strong>{admission(booking)}</strong>
            <span>{party(booking.tickets)} · {money(booking.total_price_paise)}</span>
          </div>
          <div className="entry-code">
            <img src={pass.qr} width="176" height="176" alt="Ticket QR code" />
            <code aria-label="Admission code">{pass.token}</code>
            <button type="button" className="link" onClick={copyCode}>
              {copied ? <><Check size={15} />Copied</> : <><Copy size={15} />Copy code</>}
            </button>
            <p>One scan admits your entire party. Keep this ticket private.</p>
          </div>
        </article>
        {error && <p role="alert" className="error mt-3">{error}</p>}
        <button type="button" className="button primary mt-4 w-full" onClick={save} disabled={saving}>
          <Download size={18} />{saving ? 'Saving…' : 'Download PDF'}
        </button>
      </>}
  </Modal>
}

export function TicketActions({ booking }) {
  const [open, setOpen] = useState(false)
  const start = Date.parse(booking.starts_at)
  const now = Date.now()
  const end = start + (booking.duration_minutes || 120) * 60_000
  if (booking.status !== 'confirmed' || booking.checked_at || now >= end) return null
  return <div className="entry-actions">
    <button type="button" className="button primary" onClick={() => setOpen(true)}>
      <QrCode size={17} />View ticket
    </button>
    {now < start && <button type="button" className="button secondary" onClick={() => addToCalendar(booking)}>
      <CalendarPlus size={17} />Add to calendar
    </button>}
    {open && <TicketDialog booking={booking} onClose={() => setOpen(false)} />}
  </div>
}

function Camera({ onRead, onFailure }) {
  const video = useRef(null)
  useEffect(() => {
    const player = video.current
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    let stream, timer
    let closed = false

    async function start() {
      try {
        const { default: readQR } = await import('jsqr')
        if (closed) return
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
        if (closed) {
          stream.getTracks().forEach(track => track.stop())
          return
        }
        player.srcObject = stream
        await player.play()
        if (closed) return
        const ratio = Math.min(1, 720 / Math.max(player.videoWidth, player.videoHeight))
        canvas.width = player.videoWidth * ratio
        canvas.height = player.videoHeight * ratio
        timer = setInterval(() => {
          const { width, height } = canvas
          ctx.drawImage(player, 0, 0, width, height)
          const frame = ctx.getImageData(0, 0, width, height)
          const match = readQR(frame.data, width, height, { inversionAttempts: 'dontInvert' })
          if (match) onRead(match.data)
        }, 200)
      } catch {
        if (!closed) onFailure()
      }
    }
    start()
    return () => {
      closed = true
      clearInterval(timer)
      stream?.getTracks().forEach(track => track.stop())
      player.srcObject = null
    }
  }, [onRead, onFailure])

  return <video className="entry-camera" ref={video} muted playsInline aria-label="Scan a ticket QR code" />
}

function CheckInDialog({ onClose, onChanged }) {
  const [token, setToken] = useState('')
  const [scanning, setScanning] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  async function submit(event) {
    event.preventDefault()
    if (busy || !token.trim()) return
    setBusy(true)
    setError('')
    try {
      setResult(await api('/admin/check-in', { method: 'POST', body: { token } }))
      setToken('')
      onChanged?.()
    } catch (err) {
      setError(err.outcomeUnknown
        ? 'Check-in could not be confirmed. Scan again to check whether this ticket was used.'
        : err.message)
    } finally {
      setBusy(false)
    }
  }

  const read = useCallback(code => {
    setScanning(false)
    if (/^FR-[A-F\d]{8}(-[A-Z2-7]{4}){4}$/.test(code)) setToken(code)
    else setError('This QR code isn’t a Frontrow ticket. Scan another or type its admission code.')
  }, [])

  const cameraFailed = useCallback(() => {
    setScanning(false)
    setError('Camera unavailable. Allow camera access or type the code below.')
  }, [])

  return <Modal title="Check in guests" onClose={onClose} busy={busy}>
    {result ? <div className="entry-result">
      <div role="status">
        <TicketCheck size={40} />
        <h3>Checked in</h3>
        <strong>{party(result.tickets)} · {result.event_name}</strong>
        <p>{eventTime(result.starts_at)}</p>
        <p>Ref. {result.reference}</p>
      </div>
      <button type="button" className="button primary" onClick={() => setResult(null)}>Next ticket</button>
    </div> : <form className="entry-scan" onSubmit={submit}>
      {scanning && <Camera onRead={read} onFailure={cameraFailed} />}
      <button type="button" className="button secondary" disabled={busy}
        onClick={() => { setScanning(!scanning); setError(''); setToken('') }}>
        <ScanLine size={18} />{scanning ? 'Stop camera' : 'Scan QR code'}
      </button>
      <label className="field">
        Admission code
        <input type="text" required placeholder="FR-…" maxLength={90} autoComplete="off" spellCheck={false}
          value={token} disabled={busy} onChange={event => {
            setScanning(false)
            setToken(event.target.value)
            setError('')
          }} />
      </label>
      <p className="muted text-sm">Confirm when the whole party is here. A ticket can only be used once.</p>
      {error && <p role="alert" className="error">{error}</p>}
      <button className="button primary" disabled={busy || !token.trim()}>
        <TicketCheck size={18} />{busy ? 'Checking…' : 'Check in'}
      </button>
    </form>}
  </Modal>
}

export function CheckIn({ onChanged }) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" className="button secondary" onClick={() => setOpen(true)}>
      <ScanLine size={18} />Check in
    </button>
    {open && <CheckInDialog onClose={() => setOpen(false)} onChanged={onChanged} />}
  </>
}
