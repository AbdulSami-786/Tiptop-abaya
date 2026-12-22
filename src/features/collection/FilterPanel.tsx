'use client'

import type { ReactElement } from 'react'
import { Accordion } from '@/components/ui/Accordion'
import { SizePills } from '@/components/ui/SizePills'
import { cn } from '@/lib/cn'
import { toggleValue, type FacetOption, type Facets, type FilterState } from '@/lib/filters'
import { PriceSlider } from './PriceSlider'

interface Props {
  facets: Facets
  filters: FilterState
  bounds: [number, number]
  onChange: (next: FilterState) => void
}

function CheckRow({
  label,
  count,
  checked,
  onChange,
  color,
}: {
  label: string
  count: number
  checked: boolean
  onChange: () => void
  color?: string
}) {
  const disabled = count === 0 && !checked
  return (
    <label
      className={cn(
        'flex cursor-pointer items-center gap-3 py-1.5 text-[15px]',
        disabled && 'cursor-not-allowed opacity-45',
      )}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        className="h-4 w-4 accent-ink"
      />
      {color && (
        <span
          aria-hidden
          className="h-4 w-4 rounded-full border border-ink/20"
          style={{ backgroundColor: color }}
        />
      )}
      <span className="flex-1">{label}</span>
      <span className="text-[13px] text-muted">({count})</span>
    </label>
  )
}

function CheckList({
  options,
  selected,
  onToggle,
  labels,
}: {
  options: FacetOption[]
  selected: string[]
  onToggle: (v: string) => void
  labels?: Record<string, string>
}) {
  return (
    <div>
      {options.map((o) => (
        <CheckRow
          key={o.value}
          label={labels?.[o.value] ?? o.value}
          count={o.count}
          color={o.hex}
          checked={selected.some((s) => s.toLowerCase() === o.value.toLowerCase())}
          onChange={() => onToggle(o.value)}
        />
      ))}
    </div>
  )
}

/** All the filters: availability, price, size, colour, fabric, style and category (used in the sidebar and the mobile sheet). */
export function FilterPanel({ facets, filters, bounds, onChange }: Props) {
  const set = (patch: Partial<FilterState>) => onChange({ ...filters, ...patch })
  const sizeAvailable = new Set(
    facets.sizes.filter((s) => s.count > 0 || filters.sizes.includes(s.value)).map((s) => s.value),
  )

  const items = [
    {
      id: 'availability',
      title: 'Availability',
      content: (
        <CheckList
          options={facets.availability}
          selected={filters.availability}
          labels={{ in: 'In stock', out: 'Out of stock' }}
          onToggle={(v) =>
            set({ availability: toggleValue(filters.availability, v) as FilterState['availability'] })
          }
        />
      ),
    },
    {
      id: 'price',
      title: 'Price',
      content: (
        <PriceSlider
          min={bounds[0]}
          max={bounds[1]}
          valueMin={filters.priceMin}
          valueMax={filters.priceMax}
          onChange={(priceMin, priceMax) => set({ priceMin, priceMax })}
        />
      ),
    },
    facets.sizes.length > 1 && {
      id: 'size',
      title: 'Size',
      content: (
        <SizePills
          size="sm"
          sizes={facets.sizes.map((s) => s.value)}
          selected=""
          available={sizeAvailable}
          onSelect={(v) => set({ sizes: toggleValue(filters.sizes, v) })}
          label="Filter by size"
        />
      ),
    },
    facets.colors.length > 1 && {
      id: 'color',
      title: 'Colour',
      content: (
        <CheckList
          options={facets.colors}
          selected={filters.colors}
          onToggle={(v) => set({ colors: toggleValue(filters.colors, v) })}
        />
      ),
    },
    facets.fabrics.length > 1 && {
      id: 'fabric',
      title: 'Fabric',
      content: (
        <CheckList
          options={facets.fabrics}
          selected={filters.fabrics}
          onToggle={(v) => set({ fabrics: toggleValue(filters.fabrics, v) })}
        />
      ),
    },
    facets.styles.length > 1 && {
      id: 'style',
      title: 'Style',
      content: (
        <CheckList
          options={facets.styles}
          selected={filters.styles}
          labels={Object.fromEntries(
            facets.styles.map((s) => [s.value, s.value.replace(/\b\w/g, (c) => c.toUpperCase())]),
          )}
          onToggle={(v) => set({ styles: toggleValue(filters.styles, v) })}
        />
      ),
    },
    facets.categories.length > 1 && {
      id: 'category',
      title: 'Category',
      content: (
        <CheckList
          options={facets.categories}
          selected={filters.categories}
          onToggle={(v) => set({ categories: toggleValue(filters.categories, v) })}
        />
      ),
    },
  ].filter((i): i is { id: string; title: string; content: ReactElement } => !!i)

  return <Accordion multiple defaultOpen={['availability', 'price', 'size', 'color']} items={items} />
}
