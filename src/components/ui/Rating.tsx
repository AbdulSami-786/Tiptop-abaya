'use client'

import { Star } from 'lucide-react'
import { cn } from '@/lib/cn'

/** Five stars filled to `value` (fractions allowed). */
export function Stars({ value, size = 14, className }: { value: number; size?: number; className?: string }) {
  const pct = Math.max(0, Math.min(100, (value / 5) * 100))
  const row = (cls: string) => (
    <span className={cn('flex w-max', cls)} aria-hidden>
      {[0, 1, 2, 3, 4].map((i) => (
        <Star key={i} width={size} height={size} fill="currentColor" strokeWidth={0} />
      ))}
    </span>
  )
  return (
    <span
      role="img"
      aria-label={`${value.toFixed(1)} out of 5 stars`}
      className={cn('relative inline-flex', className)}
    >
      {row('text-line')}
      <span className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: `${pct}%` }}>
        {row('text-gold')}
      </span>
    </span>
  )
}

export function RatingLine({
  average,
  count,
  className,
}: {
  average: number
  count: number
  className?: string
}) {
  if (!count) return null
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-[13px] text-muted', className)}>
      <Stars value={average} size={13} />
      <span>({count})</span>
    </span>
  )
}
