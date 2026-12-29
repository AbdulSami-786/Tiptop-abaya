'use client'

import { useMemo, type ReactNode } from 'react'
import { buildMegaMenu, buildNav } from '@/lib/nav'
import { readSettings } from '@/lib/settings'
import type { Review, StoreCatalog } from '@/lib/types'
import { StoreContext, type RatingSummary, type StoreData } from './storeContext'

function summarise(reviews: Review[]): RatingSummary {
  if (!reviews.length) return { average: 0, count: 0 }
  return { average: reviews.reduce((s, r) => s + r.rating, 0) / reviews.length, count: reviews.length }
}

/** Gives every component the catalogue that the server loaded (and refreshes every 5 minutes on the server side). */
export function StoreProvider({ catalog, children }: { catalog: StoreCatalog; children: ReactNode }) {
  const value = useMemo<StoreData>(() => {
    const byProduct = new Map<string, Review[]>()
    for (const r of catalog.reviews)
      byProduct.set(r.productHandle, [...(byProduct.get(r.productHandle) ?? []), r])
    const none: Review[] = []
    return {
      catalog,
      settings: readSettings(catalog.settings),
      productByHandle: new Map(catalog.products.map((p) => [p.handle, p])),
      collectionByHandle: new Map(catalog.collections.map((c) => [c.handle, c])),
      nav: buildNav(catalog),
      mega: buildMegaMenu(catalog),
      reviewsFor: (handle) => byProduct.get(handle) ?? none,
      ratingFor: (handle) => summarise(byProduct.get(handle) ?? none),
      overallRating: summarise(catalog.reviews),
    }
  }, [catalog])

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}
