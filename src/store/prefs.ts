import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { persistOptions } from './storage'

/** Remembers the visitor's city so delivery estimates and the checkout form are pre-filled. */
interface PrefsState {
  city: string
  setCity: (city: string) => void
}

export const usePrefs = create<PrefsState>()(
  persist((set) => ({ city: '', setCity: (city) => set({ city }) }), persistOptions('tt.prefs.v1')),
)
