'use client'

import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'
import type { Tone } from './badgeTone'

const tones: Record<Tone, string> = {
  sale: 'bg-sale text-white',
  new: 'bg-ink text-ivory',
  neutral: 'bg-surface text-ink',
  gold: 'bg-gold text-ink',
  ok: 'bg-ok text-white',
  dark: 'bg-ink/80 text-ivory',
}

export function Badge({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: Tone
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={cn(
        'inline-block px-2 py-1 text-[11px] font-medium uppercase leading-none tracking-brand',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}
