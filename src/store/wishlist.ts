import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { persistOptions } from './storage'

interface WishlistState {
  handles: string[]
  toggle: (handle: string) => void
  remove: (handle: string) => void
}

export const useWishlist = create<WishlistState>()(
  persist(
    (set) => ({
      handles: [],
      toggle: (handle) =>
        set((s) => ({
          handles: s.handles.includes(handle)
            ? s.handles.filter((h) => h !== handle)
            : [...s.handles, handle],
        })),
      remove: (handle) => set((s) => ({ handles: s.handles.filter((h) => h !== handle) })),
    }),
    persistOptions('tt.wishlist.v1'),
  ),
)
