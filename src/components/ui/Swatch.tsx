'use client'

import { cn } from '@/lib/cn'

interface SwatchProps {
  name: string
  hex: string
  selected?: boolean
  unavailable?: boolean
  size?: 'xs' | 'sm' | 'md'
  onClick?: () => void
}

const dims = { xs: 'h-3.5 w-3.5', sm: 'h-5 w-5', md: 'h-8 w-8' }

/** Colour dot. With `onClick` it is a radio button; without, a purely decorative dot. */
export function Swatch({ name, hex, selected, unavailable, size = 'md', onClick }: SwatchProps) {
  const dot = (
    <span
      className={cn('block rounded-full border border-ink/20', dims[size], unavailable && 'opacity-40')}
      style={{ backgroundColor: hex }}
    />
  )
  if (!onClick) return <span title={name}>{dot}</span>
  return (
    <button
      type="button"
      role="radio"
      aria-checked={!!selected}
      aria-label={unavailable ? `${name} (sold out)` : name}
      title={name}
      onClick={onClick}
      className={cn(
        'rounded-full p-0.5 ring-1 ring-offset-2 ring-offset-ivory transition',
        selected ? 'ring-ink' : 'ring-transparent hover:ring-line',
      )}
    >
      {dot}
    </button>
  )
}
