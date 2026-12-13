import ThemeButton from './ThemeButton'
import { useState } from 'react'
import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import { api, setToken } from './api'
import { Logo } from './ui'

function GigPoster() {
  return (
    <aside aria-hidden="true" className="gig-poster">
      <div className="concert-photo" />
      <div className="poster-type">SEE IT<br /><span>LIVE.</span></div>
      <svg className="poster-star" viewBox="0 0 100 100" fill="none">
        {Array.from({ length: 6 }, (_, index) => (
          <path key={index} d="M50 1V99" stroke="currentColor" strokeWidth="9" transform={'rotate(' + index * 30 + ' 50 50)'} />
        ))}
      </svg>
      <div className="poster-stub">
        <div className="barcode" />
        <span>FRONTROW &nbsp; / &nbsp; ADMIT ONE</span>
      </div>
    </aside>
  )
}

export default function Auth({ onLogin, notice }) {
  const [register, setRegister] = useState(false)
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(notice)
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const body = Object.fromEntries(new FormData(event.currentTarget))
    setError('')
    setBusy(true)
    try {
      if (register) {
        await api('/auth/register', { method: 'POST', body })
        setRegister(false)
      }
      const login = await api('/auth/login', { method: 'POST', body })
      setToken(login.access_token)
      onLogin(await api('/auth/me'))
    } catch (err) {
      setToken(null)
      setError(err.message)
      setBusy(false)
    }
  }
  return (
    <main className="auth">
      <GigPoster />
      <section className="auth-panel">
        <div className="flex w-full items-center justify-between"><Logo /><ThemeButton /></div>
        <div className="auth-form">
          <h1 className="page-title">{register ? 'Create account' : 'Welcome back'}</h1>
          <p className="muted mt-2 mb-8">{register ? 'Find live events and keep your tickets in one place.' : 'Sign in to book events and manage your tickets.'}</p>
          <form onSubmit={submit} className="space-y-5">
            <label className="field">Email address
              <input type="email" name="email" autoComplete="email" required maxLength={254} placeholder="you@example.com" />
            </label>
            <div className="field">
              <label htmlFor="password">Password</label>
              <div className="relative">
                <input type={visible ? 'text' : 'password'} name="password" id="password" className="pr-12!"
                  autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 8 : 1}
                  maxLength={128} placeholder={register ? 'At least 8 characters' : 'Enter your password'} />
                <button type="button" aria-label={visible ? 'Hide password' : 'Show password'} className="absolute inset-y-0 right-0 grid w-12 place-items-center text-gray-500"
                  onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={19} /> : <Eye size={19} />}</button>
              </div>
            </div>
            {error && <p className="error" role="alert">{error}</p>}
            <button type="submit" className="button primary mt-2 w-full" disabled={busy}>
              {busy ? 'One moment…' : register ? 'Create account' : 'Sign in'} <ArrowRight size={18} />
            </button>
          </form>
          <p className="muted mt-7 text-center text-sm">{register ? 'Already have an account?' : 'New to Frontrow?'}{' '}
            <button className="link" disabled={busy} onClick={() => {
              setRegister(!register)
              setVisible(false)
              setError('')
            }}>{register ? 'Sign in' : 'Create account'}</button>
          </p>
        </div>
      </section>
    </main>
  )
}
