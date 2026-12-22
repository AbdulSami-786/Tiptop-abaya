'use client'

import { Check } from 'lucide-react'
import { Drawer } from '@/components/ui/Drawer'
import { cn } from '@/lib/cn'
import { SORT_OPTIONS, type SortKey } from '@/lib/filters'

/** Desktop: a native select (best for keyboards and screen readers). */
export function SortSelect({
  value,
  onChange,
  firstLabel,
}: {
  value: SortKey
  onChange: (s: SortKey) => void
  firstLabel?: string
}) {
  return (
    <div className="flex items-center gap-2">
      <label htmlFor="sort" className="text-[13px] uppercase tracking-brand text-muted">
        Sort
      </label>
      <select
        id="sort"
        value={value}
        onChange={(e) => onChange(e.target.value as SortKey)}
        className="h-10 border border-line bg-white px-3 text-sm"
      >
        {SORT_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.value === 'featured' && firstLabel ? firstLabel : o.label}
          </option>
        ))}
      </select>
    </div>
  )
}

/** Mobile: a bottom sheet with a radio list. */
export function SortSheet({
  open,
  onClose,
  value,
  onChange,
}: {
  open: boolean
  onClose: () => void
  value: SortKey
  onChange: (s: SortKey) => void
}) {
  return (
    <Drawer open={open} onClose={onClose} title="Sort by" side="bottom">
      <ul role="radiogroup" aria-label="Sort by" className="divide-y divide-line px-5">
        {SORT_OPTIONS.map((o) => (
          <li key={o.value}>
            <button
              type="button"
              role="radio"
              aria-checked={value === o.value}
              onClick={() => {
                onChange(o.value)
                onClose()
              }}
              className={cn(
                'flex w-full items-center justify-between py-4 text-left text-[15px]',
                value === o.value && 'font-medium',
              )}
            >
              {o.label}
              {value === o.value && <Check className="h-4 w-4" aria-hidden />}
            </button>
          </li>
        ))}
      </ul>
    </Drawer>
  )
}
