'use client'

import { cn } from '@/lib/cn'

interface SizePillsProps {
  sizes: string[]
  selected: string
  available: Set<string>
  onSelect: (size: string) => void
  size?: 'sm' | 'md'
  label?: string
}

/** Size choices. Sizes that are out of stock are crossed out and cannot be chosen. */
export function SizePills({
  sizes,
  selected,
  available,
  onSelect,
  size = 'md',
  label = 'Size',
}: SizePillsProps) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {sizes.map((s) => {
        const ok = available.has(s)
        const active = selected === s
        return (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={!ok}
            aria-label={ok ? `${label} ${s}` : `${label} ${s} (sold out)`}
            onClick={() => onSelect(s)}
            className={cn(
              'relative min-w-12 border px-3 text-sm transition-colors',
              size === 'md' ? 'h-11' : 'h-9 min-w-10 px-2 text-[13px]',
              active ? 'border-ink bg-ink text-ivory' : 'border-line bg-white hover:border-ink',
              !ok &&
                'cursor-not-allowed border-line bg-transparent text-muted/60 after:absolute after:left-1/2 after:top-1/2 after:h-px after:w-[130%] after:-translate-x-1/2 after:-rotate-[28deg] after:bg-muted/60 hover:border-line',
            )}
          >
            {s}
          </button>
        )
      })}
    </div>
  )
}
