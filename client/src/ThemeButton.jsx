import { useState } from 'react'
import { Moon, Sun } from 'lucide-react'
import './theme.css'

const root = document.documentElement
root.dataset.theme = localStorage.getItem('frontrow.theme') === 'dark' ? 'dark' : 'light'

export default function ThemeButton() {
  const [dark, setDark] = useState(root.dataset.theme === 'dark')
  const label = dark ? 'Use light theme' : 'Use dark theme'
  function toggle() {
    const value = dark ? 'light' : 'dark'
    root.dataset.theme = value
    localStorage.setItem('frontrow.theme', value)
    setDark(!dark)
  }
  return <button type="button" title={label} aria-label={label} className="theme-switch" onClick={toggle}>
    {dark ? <Sun size={19} /> : <Moon size={18} />}
  </button>
}
