'use client'

import { formatPrice } from '@/lib/format'

interface Props {
  /** lowest and highest price in the collection */
  min: number
  max: number
  /** selected range; null = no limit on that side */
  valueMin: number | null
  valueMax: number | null
  onChange: (min: number | null, max: number | null) => void
}

const STEP = 100

/** Dual-handle slider made of two native range inputs (keyboard and screen-reader friendly). */
export function PriceSlider({ min, max, valueMin, valueMax, onChange }: Props) {
  const floor = Math.floor(min / STEP) * STEP
  const ceil = Math.ceil(max / STEP) * STEP
  if (ceil <= floor) return null

  const lo = Math.max(floor, valueMin ?? floor)
  const hi = Math.min(ceil, valueMax ?? ceil)
  const pct = (v: number) => ((v - floor) / (ceil - floor)) * 100
  // null when the handle sits at the end of the track = "no limit"
  const commit = (a: number, b: number) => onChange(a <= floor ? null : a, b >= ceil ? null : b)

  return (
    <div>
      <div className="relative mx-2.5 h-8">
        <div className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 bg-line" />
        <div
          className="absolute top-1/2 h-0.5 -translate-y-1/2 bg-ink"
          style={{ left: `${pct(lo)}%`, right: `${100 - pct(hi)}%` }}
        />
        <input
          type="range"
          className="dual-range"
          min={floor}
          max={ceil}
          step={STEP}
          value={lo}
          aria-label="Minimum price"
          aria-valuetext={formatPrice(lo)}
          style={{ zIndex: lo > ceil - STEP * 3 ? 5 : 3 }}
          onChange={(e) => commit(Math.min(Number(e.target.value), hi - STEP), hi)}
        />
        <input
          type="range"
          className="dual-range"
          min={floor}
          max={ceil}
          step={STEP}
          value={hi}
          aria-label="Maximum price"
          aria-valuetext={formatPrice(hi)}
          style={{ zIndex: 4 }}
          onChange={(e) => commit(lo, Math.max(Number(e.target.value), lo + STEP))}
        />
      </div>
      <p className="mt-1 flex justify-between text-[13px] text-muted" aria-live="polite">
        <span>{formatPrice(lo)}</span>
        <span>{formatPrice(hi)}</span>
      </p>
    </div>
  )
}
