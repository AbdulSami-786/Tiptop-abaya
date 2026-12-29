'use client'

import { createContext, useContext } from 'react'
import type { MegaMenuData, NavItem } from '@/lib/nav'
import type { StoreSettings } from '@/lib/settings'
import type { Collection, Product, Review, StoreCatalog } from '@/lib/types'

export interface RatingSummary {
  average: number
  count: number
}

export interface StoreData {
  catalog: StoreCatalog
  settings: StoreSettings
  productByHandle: Map<string, Product>
  collectionByHandle: Map<string, Collection>
  nav: NavItem[]
  mega: MegaMenuData
  reviewsFor: (handle: string) => Review[]
  ratingFor: (handle: string) => RatingSummary
  overallRating: RatingSummary
}

export const StoreContext = createContext<StoreData | null>(null)

export function useStore(): StoreData {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used inside <StoreProvider>')
  return ctx
}
