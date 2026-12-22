import { useMemo } from 'react'
import Fuse from 'fuse.js'
import { useStore } from '@/app/storeContext'
import type { Product } from './types'

/** Small fuzzy index over title, fabric, colour, category, style and SKU. */
export function createSearch(products: Product[]) {
  const fuse = new Fuse(
    products.map((p) => ({ p, colors: p.colors.map((c) => c.name).join(' '), badges: p.badges.join(' ') })),
    {
      keys: [
        { name: 'p.title', weight: 3 },
        { name: 'p.fabric', weight: 1.5 },
        { name: 'colors', weight: 1.5 },
        { name: 'p.category', weight: 1.5 },
        { name: 'p.style', weight: 1 },
        { name: 'p.sku', weight: 1 },
        { name: 'badges', weight: 0.5 },
      ],
      threshold: 0.35,
      ignoreLocation: true,
      minMatchCharLength: 2,
    },
  )
  return (query: string, limit = 50): Product[] => {
    const q = query.trim()
    if (q.length < 2) return []
    return fuse.search(q, { limit }).map((r) => r.item.p)
  }
}

/** Search function over the live catalogue. Lives here (not in the store) so Fuse is only downloaded when someone searches. */
export function useSearch(): (query: string, limit?: number) => Product[] {
  const { catalog } = useStore()
  return useMemo(() => createSearch(catalog.products), [catalog.products])
}
