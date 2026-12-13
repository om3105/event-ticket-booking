import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, ChevronDown, LogOut, X } from 'lucide-react'
import Auth from './Auth'
import ThemeButton from './ThemeButton'
import Discover from './Discover'
import { Bookings } from './Tickets'
import Admin from './Admin'
import { api, getToken, setToken } from './api'
import { useResource } from './useResource'
import { Logo, Problem } from './ui'

function Header({ user, page, signOut }) {
  const [open, setOpen] = useState(false)
  const profile = useRef(null)
  useEffect(() => {
    function close(event) {
      if (!profile.current.contains(event.target) || event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [])
  const tabs = [['discover', 'Discover'], ['saved', 'Saved'], ['bookings', 'My bookings']]
  if (user.role === 'admin') tabs.push(['admin', 'Manage events'])
  return (
    <header className="topbar">
      <div className="shell flex flex-wrap items-center justify-between">
        <a href="#discover" aria-label="Frontrow home"><Logo /></a>
        <nav aria-label="Main">
          {tabs.map(([target, title]) => <a key={target} href={'#' + target}
            aria-current={page === target ? 'page' : undefined}>{title}</a>)}
        </nav>
        <div className="flex items-center gap-3">
          <ThemeButton />
          <div ref={profile} className="relative">
            <button className="account" aria-expanded={open} aria-label="Account menu" onClick={() => setOpen(!open)}>
              <span className="avatar">{user.email[0].toUpperCase()}</span>
              <span className="hidden max-w-35 truncate capitalize sm:block">{user.email.split('@')[0]}</span>
              <ChevronDown size={16} />
            </button>
            {open && <div className="account-menu">
              <div className="wrap-anywhere border-b border-black/10 px-3 py-3 text-sm">{user.email}</div>
              <button onClick={signOut}><LogOut size={16} /> Sign out</button>
            </div>}
          </div>
        </div>
      </div>
    </header>
  )
}

function Workspace({ user, signOut }) {
  const [route, setRoute] = useState(location.hash)
  const [version, setVersion] = useState(0)
  const [toast, setToast] = useState(null)
  const [now, setNow] = useState(Date.now)
  const page = route === '#admin' && user.role === 'admin' ? 'admin'
    : route === '#bookings' ? 'bookings' : route === '#saved' ? 'saved' : 'discover'
  const eventId = route.startsWith('#event/') ? route.slice(7) : null
  const resource = useResource(page === 'bookings' ? '/bookings/me' : '/events', version)

  function refresh(message) {
    setVersion(current => current + 1)
    if (message) setToast({ message })
  }

  // Recheck inventory when the next hold ends, including on a sold-out listing.
  useEffect(() => {
    if (!resource.data || resource.error) return
    const delays = resource.data.map(item => item.refresh_after_seconds).filter(Boolean)
    if (!delays.length) return
    const timer = setTimeout(() => refresh(), Math.min(...delays) * 1000 + 250)
    return () => clearTimeout(timer)
  }, [resource.data, resource.error])

  useEffect(() => {
    const ticker = setInterval(() => setNow(Date.now()), 1000)
    function navigate() {
      setRoute(location.hash)
      refresh()
      window.scrollTo(0, 0)
    }
    function refocus() {
      setNow(Date.now())
      refresh()
    }
    window.addEventListener('hashchange', navigate)
    window.addEventListener('focus', refocus)
    return () => {
      clearInterval(ticker)
      window.removeEventListener('hashchange', navigate)
      window.removeEventListener('focus', refocus)
    }
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 3600)
    return () => clearTimeout(timer)
  }, [toast])

  const props = { now, onChanged: refresh }
  const loading = resource.pending && !resource.data
  return (
    <>
      <Header user={user} page={page} signOut={signOut} />
      <main className="shell main-page">
        {resource.error && resource.data && <div role="alert" className="mb-5 flex flex-wrap items-center gap-3 rounded-lg bg-amber-50 p-4 text-amber-950">
          Couldn’t refresh. Showing the last available data.
          <button className="link" disabled={resource.pending} onClick={() => refresh()}>Try again</button>
        </div>}
        {loading ? <p className="empty" role="status">Loading…</p>
          : resource.error && !resource.data ? <Problem error={resource.error} retry={() => refresh()} />
          : page === 'admin' ? <Admin version={version} events={resource.data} {...props} />
          : page === 'bookings' ? <Bookings bookings={resource.data} {...props} />
          : <Discover key={route} email={user.email} eventId={eventId} savedOnly={page === 'saved'} events={resource.data} version={version} {...props} />}
      </main>
      {toast && <div role="status" className="toast">
        <CheckCircle2 size={19} />{toast.message}
        <button aria-label="Dismiss" onClick={() => setToast(null)}><X size={16} /></button>
      </div>}
    </>
  )
}

export default function App() {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(Boolean(getToken()))
  const [notice, setNotice] = useState('')

  function signOut(message = '') {
    setToken(null)
    setUser(null)
    setNotice(message)
    history.replaceState(null, '', location.pathname)
  }

  useEffect(() => {
    const controller = new AbortController()
    const expired = () => signOut('Your session expired. Please sign in again.')
    window.addEventListener('session-expired', expired)
    if (getToken()) {
      api('/auth/me', { signal: controller.signal })
        .then(setUser)
        .catch(() => {
          if (!controller.signal.aborted && getToken()) signOut('Please sign in again to reconnect.')
        })
        .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    }
    return () => {
      controller.abort()
      window.removeEventListener('session-expired', expired)
    }
  }, [])

  if (loading) return <p className="empty" role="status">Loading your account…</p>
  return user ? <Workspace user={user} signOut={() => signOut()} />
    : <Auth onLogin={setUser} notice={notice} />
}
