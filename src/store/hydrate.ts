import { create } from 'zustand'
import { useAuth } from './auth'
import { useCart } from './cart'
import { useLastOrder } from './lastOrder'
import { usePrefs } from './prefs'
import { useRecentlyViewed } from './recentlyViewed'
import { markStorageReady } from './storage'
import { useWishlist } from './wishlist'

/** true once everything saved on this device (cart, wishlist, login …) has been loaded. */
export const useHydrated = create<{ done: boolean }>()(() => ({ done: false }))

let started = false

/** Loads the saved state of every store, then re-checks a saved login with the server. Safe to call more than once. */
export async function rehydrateAll(): Promise<void> {
  if (started) return
  started = true
  markStorageReady()
  await Promise.all([
    useCart.persist.rehydrate(),
    useWishlist.persist.rehydrate(),
    usePrefs.persist.rehydrate(),
    useRecentlyViewed.persist.rehydrate(),
    useLastOrder.persist.rehydrate(),
    useAuth.persist.rehydrate(),
  ])
  useHydrated.setState({ done: true })
  void useAuth.getState().validate()
}
