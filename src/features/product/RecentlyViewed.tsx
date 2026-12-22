'use client'

import { useStore } from '@/providers/storeContext'
import { ProductCarousel } from '@/components/ProductCarousel'
import { SectionHeader } from '@/components/SectionHeader'
import type { Product } from '@/lib/types'
import { useRecentlyViewed } from '@/store/recentlyViewed'

/** The last few products this visitor looked at (kept in the browser). Hidden when there are none. */
export function RecentlyViewed({ exclude }: { exclude?: string }) {
  const handles = useRecentlyViewed((s) => s.handles)
  const { productByHandle } = useStore()
  const items = handles
    .filter((h) => h !== exclude)
    .map((h) => productByHandle.get(h))
    .filter((p): p is Product => !!p)
    .slice(0, 8)
  if (!items.length) return null
  return (
    <section className="container py-10 md:py-14" aria-labelledby="recent-title">
      <SectionHeader id="recent-title" title="Recently viewed" />
      <ProductCarousel products={items} label="Recently viewed products" />
    </section>
  )
}
