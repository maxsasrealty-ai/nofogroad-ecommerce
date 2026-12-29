import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
export default function Overlay({ title, children, onClose, drawer = false, className = '' }) {
  const ref = useRef(null)
  useEffect(() => {
    const prior = document.activeElement
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    ref.current?.focus()
    const keydown = e => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'Tab') {
        const items = Array.from(ref.current?.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]') || [])
        if (!items.length) { e.preventDefault(); return }
        if (e.shiftKey && (document.activeElement === items[0] || document.activeElement === ref.current)) { e.preventDefault(); items.at(-1)?.focus() }
        else if (!e.shiftKey && document.activeElement === items.at(-1)) { e.preventDefault(); items[0]?.focus() }
      }
    }
    window.addEventListener('keydown',keydown)
    return () => { document.body.style.overflow = overflow; window.removeEventListener('keydown',keydown); prior?.focus?.() }
  }, [onClose])
  return <div className={'overlay ' + (drawer?'drawer-overlay':'')} onMouseDown={e=>{if(e.target===e.currentTarget) onClose()}}>
    <section className={(drawer?'drawer':'modal')+(className?' '+className:'')} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
      <header className="overlay-header"><h2>{title}</h2><button className="icon-button" aria-label="Close" onClick={onClose}><X/></button></header>
      {children}
    </section>
  </div>
}
