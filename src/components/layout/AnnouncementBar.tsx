'use client'

import { useEffect, useState } from 'react'
import { useStore } from '@/providers/storeContext'

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Black bar that rotates announcement_1..3 every 4 s. Pauses on hover or keyboard focus. */
export function AnnouncementBar() {
  const { settings } = useStore()
  const messages = settings.announcements
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    if (paused || messages.length < 2 || reducedMotion()) return
    const t = setInterval(() => setIndex((i) => (i + 1) % messages.length), 4000)
    return () => clearInterval(t)
  }, [paused, messages.length])

  if (!messages.length) return null
  return (
    <div
      role="region"
      aria-label="Announcements"
      className="bg-ink text-ivory"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <p
        key={index % messages.length}
        className="flex h-9 animate-fade-in items-center justify-center px-4 text-center text-xs tracking-wide md:text-[13px]"
      >
        {messages[index % messages.length]}
      </p>
    </div>
  )
}
