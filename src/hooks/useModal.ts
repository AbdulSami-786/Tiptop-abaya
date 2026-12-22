import { useEffect, useRef, type RefObject } from 'react'

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

let scrollLocks = 0
const lock = () => {
  if (scrollLocks++ === 0) document.body.style.overflow = 'hidden'
}
const unlock = () => {
  if (--scrollLocks <= 0) {
    scrollLocks = 0
    document.body.style.overflow = ''
  }
}

/**
 * Modal behaviour shared by drawers, the search overlay and the image lightbox:
 * locks page scroll, moves focus inside, traps Tab, closes on Esc, and restores focus to the opener.
 */
export function useModal(open: boolean, onClose: () => void, panelRef: RefObject<HTMLElement | null>) {
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })

  useEffect(() => {
    if (!open) return
    const opener = document.activeElement as HTMLElement | null
    lock()
    const panel = panelRef.current
    const focusables = () => Array.from(panel?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])
    // Prefer an element marked autofocus (e.g. the search box), else the first focusable.
    const raf = requestAnimationFrame(() => {
      const auto = panel?.querySelector<HTMLElement>('[data-autofocus]')
      ;(auto ?? focusables()[0] ?? panel)?.focus()
    })

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeRef.current()
        return
      }
      if (e.key !== 'Tab') return
      const items = focusables()
      if (!items.length) {
        e.preventDefault()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('keydown', onKey)
      unlock()
      opener?.focus?.()
    }
  }, [open, panelRef])
}
