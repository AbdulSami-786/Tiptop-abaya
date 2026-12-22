import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { persistOptions } from './storage'
import type { OrderResult } from '@/lib/types'

/** The most recent order confirmation, so the thank-you page can show it (the API only reveals an order to its owner). */
interface LastOrderState {
  order: OrderResult | null
  set: (order: OrderResult) => void
}

export const useLastOrder = create<LastOrderState>()(
  persist((set) => ({ order: null, set: (order) => set({ order }) }), persistOptions('tt.lastOrder.v1')),
)
