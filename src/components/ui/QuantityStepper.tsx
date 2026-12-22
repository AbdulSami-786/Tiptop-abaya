'use client'

import { Minus, Plus } from 'lucide-react'
import { cn } from '@/lib/cn'

interface Props {
  value: number
  onChange: (n: number) => void
  min?: number
  max?: number
  label?: string
  compact?: boolean
}

export function QuantityStepper({ value, onChange, min = 1, max = 5, label = 'Quantity', compact }: Props) {
  const btn = cn(
    'flex items-center justify-center transition-colors hover:bg-surface disabled:opacity-40',
    compact ? 'h-8 w-8' : 'h-11 w-11',
  )
  return (
    <div role="group" aria-label={label} className="inline-flex items-center border border-line bg-white">
      <button
        type="button"
        className={btn}
        aria-label="Decrease quantity"
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
      >
        <Minus className="h-3.5 w-3.5" aria-hidden />
      </button>
      <output aria-live="polite" className={cn('text-center text-sm tabular-nums', compact ? 'w-7' : 'w-10')}>
        {value}
      </output>
      <button
        type="button"
        className={btn}
        aria-label="Increase quantity"
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        <Plus className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  )
}
