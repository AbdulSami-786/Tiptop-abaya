'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/cn'
import type { Product } from '@/lib/types'
import { ProductCard } from '@/features/product/ProductCard'

export const PAGE_SIZE = 24

interface Props {
  products: Product[]
  /** changes when filters/sort change, so the list goes back to the first page */
  resetKey: string
  /** fewer, larger cards */
  large?: boolean
}

/** Product grid with "Load more" (24 at a time), a "Showing X of Y" line and a thin progress bar. */
export function ProductGrid({ products, resetKey, large }: Props) {
  const [state, setState] = useState({ key: resetKey, count: PAGE_SIZE })
  const count = state.key === resetKey ? state.count : PAGE_SIZE
  const visible = products.slice(0, count)
  const total = products.length

  return (
    <div>
      <ul
        className={cn(
          'grid gap-x-3 gap-y-8 md:gap-x-6',
          large ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3' : 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-4',
        )}
      >
        {visible.map((p, i) => (
          <li key={p.handle}>
            <ProductCard product={p} priority={i < 4} headingLevel={2} />
          </li>
        ))}
      </ul>

      {total > PAGE_SIZE && (
        <div className="mx-auto mt-12 max-w-xs text-center">
          <p className="text-sm text-muted" aria-live="polite">
            Showing {visible.length} of {total}
          </p>
          <div
            role="progressbar"
            aria-label="Products shown"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={visible.length}
            className="mt-2 h-0.5 bg-line"
          >
            <div
              className="h-full bg-ink transition-[width] duration-300"
              style={{ width: `${(visible.length / total) * 100}%` }}
            />
          </div>
          {visible.length < total && (
            <Button
              variant="outline"
              className="mt-6"
              onClick={() => setState({ key: resetKey, count: count + PAGE_SIZE })}
            >
              Load more
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
