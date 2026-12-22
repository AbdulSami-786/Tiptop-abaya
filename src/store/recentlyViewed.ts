import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { persistOptions } from './storage'

const MAX = 12

interface RecentState {
  handles: string[]
  push: (handle: string) => void
}

export const useRecentlyViewed = create<RecentState>()(
  persist(
    (set) => ({
      handles: [],
      push: (handle) =>
        set((s) =>
          s.handles[0] === handle
            ? s
            : { handles: [handle, ...s.handles.filter((h) => h !== handle)].slice(0, MAX) },
        ),
    }),
    persistOptions('tt.recent.v1'),
  ),
)
