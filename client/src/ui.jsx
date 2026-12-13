import { useEffect, useId, useRef } from 'react'
import { AlertCircle, X } from 'lucide-react'

export function Logo() {
  return <span className="logo"><img src="/mark.svg" alt="" width="38" height="38" />frontrow</span>
}

export function Modal({ title, onClose, busy = false, children }) {
  const ref = useRef(null)
  const titleId = useId()
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} aria-labelledby={titleId} onCancel={event => {
      event.preventDefault()
      if (!busy) onClose()
    }} onClick={event => { if (event.target === ref.current && !busy) onClose() }}>
      <div className="p-5 sm:p-7">
        <div className="mb-5 flex items-center justify-between gap-3">
          <h2 id={titleId} className="text-2xl font-bold tracking-tight">{title}</h2>
          <button type="button" className="icon-button" aria-label="Close" disabled={busy} onClick={onClose}><X size={18} /></button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function Problem({ error, retry }) {
  return <div role="alert" className="empty">
    <AlertCircle size={28} /><p>{error}</p>
    <button className="button secondary" onClick={retry}>Try again</button>
  </div>
}
