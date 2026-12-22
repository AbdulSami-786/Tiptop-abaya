'use client'

import { X } from 'lucide-react'
import { formatPrice } from '@/lib/format'
import type { FilterState } from '@/lib/filters'

interface Props {
  filters: FilterState
  onChange: (next: FilterState) => void
  onClear: () => void
}

/** One removable chip per active filter, plus "Clear all". */
export function ActiveFilterChips({ filters, onChange, onClear }: Props) {
  const chips: { key: string; label: string; next: FilterState }[] = [
    ...filters.availability.map((v) => ({
      key: `a-${v}`,
      label: v === 'in' ? 'In stock' : 'Out of stock',
      next: { ...filters, availability: filters.availability.filter((x) => x !== v) },
    })),
    ...filters.sizes.map((v) => ({
      key: `s-${v}`,
      label: `Size ${v}`,
      next: { ...filters, sizes: filters.sizes.filter((x) => x !== v) },
    })),
    ...filters.colors.map((v) => ({
      key: `c-${v}`,
      label: v,
      next: { ...filters, colors: filters.colors.filter((x) => x !== v) },
    })),
    ...filters.fabrics.map((v) => ({
      key: `f-${v}`,
      label: v,
      next: { ...filters, fabrics: filters.fabrics.filter((x) => x !== v) },
    })),
    ...filters.styles.map((v) => ({
      key: `st-${v}`,
      label: v,
      next: { ...filters, styles: filters.styles.filter((x) => x !== v) },
    })),
    ...filters.categories.map((v) => ({
      key: `ca-${v}`,
      label: v,
      next: { ...filters, categories: filters.categories.filter((x) => x !== v) },
    })),
  ]
  if (filters.priceMin !== null || filters.priceMax !== null) {
    const from = filters.priceMin !== null ? formatPrice(filters.priceMin) : 'Any'
    const to = filters.priceMax !== null ? formatPrice(filters.priceMax) : 'Any'
    chips.push({
      key: 'price',
      label: `${from} – ${to}`,
      next: { ...filters, priceMin: null, priceMax: null },
    })
  }
  if (!chips.length) return null

  return (
    <ul className="flex flex-wrap items-center gap-2" aria-label="Active filters">
      {chips.map((c) => (
        <li key={c.key}>
          <button
            type="button"
            onClick={() => onChange(c.next)}
            className="flex items-center gap-1.5 border border-line bg-white px-3 py-1.5 text-[13px] hover:border-ink"
          >
            {c.label}
            <X className="h-3.5 w-3.5" aria-hidden />
            <span className="sr-only">Remove filter</span>
          </button>
        </li>
      ))}
      <li>
        <button
          type="button"
          onClick={onClear}
          className="px-2 py-1.5 text-[13px] underline underline-offset-4"
        >
          Clear all
        </button>
      </li>
    </ul>
  )
}
